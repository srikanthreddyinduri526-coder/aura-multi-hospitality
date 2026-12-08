import { beforeAll, describe, expect, it } from "vitest";
import { key, localSlot, newPatientInput, patientActor, prisma, staff } from "./support/fixtures";
import type { StaffActor } from "@/server/actor";
import { DomainError } from "@/server/errors";
import { registerPatient } from "@/server/services/patients";
import * as op from "@/server/services/outpatient";
import * as ip from "@/server/services/inpatient";
import * as orders from "@/server/services/orders";
import * as pharmacy from "@/server/services/pharmacy";
import * as billing from "@/server/services/billing";
import * as lab from "@/server/services/lab";

/** Runs the calls at the same time and splits the outcomes. */
async function race<T>(...calls: (() => Promise<T>)[]) {
  const settled = await Promise.allSettled(calls.map((c) => c()));
  const ok = settled.filter((s) => s.status === "fulfilled") as PromiseFulfilledResult<T>[];
  const failed = settled.filter((s) => s.status === "rejected") as PromiseRejectedResult[];
  return { ok: ok.map((s) => s.value), errors: failed.map((s) => s.reason as unknown) };
}

function expectDomainErrors(errors: unknown[], codes: DomainError["code"][]) {
  for (const e of errors) {
    expect(e, String(e)).toBeInstanceOf(DomainError);
    expect(codes).toContain((e as DomainError).code);
  }
}

describe("concurrent operations cannot corrupt state", () => {
  let reception: StaffActor, doctor: StaffActor, pharmacist: StaffActor, cashier: StaffActor;
  let gmId: string;

  async function walkInPatient() {
    const p = await registerPatient(reception, newPatientInput());
    const v = await op.registerWalkIn(reception, { patientId: p.patient.id, departmentId: gmId, clinicianId: doctor.staffId, reason: "Review", idempotencyKey: key() });
    await op.startConsultation(doctor, v.id);
    return { patientId: p.patient.id, visitId: v.id };
  }

  beforeAll(async () => {
    [reception, doctor, pharmacist, cashier] = await Promise.all([
      staff("reception@riverbend.test"),
      staff("dr.mehta@riverbend.test"),
      staff("pharmacy@riverbend.test"),
      staff("cashier@riverbend.test"),
    ]);
    gmId = (await prisma.department.findFirstOrThrow({ where: { code: "GM" } })).id;
  });

  it("two receptionists confirming overlapping slots for one clinician: exactly one succeeds", async () => {
    const anita = await patientActor("anita.sharma@patient.test");
    const farah = await patientActor("farah.siddiqui@patient.test");
    const a = await op.requestAppointment(anita, { departmentId: gmId, preferredStart: localSlot(20, 11), reason: "Follow-up review", idempotencyKey: key() });
    const b = await op.requestAppointment(farah, { departmentId: gmId, preferredStart: localSlot(20, 11), reason: "Follow-up review", idempotencyKey: key() });
    const r = await race(
      () => op.confirmAppointment(reception, a.id, { clinicianId: doctor.staffId, start: localSlot(20, 11), durationMinutes: 20 }),
      () => op.confirmAppointment(reception, b.id, { clinicianId: doctor.staffId, start: localSlot(20, 11, 10), durationMinutes: 20 }),
    );
    expect(r.ok).toHaveLength(1);
    expectDomainErrors(r.errors, ["CONFLICT"]);
    const confirmed = await prisma.appointment.count({ where: { id: { in: [a.id, b.id] }, status: "CONFIRMED" } });
    expect(confirmed).toBe(1);
  });

  it("two admissions into the same bed at once: exactly one gets it", async () => {
    const bed = await prisma.bed.findFirstOrThrow({ where: { outOfService: false, room: { ward: { code: "PVT" } }, assignments: { none: { endedAt: null } } } });
    const [p1, p2] = await Promise.all([registerPatient(reception, newPatientInput()), registerPatient(reception, newPatientInput())]);
    const admit = (patientId: string) => () =>
      ip.admitPatient(reception, { patientId, departmentId: gmId, attendingId: doctor.staffId, bedId: bed.id, reason: "Observation", idempotencyKey: key() });
    const r = await race(admit(p1.patient.id), admit(p2.patient.id));
    expect(r.ok).toHaveLength(1);
    expectDomainErrors(r.errors, ["CONFLICT"]);
    expect(await prisma.bedAssignment.count({ where: { bedId: bed.id, endedAt: null } })).toBe(1);
  });

  it("two transfers into the same free bed: exactly one moves", async () => {
    const [p1, p2] = await Promise.all([registerPatient(reception, newPatientInput()), registerPatient(reception, newPatientInput())]);
    const free = await prisma.bed.findMany({ where: { outOfService: false, room: { ward: { code: "GW-B" } }, assignments: { none: { endedAt: null } } }, take: 3 });
    expect(free.length).toBe(3);
    const a1 = await ip.admitPatient(reception, { patientId: p1.patient.id, departmentId: gmId, attendingId: doctor.staffId, bedId: free[0].id, reason: "Obs", idempotencyKey: key() });
    const a2 = await ip.admitPatient(reception, { patientId: p2.patient.id, departmentId: gmId, attendingId: doctor.staffId, bedId: free[1].id, reason: "Obs", idempotencyKey: key() });
    const r = await race(
      () => ip.transferBed(reception, a1.id, { bedId: free[2].id, reason: "Isolation" }),
      () => ip.transferBed(reception, a2.id, { bedId: free[2].id, reason: "Isolation" }),
    );
    expect(r.ok).toHaveLength(1);
    expectDomainErrors(r.errors, ["CONFLICT"]);
    expect(await prisma.bedAssignment.count({ where: { bedId: free[2].id, endedAt: null } })).toBe(1);
    // the loser still has exactly one open bed
    for (const a of [a1, a2]) expect(await prisma.bedAssignment.count({ where: { admissionId: a.id, endedAt: null } })).toBe(1);
  });

  it("two pharmacists dispensing the last stock: never oversold, never negative", async () => {
    const med = await prisma.medicine.create({ data: { code: `TST${key().slice(0, 5).toUpperCase()}`, name: "Testamol", strength: "1 mg", form: "Tablet", unit: "tablet", unitPriceMinor: 100, reorderLevel: 1 } });
    const batch = await prisma.stockBatch.create({ data: { medicineId: med.id, batchNo: "T-1", expiryDate: new Date(Date.now() + 365 * 86400_000), quantityOnHand: 10 } });
    const rxFor = async () => {
      const { patientId, visitId } = await walkInPatient();
      const rx = await orders.createPrescription(doctor, { patientId, visitId, idempotencyKey: key(), items: [{ medicineId: med.id, dose: "1 mg", route: "Oral", frequency: "Daily", durationDays: "8", quantityPrescribed: "8" }] });
      const item = await prisma.prescriptionItem.findFirstOrThrow({ where: { prescriptionId: rx.id } });
      return { rx, item };
    };
    const [x, y] = [await rxFor(), await rxFor()];
    const r = await race(
      () => pharmacy.dispense(pharmacist, x.rx.id, { idempotencyKey: key(), lines: [{ itemId: x.item.id, batchId: batch.id, quantity: "8" }] }),
      () => pharmacy.dispense(pharmacist, y.rx.id, { idempotencyKey: key(), lines: [{ itemId: y.item.id, batchId: batch.id, quantity: "8" }] }),
    );
    expect(r.ok).toHaveLength(1);
    expectDomainErrors(r.errors, ["CONFLICT"]);
    const left = await prisma.stockBatch.findUniqueOrThrow({ where: { id: batch.id } });
    expect(left.quantityOnHand).toBe(2);
    const moved = await prisma.stockMovement.aggregate({ where: { batchId: batch.id }, _sum: { quantity: true } });
    expect(moved._sum.quantity).toBe(-8);
    expect(await prisma.charge.count({ where: { category: "PHARMACY", description: { startsWith: "Testamol" } } })).toBe(1);
  });

  it("the same dispense submitted twice at once is recorded once", async () => {
    const amx = await prisma.medicine.findFirstOrThrow({ where: { code: "AMX500" }, include: { batches: true } });
    const { patientId, visitId } = await walkInPatient();
    const rx = await orders.createPrescription(doctor, { patientId, visitId, idempotencyKey: key(), items: [{ medicineId: amx.id, dose: "500 mg", route: "Oral", frequency: "TDS", durationDays: "2", quantityPrescribed: "6" }] });
    const item = await prisma.prescriptionItem.findFirstOrThrow({ where: { prescriptionId: rx.id } });
    const k = key();
    const call = () => pharmacy.dispense(pharmacist, rx.id, { idempotencyKey: k, lines: [{ itemId: item.id, batchId: amx.batches[0].id, quantity: "6" }] });
    const r = await race(call, call, call);
    expect(r.errors).toHaveLength(0);
    expect(new Set(r.ok.map((x) => x.dispenseId)).size).toBe(1);
    expect(await prisma.dispense.count({ where: { prescriptionId: rx.id } })).toBe(1);
  });

  it("concurrent invoices for the same charges: one invoice, charges billed once", async () => {
    const { visitId } = await walkInPatient();
    const charges = await prisma.charge.findMany({ where: { visitId, status: "PENDING" } });
    expect(charges.length).toBeGreaterThan(0);
    const issue = () => billing.issueInvoice(cashier, { visitId, chargeIds: charges.map((c) => c.id), idempotencyKey: key() });
    const r = await race(issue, issue);
    expect(r.ok).toHaveLength(1);
    expectDomainErrors(r.errors, ["CONFLICT"]);
    expect(await prisma.invoice.count({ where: { visitId } })).toBe(1);
  });

  it("concurrent payments cannot exceed the balance; a double-submitted payment is recorded once", async () => {
    const { visitId } = await walkInPatient();
    const charges = await prisma.charge.findMany({ where: { visitId, status: "PENDING" } });
    const inv = await billing.issueInvoice(cashier, { visitId, chargeIds: charges.map((c) => c.id), idempotencyKey: key() });
    const sixty = ((inv.totalMinor * 0.6) / 100).toFixed(2);
    const pay = () => billing.recordPayment(cashier, inv.id, { amount: sixty, method: "CASH", idempotencyKey: key() });
    const r = await race(pay, pay);
    expect(r.ok).toHaveLength(1);
    expectDomainErrors(r.errors, ["VALIDATION"]);
    const after = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(after.paidMinor).toBeLessThanOrEqual(after.totalMinor);

    const k = key();
    const rest = ((after.totalMinor - after.paidMinor) / 100).toFixed(2);
    const same = () => billing.recordPayment(cashier, inv.id, { amount: rest, method: "CASH", idempotencyKey: k });
    const r2 = await race(same, same, same);
    expect(r2.errors).toHaveLength(0);
    expect(await prisma.payment.count({ where: { invoiceId: inv.id } })).toBe(2);
    const final = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(final.status).toBe("PAID");
    expect(final.paidMinor).toBe(final.totalMinor);
  });

  it("room charges posted concurrently are created once per day", async () => {
    const p = await registerPatient(reception, newPatientInput());
    const bed = await prisma.bed.findFirstOrThrow({ where: { outOfService: false, room: { ward: { code: "GW-A" } }, assignments: { none: { endedAt: null } } } });
    const adm = await ip.admitPatient(reception, { patientId: p.patient.id, departmentId: gmId, attendingId: doctor.staffId, bedId: bed.id, reason: "Obs", idempotencyKey: key() });
    await prisma.admission.update({ where: { id: adm.id }, data: { admittedAt: new Date(Date.now() - 3 * 86400_000) } });
    await prisma.bedAssignment.updateMany({ where: { admissionId: adm.id }, data: { startedAt: new Date(Date.now() - 3 * 86400_000) } });
    const post = () => billing.refreshAdmissionCharges(cashier, adm.id);
    await race(post, post, post);
    const days = await prisma.charge.findMany({ where: { admissionId: adm.id, category: "ROOM" } });
    expect(new Set(days.map((d) => d.sourceKey)).size).toBe(days.length);
    expect(days.length).toBe(4); // three nights ago through today, inclusive
  });

  it("the same registration submitted twice at once creates one patient (one MRN)", async () => {
    const input = newPatientInput();
    const r = await race(() => registerPatient(reception, input), () => registerPatient(reception, input));
    expect(r.errors).toHaveLength(0);
    expect(new Set(r.ok.map((x) => x.patient.id)).size).toBe(1);
    expect(await prisma.patient.count({ where: { idempotencyKey: input.idempotencyKey } })).toBe(1);
  });

  it("parallel registrations always receive distinct MRNs", async () => {
    const r = await race(...Array.from({ length: 8 }, () => () => registerPatient(reception, newPatientInput())));
    expect(r.errors).toHaveLength(0);
    expect(new Set(r.ok.map((x) => x.patient.mrn)).size).toBe(8);
  });

  it("a result released twice at once is released once", async () => {
    const { patientId, visitId } = await walkInPatient();
    const t = await prisma.labTest.findFirstOrThrow({ where: { code: "FBS" } });
    const [orderId] = await orders.createLabOrders(doctor, { patientId, visitId, testIds: [t.id], idempotencyKey: key() });
    const tech = await staff("lab@riverbend.test");
    const lead = await staff("lab.lead@riverbend.test");
    await lab.collectSample(tech, orderId, "SPEC-RACE");
    await lab.startProcessing(tech, orderId);
    await lab.enterResult(tech, orderId, { value: "92" });
    const r = await race(() => lab.releaseResult(lead, orderId), () => lab.releaseResult(lead, orderId));
    expect(r.ok).toHaveLength(1);
    expectDomainErrors(r.errors, ["STATE"]);
    expect(await prisma.auditEvent.count({ where: { action: "lab.release", entityId: orderId } })).toBe(1);
  });
});
