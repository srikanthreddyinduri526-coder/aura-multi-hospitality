import { beforeAll, describe, expect, it } from "vitest";
import { expectDomainError, key, newPatientInput, patientActor, prisma, staff } from "./support/fixtures";
import type { PatientActor, StaffActor } from "@/server/actor";
import { invitePatientToPortal, registerPatient } from "@/server/services/patients";
import * as ip from "@/server/services/inpatient";
import * as clinical from "@/server/services/clinical";
import * as billing from "@/server/services/billing";
import * as docs from "@/server/services/documents";
import { acceptPatientInvitation } from "@/server/services/security";
import * as portal from "@/server/services/portal";

async function freeBed(wardCode: string, exclude: string[] = []) {
  return prisma.bed.findFirstOrThrow({
    where: { outOfService: false, id: { notIn: exclude }, room: { ward: { code: wardCode } }, assignments: { none: { endedAt: null } } },
    orderBy: { label: "asc" },
  });
}

describe("inpatient journey", () => {
  let reception: StaffActor, doctor: StaffActor, nurse: StaffActor, icuNurse: StaffActor, cashier: StaffActor;
  let patient: PatientActor;
  let patientId: string, admissionId: string, firstBedId: string, secondBedId: string;
  const email = `ip-${key().slice(0, 8)}@patient.test`;
  const dob = "1971-11-03";

  beforeAll(async () => {
    [reception, doctor, nurse, icuNurse, cashier] = await Promise.all([
      staff("reception@riverbend.test"),
      staff("dr.mehta@riverbend.test"),
      staff("nurse@riverbend.test"),
      staff("nurse.icu@riverbend.test"),
      staff("cashier@riverbend.test"),
    ]);
    const reg = await registerPatient(reception, newPatientInput({ dateOfBirth: dob, email }));
    patientId = reg.patient.id;
    const inv = await invitePatientToPortal(reception, patientId, email);
    await acceptPatientInvitation(new URL(inv.link!).pathname.split("/").pop()!, { password: "Portal-pass-2026", confirm: "Portal-pass-2026", dateOfBirth: dob }, "127.0.0.2");
    patient = await patientActor(email);
  });

  it("admits directly to a free bed; the bed cannot be double-occupied and a patient has one active admission", async () => {
    const gm = await prisma.department.findFirstOrThrow({ where: { code: "GM" } });
    const bed = await freeBed("GW-A");
    firstBedId = bed.id;
    const k = key();
    const adm = await ip.admitPatient(reception, { patientId, departmentId: gm.id, attendingId: doctor.staffId, bedId: bed.id, reason: "Community-acquired pneumonia", idempotencyKey: k });
    const replay = await ip.admitPatient(reception, { patientId, departmentId: gm.id, attendingId: doctor.staffId, bedId: bed.id, reason: "Community-acquired pneumonia", idempotencyKey: k });
    expect(replay.id).toBe(adm.id);
    admissionId = adm.id;
    expect(adm.number).toMatch(/^IP-\d{4}-\d+/);

    // second active admission for the same patient
    const other = await freeBed("GW-A", [bed.id]);
    await expectDomainError(ip.admitPatient(reception, { patientId, departmentId: gm.id, attendingId: doctor.staffId, bedId: other.id, reason: "x again", idempotencyKey: key() }), "CONFLICT");
    // somebody else into the occupied bed
    const someone = await registerPatient(reception, newPatientInput());
    await expectDomainError(ip.admitPatient(reception, { patientId: someone.patient.id, departmentId: gm.id, attendingId: doctor.staffId, bedId: bed.id, reason: "Fever", idempotencyKey: key() }), "CONFLICT");
    // out-of-service bed
    const broken = await prisma.bed.findFirstOrThrow({ where: { label: "B2-3" } });
    await expectDomainError(ip.admitPatient(reception, { patientId: someone.patient.id, departmentId: gm.id, attendingId: doctor.staffId, bedId: broken.id, reason: "Fever", idempotencyKey: key() }), "VALIDATION");
  });

  it("patient sees 'My hospital stay' with ward, bed and attending", async () => {
    const stay = await portal.currentStay(patient);
    expect(stay?.id).toBe(admissionId);
    expect(stay?.bedAssignments.find((b) => !b.endedAt)?.bed.id).toBe(firstBedId);
    expect(stay?.attending.displayName).toBe(doctor.name);
  });

  it("transfers transactionally and keeps the bed history", async () => {
    const target = await freeBed("GW-B");
    secondBedId = target.id;
    await ip.transferBed(nurse, admissionId, { bedId: target.id, reason: "Closer to nursing station" });
    const history = await prisma.bedAssignment.findMany({ where: { admissionId }, orderBy: { startedAt: "asc" } });
    expect(history).toHaveLength(2);
    expect(history[0].bedId).toBe(firstBedId);
    expect(history[0].endedAt).not.toBeNull();
    expect(history[1].bedId).toBe(secondBedId);
    expect(history[1].endedAt).toBeNull();
    // the first bed is free again
    expect(await prisma.bedAssignment.count({ where: { bedId: firstBedId, endedAt: null } })).toBe(0);
  });

  it("ward nurses document only for patients on their wards", async () => {
    await clinical.recordVitals(nurse, { patientId, admissionId, temperatureC: "38.4", pulse: "104", systolic: "118", diastolic: "74", spo2: "93" });
    const noteId = await clinical.saveNoteDraft(nurse, { patientId, admissionId, type: "NURSING", observation: "Febrile, on room air", care: "Tepid sponging, oral fluids" });
    await clinical.finalizeNote(nurse, noteId);
    // ICU nurse has no assignment to General Ward B
    await expectDomainError(clinical.recordVitals(icuNurse, { patientId, admissionId, pulse: "90" }), "FORBIDDEN");
    // nurses cannot write physician notes
    await expectDomainError(clinical.saveNoteDraft(nurse, { patientId, admissionId, type: "PROGRESS", subjective: "x" }), "FORBIDDEN");
    // impossible vitals are rejected
    await expect(clinical.recordVitals(nurse, { patientId, admissionId, pulse: "900" })).rejects.toThrow(/out of range/);
  });

  it("discharge requires a finalized discharge summary, releases the bed and posts room charges once", async () => {
    await expectDomainError(ip.dischargePatient(doctor, admissionId, { disposition: "HOME" }), "STATE");
    const noteId = await clinical.saveNoteDraft(doctor, { patientId, admissionId, type: "DISCHARGE_SUMMARY", diagnosis: "Community-acquired pneumonia", course: "Improved on IV antibiotics", instructions: "Complete oral antibiotics. Return if breathless.", followUp: "GM clinic in 1 week" });
    await expectDomainError(ip.dischargePatient(doctor, admissionId, { disposition: "HOME" }), "STATE"); // still draft
    await clinical.finalizeNote(doctor, noteId);
    await ip.dischargePatient(doctor, admissionId, { disposition: "HOME" });
    await expectDomainError(ip.dischargePatient(doctor, admissionId, { disposition: "HOME" }), "STATE");

    expect(await prisma.bedAssignment.count({ where: { bedId: secondBedId, endedAt: null } })).toBe(0);
    const roomCharges = await prisma.charge.count({ where: { admissionId, category: "ROOM" } });
    expect(roomCharges).toBeGreaterThanOrEqual(1);
    const posted = await billing.refreshAdmissionCharges(cashier, admissionId);
    expect(posted).toBe(0);
    expect(await prisma.charge.count({ where: { admissionId, category: "ROOM" } })).toBe(roomCharges);
    expect(await portal.currentStay(patient)).toBeNull();
  });

  it("the published discharge summary and the stay appear in the patient's history", async () => {
    const note = await prisma.clinicalNote.findFirstOrThrow({ where: { admissionId, type: "DISCHARGE_SUMMARY" } });
    const d = await docs.draftFromNote(doctor, note.id);
    await docs.publishDocument(doctor, d.id);
    const stay = await portal.myStay(patient, admissionId);
    expect(stay.status).toBe("DISCHARGED");
    expect(stay.documents.map((x) => x.id)).toContain(d.id);
    expect(stay.bedAssignments).toHaveLength(2);
  });

  it("a doctor outside the patient's care scope cannot discharge or open the chart", async () => {
    const other = await staff("dr.rao@riverbend.test"); // paediatrics, ASSIGNED scope
    await expectDomainError(clinical.getChart(other, patientId), "FORBIDDEN");
    const denied = await prisma.auditEvent.findFirst({ where: { actorUserId: other.userId, patientId, outcome: "DENIED" }, orderBy: { id: "desc" } });
    expect(denied?.action).toBe("chart.access");
  });
});
