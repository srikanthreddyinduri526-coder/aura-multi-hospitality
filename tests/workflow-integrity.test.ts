import { beforeAll, describe, expect, it } from "vitest";
import { expectDomainError, key, localSlot, newPatientInput, patientActor, prisma, staff } from "./support/fixtures";
import type { StaffActor } from "@/server/actor";
import { registerPatient } from "@/server/services/patients";
import * as op from "@/server/services/outpatient";

// SEC-07: confirmed appointments could be booked or confirmed for a time that
// had already passed, which distorts schedules, no-show figures and audit timelines.
describe("appointments cannot be booked into the past", () => {
  let reception: StaffActor, doctor: StaffActor;
  let gmId: string;

  beforeAll(async () => {
    [reception, doctor] = await Promise.all([staff("reception@riverbend.test"), staff("dr.mehta@riverbend.test")]);
    gmId = (await prisma.department.findFirstOrThrow({ where: { code: "GM" } })).id;
  });

  it("desk booking with a past start is refused and nothing is stored", async () => {
    const p = await registerPatient(reception, newPatientInput());
    const idem = key();
    const err = await expectDomainError(
      op.bookAppointment(reception, { patientId: p.patient.id, departmentId: gmId, clinicianId: doctor.staffId, start: localSlot(-3, 10), durationMinutes: 15, reason: "Backdated", idempotencyKey: idem }),
      "VALIDATION",
    );
    expect(err.message).toMatch(/already passed/);
    expect(await prisma.appointment.count({ where: { idempotencyKey: idem } })).toBe(0);
  });

  it("confirming a patient request for a past time is refused; the request stays open", async () => {
    const anita = await patientActor("anita.sharma@patient.test");
    const a = await op.requestAppointment(anita, { departmentId: gmId, preferredStart: localSlot(25, 9), reason: "Follow-up review", idempotencyKey: key() });
    await expectDomainError(op.confirmAppointment(reception, a.id, { clinicianId: doctor.staffId, start: localSlot(-1, 9), durationMinutes: 15 }), "VALIDATION");
    expect((await prisma.appointment.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("REQUESTED");
  });

  it("a future desk booking still succeeds", async () => {
    const p = await registerPatient(reception, newPatientInput());
    const appt = await op.bookAppointment(reception, { patientId: p.patient.id, departmentId: gmId, clinicianId: doctor.staffId, start: localSlot(31, 15, 45), durationMinutes: 15, reason: "Future booking", idempotencyKey: key() });
    expect(appt.status).toBe("CONFIRMED");
  });
});
