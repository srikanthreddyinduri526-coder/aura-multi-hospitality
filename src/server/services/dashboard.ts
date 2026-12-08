import "server-only";
import { prisma } from "../db";
import { can, type StaffActor } from "../actor";
import { getLocale } from "../settings";
import { hospitalDateKey, zonedLocalToUtc } from "@/lib/format";

export type Tile = { label: string; value: number; href: string; hint?: string; tone?: "default" | "attention" | "critical"; money?: boolean };
export type TileGroup = { title: string; tiles: Tile[] };

/** Every number is a live count of database rows and links to the matching filtered list. */
export async function dashboardFor(actor: StaffActor): Promise<TileGroup[]> {
  const { timezone } = await getLocale();
  const todayKey = hospitalDateKey(new Date(), timezone);
  const dayStart = zonedLocalToUtc(`${todayKey}T00:00`, timezone)!;
  const dayEnd = new Date(dayStart.getTime() + 86400_000);
  const queueDate = new Date(todayKey + "T00:00:00Z");
  const groups: TileGroup[] = [];

  if (can(actor, "appointment.manage") || can(actor, "admin.dashboard")) {
    const [requests, todayAppts, waiting, inConsult] = await Promise.all([
      prisma.appointment.count({ where: { status: { in: ["REQUESTED", "PROPOSED"] } } }),
      prisma.appointment.count({ where: { status: { in: ["CONFIRMED", "CHECKED_IN", "COMPLETED"] }, scheduledStart: { gte: dayStart, lt: dayEnd } } }),
      prisma.visit.count({ where: { status: "WAITING" } }),
      prisma.visit.count({ where: { status: "IN_CONSULTATION" } }),
    ]);
    groups.push({
      title: "Outpatients",
      tiles: [
        { label: "Appointment requests", value: requests, href: "/staff/appointments?status=OPEN", tone: requests ? "attention" : "default", hint: "Awaiting confirmation" },
        { label: "Appointments today", value: todayAppts, href: `/staff/appointments?date=${todayKey}` },
        { label: "Waiting", value: waiting, href: "/staff/queue?status=WAITING", tone: waiting ? "attention" : "default" },
        { label: "In consultation", value: inConsult, href: "/staff/queue?status=IN_CONSULTATION" },
      ],
    });
  }

  if (can(actor, "bed.view")) {
    const [active, beds, occupied, oos, admittedToday, dischargedToday] = await Promise.all([
      prisma.admission.count({ where: { status: "ACTIVE" } }),
      prisma.bed.count({ where: { room: { ward: { active: true } } } }),
      prisma.bedAssignment.count({ where: { endedAt: null } }),
      prisma.bed.count({ where: { outOfService: true } }),
      prisma.admission.count({ where: { admittedAt: { gte: dayStart, lt: dayEnd } } }),
      prisma.admission.count({ where: { dischargedAt: { gte: dayStart, lt: dayEnd } } }),
    ]);
    const available = beds - occupied - oos;
    groups.push({
      title: "Inpatients & beds",
      tiles: [
        { label: "Current inpatients", value: active, href: "/staff/inpatients" },
        { label: "Beds occupied", value: occupied, href: "/staff/beds", hint: `${beds ? Math.round((occupied / beds) * 100) : 0}% of ${beds} beds` },
        { label: "Beds available", value: available, href: "/staff/beds?show=available", tone: available <= 2 ? "critical" : "default" },
        { label: "Admitted today", value: admittedToday, href: "/staff/inpatients" },
        { label: "Discharged today", value: dischargedToday, href: "/staff/inpatients?status=DISCHARGED" },
      ],
    });
  }

  if (can(actor, "chart.view") && actor.roles.includes("DOCTOR")) {
    const [myQueue, myInpatients, drafts, released] = await Promise.all([
      prisma.visit.count({ where: { clinicianId: actor.staffId, status: { in: ["WAITING", "IN_CONSULTATION"] } } }),
      prisma.admission.count({ where: { status: "ACTIVE", OR: [{ attendingId: actor.staffId }, { careTeam: { some: { staffId: actor.staffId } } }] } }),
      prisma.clinicalNote.count({ where: { authorId: actor.staffId, status: "DRAFT" } }),
      prisma.labOrder.count({ where: { orderedById: actor.staffId, status: "RELEASED", releasedAt: { gte: dayStart } } }),
    ]);
    groups.push({
      title: "My patients",
      tiles: [
        { label: "My outpatient queue", value: myQueue, href: "/staff/worklist", tone: myQueue ? "attention" : "default" },
        { label: "My inpatients", value: myInpatients, href: "/staff/worklist#inpatients" },
        { label: "Unsigned drafts", value: drafts, href: "/staff/worklist#drafts", tone: drafts ? "attention" : "default" },
        { label: "Results released today", value: released, href: "/staff/worklist#results" },
      ],
    });
  }

  if (can(actor, "ward.care") && actor.roles.includes("NURSE")) {
    const wardPatients = await prisma.admission.count({
      where: { status: "ACTIVE", bedAssignments: { some: { endedAt: null, bed: { room: { wardId: { in: actor.wardIds } } } } } },
    });
    groups.push({ title: "My ward", tiles: [{ label: "Patients on my wards", value: wardPatients, href: "/staff/worklist" }] });
  }

  if (can(actor, "lab.work") || can(actor, "admin.dashboard")) {
    const [ordered, collected, inProgress, review, statOpen] = await Promise.all([
      prisma.labOrder.count({ where: { status: "ORDERED" } }),
      prisma.labOrder.count({ where: { status: "COLLECTED" } }),
      prisma.labOrder.count({ where: { status: "IN_PROGRESS" } }),
      prisma.labOrder.count({ where: { status: "AWAITING_REVIEW" } }),
      prisma.labOrder.count({ where: { priority: { in: ["URGENT", "EMERGENCY"] }, status: { in: ["ORDERED", "COLLECTED", "IN_PROGRESS", "AWAITING_REVIEW"] } } }),
    ]);
    groups.push({
      title: "Laboratory",
      tiles: [
        { label: "Awaiting collection", value: ordered, href: "/staff/lab?status=ORDERED" },
        { label: "Collected", value: collected, href: "/staff/lab?status=COLLECTED" },
        { label: "In progress", value: inProgress, href: "/staff/lab?status=IN_PROGRESS" },
        { label: "Awaiting review", value: review, href: "/staff/lab?status=AWAITING_REVIEW", tone: review ? "attention" : "default" },
        { label: "Urgent / emergency open", value: statOpen, href: "/staff/lab?priority=URGENT", tone: statOpen ? "critical" : "default" },
      ],
    });
  }

  if (can(actor, "pharmacy.dispense") || can(actor, "admin.dashboard")) {
    const [toDispense, partial, meds] = await Promise.all([
      prisma.prescription.count({ where: { status: "ACTIVE" } }),
      prisma.prescription.count({ where: { status: "PARTIALLY_DISPENSED" } }),
      prisma.medicine.findMany({ where: { active: true }, select: { reorderLevel: true, batches: { where: { expiryDate: { gt: queueDate } }, select: { quantityOnHand: true } } } }),
    ]);
    const low = meds.filter((m) => m.batches.reduce((s, b) => s + b.quantityOnHand, 0) <= m.reorderLevel).length;
    groups.push({
      title: "Pharmacy",
      tiles: [
        { label: "Prescriptions to dispense", value: toDispense, href: "/staff/pharmacy?status=ACTIVE", tone: toDispense ? "attention" : "default" },
        { label: "Partially dispensed", value: partial, href: "/staff/pharmacy?status=PARTIALLY_DISPENSED" },
        { label: "Low-stock medicines", value: low, href: "/staff/pharmacy/stock?filter=low", tone: low ? "critical" : "default" },
      ],
    });
  }

  if (can(actor, "billing.view") || can(actor, "admin.dashboard")) {
    const [pendingGroups, outstanding, outstandingSum, paidToday] = await Promise.all([
      prisma.charge.groupBy({ by: ["visitId", "admissionId"], where: { status: "PENDING" } }),
      prisma.invoice.count({ where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } } }),
      prisma.invoice.aggregate({ where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, _sum: { totalMinor: true, paidMinor: true } }),
      prisma.payment.aggregate({ where: { receivedAt: { gte: dayStart, lt: dayEnd }, reversedAt: null }, _sum: { amountMinor: true } }),
    ]);
    groups.push({
      title: "Billing",
      tiles: [
        { label: "Accounts with pending charges", value: pendingGroups.length, href: "/staff/billing", tone: pendingGroups.length ? "attention" : "default" },
        { label: "Outstanding invoices", value: outstanding, href: "/staff/billing/invoices?status=OUTSTANDING" },
        { label: "Outstanding balance", value: (outstandingSum._sum.totalMinor ?? 0) - (outstandingSum._sum.paidMinor ?? 0), href: "/staff/billing/invoices?status=OUTSTANDING", money: true },
        { label: "Collected today", value: paidToday._sum.amountMinor ?? 0, href: "/staff/billing/invoices", money: true },
      ],
    });
  }

  if (can(actor, "security.manage")) {
    const [disabled, noMfa, dups] = await Promise.all([
      prisma.user.count({ where: { kind: "STAFF", status: "DISABLED" } }),
      prisma.user.count({ where: { kind: "STAFF", status: "ACTIVE", OR: [{ twoFactorEnabled: false }, { twoFactorEnabled: null }] } }),
      prisma.duplicateFlag.count({ where: { status: "OPEN" } }),
    ]);
    groups.push({
      title: "Security & records",
      tiles: [
        { label: "Staff without two-step verification", value: noMfa, href: "/staff/security?mfa=off", tone: noMfa ? "attention" : "default" },
        { label: "Disabled accounts", value: disabled, href: "/staff/security?status=DISABLED" },
        { label: "Possible duplicate patients", value: dups, href: "/staff/patients/duplicates", tone: dups ? "attention" : "default" },
      ],
    });
  }

  if (can(actor, "radiology.work") || can(actor, "admin.dashboard")) {
    const [ordered, inScan, toVerify] = await Promise.all([
      prisma.radiologyOrder.count({ where: { status: "ORDERED" } }),
      prisma.radiologyOrder.count({ where: { status: { in: ["SCHEDULED", "IMAGING_DONE"] } } }),
      prisma.radiologyOrder.count({ where: { status: "REPORTED" } }),
    ]);
    groups.push({
      title: "Radiology & imaging",
      tiles: [
        { label: "Scans ordered", value: ordered, href: "/staff/radiology?status=ORDERED", tone: ordered ? "attention" : "default" },
        { label: "Scheduled / done", value: inScan, href: "/staff/radiology?status=IMAGING_DONE" },
        { label: "Awaiting verification", value: toVerify, href: "/staff/radiology?status=REPORTED", tone: toVerify ? "attention" : "default" },
      ],
    });
  }

  if (can(actor, "surgery.view") || can(actor, "surgery.manage") || can(actor, "anesthesia.manage")) {
    const [scheduled, preOp, inOt, recovery] = await Promise.all([
      prisma.surgicalCase.count({ where: { status: "SCHEDULED" } }),
      prisma.surgicalCase.count({ where: { status: "PRE_OP" } }),
      prisma.surgicalCase.count({ where: { status: "IN_SURGERY" } }),
      prisma.surgicalCase.count({ where: { status: "RECOVERY" } }),
    ]);
    groups.push({
      title: "Surgery & operating theatre",
      tiles: [
        { label: "Scheduled surgeries", value: scheduled, href: "/staff/surgery?status=SCHEDULED" },
        { label: "Pre-op / evaluation", value: preOp, href: "/staff/surgery?status=PRE_OP", tone: preOp ? "attention" : "default" },
        { label: "In surgery", value: inOt, href: "/staff/surgery?status=IN_SURGERY", tone: inOt ? "critical" : "default" },
        { label: "Post-op recovery", value: recovery, href: "/staff/surgery?status=RECOVERY" },
      ],
    });
  }

  if (can(actor, "inventory.manage") || can(actor, "inventory.view") || can(actor, "procurement.view")) {
    const [items, openPos] = await Promise.all([
      prisma.inventoryItem.findMany({ where: { active: true }, select: { quantityOnHand: true, reorderLevel: true } }),
      prisma.purchaseOrder.count({ where: { status: { in: ["DRAFT", "SUBMITTED", "APPROVED", "ORDERED"] } } }),
    ]);
    const lowItems = items.filter((i) => i.quantityOnHand <= i.reorderLevel).length;
    groups.push({
      title: "Materials & procurement",
      tiles: [
        ...(can(actor, "inventory.view") || can(actor, "inventory.manage")
          ? [{ label: "Low-stock consumables", value: lowItems, href: "/staff/inventory?filter=low", tone: (lowItems ? "critical" : "default") as Tile["tone"] }]
          : []),
        ...(can(actor, "procurement.view") || can(actor, "procurement.manage")
          ? [{ label: "Open purchase orders", value: openPos, href: "/staff/procurement", tone: (openPos ? "attention" : "default") as Tile["tone"] }]
          : []),
      ],
    });
  }

  if (can(actor, "insurance.manage")) {
    const [preAuth, queries, settledSum] = await Promise.all([
      prisma.insuranceClaim.count({ where: { status: { in: ["PRE_AUTH_REQUESTED", "CLAIM_SUBMITTED"] } } }),
      prisma.insuranceClaim.count({ where: { status: "UNDER_QUERY" } }),
      prisma.insuranceClaim.aggregate({ where: { status: "SETTLED" }, _sum: { settledMinor: true } }),
    ]);
    groups.push({
      title: "Insurance & PM-JAY claims",
      tiles: [
        { label: "Open claims / pre-auth", value: preAuth, href: "/staff/insurance", tone: preAuth ? "attention" : "default" },
        { label: "Claims under query", value: queries, href: "/staff/insurance?status=UNDER_QUERY", tone: queries ? "critical" : "default" },
        { label: "Total settled", value: settledSum._sum.settledMinor ?? 0, href: "/staff/insurance?status=SETTLED", money: true },
      ],
    });
  }

  if (can(actor, "finance.view") || can(actor, "treasury.view")) {
    const [journalCount, treasuryAgg] = await Promise.all([
      prisma.journalEntry.count(),
      prisma.treasuryInstrument.aggregate({ where: { status: "ACTIVE" }, _sum: { principalMinor: true, accruedYieldMinor: true } }),
    ]);
    groups.push({
      title: "Finance & treasury",
      tiles: [
        ...(can(actor, "finance.view") ? [{ label: "Journal entries posted", value: journalCount, href: "/staff/finance" }] : []),
        ...(can(actor, "treasury.view")
          ? [
              { label: "Active treasury principal", value: treasuryAgg._sum.principalMinor ?? 0, href: "/staff/treasury", money: true },
              { label: "Accrued investment yield", value: treasuryAgg._sum.accruedYieldMinor ?? 0, href: "/staff/treasury", money: true },
            ]
          : []),
      ],
    });
  }

  if (can(actor, "hr.manage") || can(actor, "hr.payroll_view")) {
    const [empCount, pendingPayroll] = await Promise.all([
      prisma.employeeRecord.count({ where: { active: true } }),
      prisma.payrollRun.count({ where: { status: { in: ["DRAFT", "APPROVED"] } } }),
    ]);
    groups.push({
      title: "Human resources & payroll",
      tiles: [
        { label: "Active staff records", value: empCount, href: "/staff/hr" },
        { label: "Pending payroll runs", value: pendingPayroll, href: "/staff/hr", tone: pendingPayroll ? "attention" : "default" },
      ],
    });
  }

  if (can(actor, "platform.governance") || can(actor, "branch.view") || can(actor, "clinical.governance")) {
    const [demoNew, branchCount, openReviews] = await Promise.all([
      can(actor, "platform.governance") ? prisma.demoRequest.count({ where: { status: "NEW" } }) : Promise.resolve(0),
      can(actor, "branch.view") ? prisma.hospitalBranch.count({ where: { active: true } }) : Promise.resolve(0),
      can(actor, "clinical.governance") ? prisma.clinicalReview.count({ where: { status: { in: ["OPEN", "IN_REVIEW"] } } }) : Promise.resolve(0),
    ]);
    groups.push({
      title: "Governance & network",
      tiles: [
        ...(can(actor, "platform.governance") ? [{ label: "New demo requests", value: demoNew, href: "/staff/governance", tone: (demoNew ? "attention" : "default") as Tile["tone"] }] : []),
        ...(can(actor, "branch.view") ? [{ label: "Active hospital branches", value: branchCount, href: "/staff/network" }] : []),
        ...(can(actor, "clinical.governance") ? [{ label: "Open clinical reviews", value: openReviews, href: "/staff/clinical-governance", tone: (openReviews ? "attention" : "default") as Tile["tone"] }] : []),
      ],
    });
  }

  return groups;
}
