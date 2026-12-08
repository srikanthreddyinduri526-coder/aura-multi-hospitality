import { beforeAll, describe, expect, it } from "vitest";
import { expectDomainError, key, localSlot, newPatientInput, patientActor, prisma, staff } from "./support/fixtures";
import type { PatientActor, StaffActor } from "@/server/actor";
import { registerPatient, invitePatientToPortal } from "@/server/services/patients";
import * as op from "@/server/services/outpatient";
import * as clinical from "@/server/services/clinical";
import * as orders from "@/server/services/orders";
import * as lab from "@/server/services/lab";
import * as pharmacy from "@/server/services/pharmacy";
import * as billing from "@/server/services/billing";
import * as docs from "@/server/services/documents";
import { acceptPatientInvitation } from "@/server/services/security";
import * as portal from "@/server/services/portal";

/**
 * Outpatient journey end to end through the service layer, as each role:
 * register → portal invite → request → confirm → check-in → consult → lab
 * (enter, independent release) → prescription → partial dispense → visit
 * summary publish → invoice → partial and final payment → patient views.
 */
describe("outpatient journey", () => {
  let reception: StaffActor, doctor: StaffActor, labTech: StaffActor, labLead: StaffActor, pharmacist: StaffActor, cashier: StaffActor;
  let patient: PatientActor;
  let patientId: string, appointmentId: string, visitId: string;
  const email = `op-${key().slice(0, 8)}@patient.test`;
  const dob = "1984-02-29";

  beforeAll(async () => {
    [reception, doctor, labTech, labLead, pharmacist, cashier] = await Promise.all([
      staff("reception@riverbend.test"),
      staff("dr.mehta@riverbend.test"),
      staff("lab@riverbend.test"),
      staff("lab.lead@riverbend.test"),
      staff("pharmacy@riverbend.test"),
      staff("cashier@riverbend.test"),
    ]);
  });

  it("registers a patient with a server-generated MRN; a retried submission does not duplicate", async () => {
    const input = newPatientInput({ dateOfBirth: dob, email });
    const a = await registerPatient(reception, input);
    const b = await registerPatient(reception, input);
    expect(a.patient.mrn).toMatch(/^MRN-\d{6,}$/);
    expect(b.replayed).toBe(true);
    expect(b.patient.id).toBe(a.patient.id);
    patientId = a.patient.id;
  });

  it("flags a likely duplicate (same name and date of birth) for review", async () => {
    const p = await prisma.patient.findUniqueOrThrow({ where: { id: patientId } });
    const res = await registerPatient(reception, newPatientInput({ firstName: p.firstName, lastName: p.lastName, dateOfBirth: dob }));
    expect(res.duplicates).toBeGreaterThan(0);
    const flag = await prisma.duplicateFlag.findFirst({ where: { patientId: res.patient.id, candidateId: patientId } });
    expect(flag?.status).toBe("OPEN");
  });

  it("links a portal account by single-use invitation with a date-of-birth check", async () => {
    const res = await invitePatientToPortal(reception, patientId, email);
    const token = new URL(res.link!).pathname.split("/").pop()!;
    await expectDomainError(acceptPatientInvitation(token, { password: "Portal-pass-2026", confirm: "Portal-pass-2026", dateOfBirth: "1984-03-01" }, "127.0.0.1"), "VALIDATION");
    await acceptPatientInvitation(token, { password: "Portal-pass-2026", confirm: "Portal-pass-2026", dateOfBirth: dob }, "127.0.0.1");
    // single use
    await expectDomainError(acceptPatientInvitation(token, { password: "Portal-pass-2026", confirm: "Portal-pass-2026", dateOfBirth: dob }, "127.0.0.1"), "STATE");
    patient = await patientActor(email);
    expect(patient.patientId).toBe(patientId);
  });

  it("patient requests an appointment; reception confirms it to a clinician", async () => {
    const gm = await prisma.department.findFirstOrThrow({ where: { code: "GM" } });
    const appt = await op.requestAppointment(patient, { departmentId: gm.id, preferredStart: localSlot(9, 10), reason: "Persistent cough for two weeks", idempotencyKey: key() });
    expect(appt.status).toBe("REQUESTED");
    appointmentId = appt.id;
    await op.confirmAppointment(reception, appointmentId, { clinicianId: doctor.staffId, start: localSlot(9, 10), durationMinutes: 15 });
    const mine = await portal.myAppointments(patient);
    expect(mine.find((a) => a.id === appointmentId)?.status).toBe("CONFIRMED");
  });

  it("check-in creates one visit, a queue number and the consultation charge, idempotently", async () => {
    // Appointments are checked in on the day; move this one to now for the test.
    await prisma.appointment.update({ where: { id: appointmentId }, data: { scheduledStart: new Date(), scheduledEnd: new Date(Date.now() + 15 * 60_000) } });
    const v1 = await op.checkInAppointment(reception, appointmentId);
    const v2 = await op.checkInAppointment(reception, appointmentId);
    expect(v2.id).toBe(v1.id);
    expect(v1.queueNumber).toBeGreaterThan(0);
    visitId = v1.id;
    const charges = await prisma.charge.findMany({ where: { visitId, category: "CONSULTATION" } });
    expect(charges).toHaveLength(1);
  });

  it("doctor cannot complete the visit before the consultation note is final", async () => {
    await op.startConsultation(doctor, visitId);
    await expectDomainError(op.completeVisit(doctor, visitId), "STATE");
  });

  it("note drafts are editable by the author; finalized notes keep amendment history", async () => {
    const noteId = await clinical.saveNoteDraft(doctor, { patientId, visitId, type: "CONSULTATION", complaint: "Cough", assessment: "Acute bronchitis", plan: "CBC; symptomatic care", patientAdvice: "Rest, fluids, return if breathless." });
    await clinical.finalizeNote(doctor, noteId);
    await expectDomainError(clinical.saveNoteDraft(doctor, { noteId, patientId, visitId, type: "CONSULTATION", complaint: "edited" }), "STATE");
    // an amendment needs a meaningful reason
    await expect(clinical.amendNote(doctor, noteId, { reason: "x", complaint: "Cough" })).rejects.toThrow(/reason|amended/i);
    await clinical.amendNote(doctor, noteId, { reason: "Added duration of symptoms", complaint: "Cough for 2 weeks", assessment: "Acute bronchitis", plan: "CBC; symptomatic care", patientAdvice: "Rest, fluids, return if breathless." });
    const { note } = await clinical.getNote(doctor, noteId);
    expect(note.versions.map((v) => v.kind)).toEqual(["FINALIZED", "AMENDMENT"]);
    expect(note.currentVersion).toBe(2);
    // versions are append-only at the database level
    await expect(prisma.clinicalNoteVersion.updateMany({ where: { noteId }, data: { reason: "tamper" } })).rejects.toThrow();
  });

  it("lab result requires review by a second person before the clinician sees it", async () => {
    const hb = await prisma.labTest.findFirstOrThrow({ where: { code: "CBC" } });
    const [orderId] = await orders.createLabOrders(doctor, { patientId, visitId, testIds: [hb.id], priority: "ROUTINE", idempotencyKey: key() });
    expect(await prisma.charge.count({ where: { sourceKey: `LAB:${orderId}` } })).toBe(1);
    await lab.collectSample(labTech, orderId, "SPEC-0001");
    await lab.startProcessing(labTech, orderId);
    await lab.enterResult(labTech, orderId, { value: "10.9" });
    let chart = await clinical.getChart(doctor, patientId);
    expect(chart.patient.labOrders.find((o) => o.id === orderId)?.results).toHaveLength(0);
    await expectDomainError(lab.releaseResult(labTech, orderId), "FORBIDDEN");
    await lab.releaseResult(labLead, orderId);
    chart = await clinical.getChart(doctor, patientId);
    const r = chart.patient.labOrders.find((o) => o.id === orderId)!.results[0];
    expect(r.value).toBe("10.9");
    expect(r.unit).toBe("g/dL");
    expect(r.flag).toBe("LOW");
  });

  it("pharmacy dispenses partially from a valid batch and links the charge", async () => {
    const amx = await prisma.medicine.findFirstOrThrow({ where: { code: "AMX500" }, include: { batches: true } });
    const rx = await orders.createPrescription(doctor, {
      patientId,
      visitId,
      idempotencyKey: key(),
      items: [{ medicineId: amx.id, dose: "500 mg", route: "Oral", frequency: "Three times daily", durationDays: "5", quantityPrescribed: "15" }],
    });
    const before = amx.batches[0].quantityOnHand;
    const item = await prisma.prescriptionItem.findFirstOrThrow({ where: { prescriptionId: rx.id } });
    const k = key();
    await pharmacy.dispense(pharmacist, rx.id, { idempotencyKey: k, lines: [{ itemId: item.id, batchId: amx.batches[0].id, quantity: "10" }] });
    const replay = await pharmacy.dispense(pharmacist, rx.id, { idempotencyKey: k, lines: [{ itemId: item.id, batchId: amx.batches[0].id, quantity: "10" }] });
    expect(replay.replayed).toBe(true);
    const after = await prisma.stockBatch.findUniqueOrThrow({ where: { id: amx.batches[0].id } });
    expect(after.quantityOnHand).toBe(before - 10);
    expect((await prisma.prescription.findUniqueOrThrow({ where: { id: rx.id } })).status).toBe("PARTIALLY_DISPENSED");
    await expectDomainError(
      pharmacy.dispense(pharmacist, rx.id, { idempotencyKey: key(), lines: [{ itemId: item.id, batchId: amx.batches[0].id, quantity: "6" }] }),
      "CONFLICT",
    );
    const charges = await prisma.charge.findMany({ where: { visitId, category: "PHARMACY" } });
    expect(charges.reduce((s, c) => s + c.quantity, 0)).toBe(10);
  });

  it("refuses expired stock", async () => {
    const pcm = await prisma.medicine.findFirstOrThrow({ where: { code: "PCM500" }, include: { batches: { orderBy: { expiryDate: "asc" } } } });
    const expired = pcm.batches[0];
    expect(expired.expiryDate.getTime()).toBeLessThan(Date.now());
    const rx = await orders.createPrescription(doctor, {
      patientId, visitId, idempotencyKey: key(),
      items: [{ medicineId: pcm.id, dose: "500 mg", route: "Oral", frequency: "As needed", durationDays: "3", quantityPrescribed: "6" }],
    });
    const item = await prisma.prescriptionItem.findFirstOrThrow({ where: { prescriptionId: rx.id } });
    await expectDomainError(pharmacy.dispense(pharmacist, rx.id, { idempotencyKey: key(), lines: [{ itemId: item.id, batchId: expired.id, quantity: "6" }] }), "STATE");
  });

  it("completes the visit; patients see only documents that were explicitly published", async () => {
    await op.completeVisit(doctor, visitId);
    const note = await prisma.clinicalNote.findFirstOrThrow({ where: { visitId, type: "CONSULTATION" } });
    const draft = await docs.draftFromNote(doctor, note.id);
    expect((await portal.myDocuments(patient)).some((d) => d.id === draft.id)).toBe(false);
    await expectDomainError(docs.getDocumentForPatient(patient, draft.id), "NOT_FOUND");
    await docs.publishDocument(doctor, draft.id);
    const { doc } = await docs.getDocumentForPatient(patient, draft.id);
    const body = doc.body as { sections: { heading: string }[] };
    // patient copy carries plain-language sections, not the internal history/examination
    expect(body.sections.map((s) => s.heading)).not.toContain("History");
    expect(body.sections.map((s) => s.heading)).toContain("Advice for the patient");
  });

  it("cashier invoices pending charges once, takes part and final payments, and refuses overpayment", async () => {
    const pending = await prisma.charge.findMany({ where: { visitId, status: "PENDING" } });
    const total = pending.reduce((s, c) => s + c.amountMinor, 0);
    const k = key();
    const inv = await billing.issueInvoice(cashier, { visitId, chargeIds: pending.map((c) => c.id), idempotencyKey: k });
    const again = await billing.issueInvoice(cashier, { visitId, chargeIds: pending.map((c) => c.id), idempotencyKey: k });
    expect(again.id).toBe(inv.id);
    expect(inv.totalMinor).toBe(total);
    await expectDomainError(billing.issueInvoice(cashier, { visitId, chargeIds: pending.map((c) => c.id), idempotencyKey: key() }), "CONFLICT");

    const half = (total / 2 / 100).toFixed(2);
    const p1 = await billing.recordPayment(cashier, inv.id, { amount: half, method: "CASH", idempotencyKey: key() });
    expect((await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } })).status).toBe("PARTIALLY_PAID");
    await expectDomainError(billing.recordPayment(cashier, inv.id, { amount: (total / 100).toFixed(2), method: "CASH", idempotencyKey: key() }), "VALIDATION");
    await expectDomainError(billing.recordPayment(cashier, inv.id, { amount: "1", method: "UPI", idempotencyKey: key() }), "VALIDATION"); // reference required
    const rest = ((total - p1.amountMinor) / 100).toFixed(2);
    const p2 = await billing.recordPayment(cashier, inv.id, { amount: rest, method: "UPI", reference: "UPI-REF-1", idempotencyKey: key() });
    expect(p2.receiptNumber).toMatch(/^RCT-/);
    const paid = await prisma.invoice.findUniqueOrThrow({ where: { id: inv.id } });
    expect(paid.status).toBe("PAID");
    expect(paid.paidMinor).toBe(total);

    const bills = await portal.myBills(patient);
    expect(bills.invoices.map((i) => i.id)).toContain(inv.id);
    expect(bills.payments.map((p) => p.receiptNumber)).toEqual(expect.arrayContaining([p1.receiptNumber, p2.receiptNumber]));
    // invoice lines are append-only
    await expect(prisma.invoiceLine.updateMany({ where: { invoiceId: inv.id }, data: { amountMinor: 1 } })).rejects.toThrow();
  });

  it("the patient's history shows the completed visit with its documents and bill", async () => {
    const h = await portal.myHistory(patient);
    const v = h.visits.find((x) => x.id === visitId)!;
    expect(v.status).toBe("COMPLETED");
    expect(v._count.documents).toBe(1);
    expect(v._count.invoices).toBe(1);
  });
});
