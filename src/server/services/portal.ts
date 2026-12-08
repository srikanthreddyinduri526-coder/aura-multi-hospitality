import "server-only";
import { prisma } from "../db";
import { DocumentType } from "@/generated/prisma/enums";
import { enumParam } from "../enum-param";
import type { PatientActor } from "../actor";
import { notFoundError } from "../errors";

// Every query here is pinned to actor.patientId, and clinical content is limited
// to PUBLISHED documents. Draft notes, raw lab results and internal records are
// never selected for the patient portal.

const docSelect = { id: true, type: true, title: true, publishedAt: true, visitId: true, admissionId: true, fileName: true } as const;

export async function portalHome(actor: PatientActor) {
  const now = new Date();
  const [patient, nextAppt, openRequests, stay, docs, outstanding] = await Promise.all([
    prisma.patient.findUniqueOrThrow({ where: { id: actor.patientId }, select: { firstName: true, lastName: true, mrn: true, abhaNumber: true, abhaAddress: true } }),
    prisma.appointment.findFirst({
      where: { patientId: actor.patientId, status: { in: ["CONFIRMED", "CHECKED_IN"] }, scheduledEnd: { gte: now } },
      orderBy: { scheduledStart: "asc" },
      include: { department: { select: { name: true } }, clinician: { select: { displayName: true } } },
    }),
    prisma.appointment.findMany({
      where: { patientId: actor.patientId, status: { in: ["REQUESTED", "PROPOSED"] } },
      orderBy: { createdAt: "desc" },
      include: { department: { select: { name: true } } },
    }),
    currentStay(actor),
    prisma.patientDocument.findMany({ where: { patientId: actor.patientId, status: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, take: 3, select: docSelect }),
    prisma.invoice.aggregate({
      where: { patientId: actor.patientId, status: { in: ["ISSUED", "PARTIALLY_PAID"] } },
      _sum: { totalMinor: true, paidMinor: true },
      _count: true,
    }),
  ]);
  return {
    patient,
    nextAppt,
    openRequests,
    stay,
    docs,
    outstandingMinor: (outstanding._sum.totalMinor ?? 0) - (outstanding._sum.paidMinor ?? 0),
    outstandingCount: outstanding._count,
  };
}

export async function currentStay(actor: PatientActor) {
  const adm = await prisma.admission.findFirst({
    where: { patientId: actor.patientId, status: "ACTIVE" },
    include: {
      department: { select: { name: true } },
      attending: { select: { displayName: true, title: true } },
      careTeam: { include: { staff: { select: { displayName: true, title: true } } } },
      bedAssignments: { orderBy: { startedAt: "asc" }, include: { bed: { include: { room: { include: { ward: { select: { name: true } } } } } } } },
      documents: { where: { status: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, select: docSelect },
    },
  });
  return adm;
}

export async function myAppointments(actor: PatientActor) {
  const rows = await prisma.appointment.findMany({
    where: { patientId: actor.patientId },
    orderBy: [{ createdAt: "desc" }],
    include: { department: { select: { name: true } }, clinician: { select: { displayName: true } } },
    take: 100,
  });
  const proposedIds = rows.map((r) => r.proposedClinicianId).filter((x): x is string => !!x);
  const proposed = await prisma.staffProfile.findMany({ where: { id: { in: proposedIds } }, select: { id: true, displayName: true } });
  const names = Object.fromEntries(proposed.map((p) => [p.id, p.displayName])) as Record<string, string>;
  return rows.map((r) => ({ ...r, proposedClinicianName: r.proposedClinicianId ? names[r.proposedClinicianId] ?? null : null }));
}

export async function myHistory(actor: PatientActor) {
  const [visits, admissions] = await Promise.all([
    prisma.visit.findMany({
      where: { patientId: actor.patientId, status: { not: "CANCELLED" } },
      orderBy: { arrivedAt: "desc" },
      include: {
        department: { select: { name: true } },
        clinician: { select: { displayName: true } },
        _count: { select: { documents: { where: { status: "PUBLISHED" } }, invoices: { where: { status: { not: "VOID" } } } } },
      },
    }),
    prisma.admission.findMany({
      where: { patientId: actor.patientId },
      orderBy: { admittedAt: "desc" },
      include: {
        department: { select: { name: true } },
        attending: { select: { displayName: true } },
        _count: { select: { documents: { where: { status: "PUBLISHED" } }, invoices: { where: { status: { not: "VOID" } } } } },
      },
    }),
  ]);
  return { visits, admissions };
}

export async function myVisit(actor: PatientActor, visitId: string) {
  const v = await prisma.visit.findFirst({
    where: { id: visitId, patientId: actor.patientId },
    include: {
      department: { select: { name: true } },
      clinician: { select: { displayName: true, title: true } },
      documents: { where: { status: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, select: docSelect },
      invoices: { where: { status: { not: "VOID" } }, orderBy: { issuedAt: "desc" }, include: { payments: { where: { reversedAt: null } } } },
    },
  });
  if (!v) throw notFoundError("Visit");
  return v;
}

export async function myStay(actor: PatientActor, admissionId: string) {
  const a = await prisma.admission.findFirst({
    where: { id: admissionId, patientId: actor.patientId },
    include: {
      department: { select: { name: true } },
      attending: { select: { displayName: true, title: true } },
      careTeam: { include: { staff: { select: { displayName: true, title: true } } } },
      bedAssignments: { orderBy: { startedAt: "asc" }, include: { bed: { include: { room: { include: { ward: { select: { name: true } } } } } } } },
      documents: { where: { status: "PUBLISHED" }, orderBy: { publishedAt: "desc" }, select: docSelect },
      invoices: { where: { status: { not: "VOID" } }, orderBy: { issuedAt: "desc" }, include: { payments: { where: { reversedAt: null } } } },
    },
  });
  if (!a) throw notFoundError("Hospital stay");
  return a;
}

export async function myDocuments(actor: PatientActor, type?: string) {
  return prisma.patientDocument.findMany({
    where: { patientId: actor.patientId, status: "PUBLISHED", ...(enumParam(DocumentType, type) ? { type: enumParam(DocumentType, type) } : {}) },
    orderBy: { publishedAt: "desc" },
    select: { ...docSelect, visit: { select: { number: true } }, admission: { select: { number: true } } },
  });
}

export async function myBills(actor: PatientActor) {
  const [invoices, payments, claims] = await Promise.all([
    prisma.invoice.findMany({
      where: { patientId: actor.patientId, status: { not: "VOID" } },
      orderBy: { issuedAt: "desc" },
      include: { visit: { select: { id: true, number: true, arrivedAt: true } }, admission: { select: { id: true, number: true, admittedAt: true } } },
    }),
    prisma.payment.findMany({
      where: { patientId: actor.patientId },
      orderBy: { receivedAt: "desc" },
      include: { invoice: { select: { number: true } } },
    }),
    prisma.insuranceClaim.findMany({
      where: { patientId: actor.patientId },
      orderBy: { createdAt: "desc" },
      include: { payer: { select: { name: true, kind: true } } },
    }),
  ]);
  return { invoices, payments, claims };
}

export async function myProfile(actor: PatientActor) {
  return prisma.patient.findUniqueOrThrow({
    where: { id: actor.patientId },
    select: {
      mrn: true,
      firstName: true,
      lastName: true,
      dateOfBirth: true,
      sex: true,
      phone: true,
      email: true,
      addressLine: true,
      city: true,
      emergencyContactName: true,
      emergencyContactPhone: true,
      abhaNumber: true,
      abhaAddress: true,
    },
  });
}
