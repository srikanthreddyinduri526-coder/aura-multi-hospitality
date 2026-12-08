"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { staffForAction } from "@/server/actor";
import * as patients from "@/server/services/patients";
import * as op from "@/server/services/outpatient";
import * as ip from "@/server/services/inpatient";

const obj = (fd: FormData) => formToObject(fd);

export async function registerPatientAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction("patient.register");
    // Stop before creating a record when an existing one looks like the same
    // person; reception must look at the matches and confirm explicitly.
    if (fd.get("notDuplicate") !== "on") {
      const matches = await patients.checkPossibleDuplicates(actor, obj(fd));
      if (matches.length) {
        return {
          ok: false,
          error: `${matches.length} existing record(s) may be the same person. Open them to check; use the existing record if it matches, or tick the confirmation and register again.`,
          data: {
            duplicates: matches.map((m) => ({
              id: m.id,
              mrn: m.mrn,
              name: `${m.lastName.toUpperCase()}, ${m.firstName}`,
              dateOfBirth: m.dateOfBirth.toISOString().slice(0, 10),
              reason: m.reason,
            })),
          },
        };
      }
    }
    const res = await patients.registerPatient(actor, obj(fd));
    return {
      ok: true,
      message: res.duplicates
        ? `Registered ${res.patient.mrn}. ${res.duplicates} possible duplicate record(s) were flagged for review.`
        : `Registered ${res.patient.mrn}.`,
      redirectTo: `/staff/patients/${res.patient.id}?registered=1${res.duplicates ? "&dups=" + res.duplicates : ""}`,
    };
  });
}

export async function updatePatientAction(patientId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction("patient.update");
    await patients.updatePatientDemographics(actor, patientId, obj(fd));
    return { ok: true, message: "Patient details saved." };
  });
}

export async function invitePatientAction(patientId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction("patient.invite");
    const res = await patients.invitePatientToPortal(actor, patientId, String(fd.get("email") ?? ""));
    return {
      ok: true,
      message: res.link
        ? `Invitation created (valid 72 hours, single use).${res.delivered ? " A copy was sent to the development outbox." : ""}\nHand this link to the patient: ${res.link}`
        : "Invitation e-mailed to the patient.",
    };
  });
}

export async function resolveDuplicateAction(flagId: string, decision: "NOT_DUPLICATE" | "CONFIRMED_DUPLICATE"): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction("patient.duplicates");
    await patients.resolveDuplicateFlag(actor, flagId, decision);
    return { ok: true, message: "Review recorded." };
  });
}

export async function confirmAppointmentAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await op.confirmAppointment(await staffForAction("appointment.manage"), id, obj(fd));
    return { ok: true, message: "Appointment confirmed. The patient can see it in their portal." };
  });
}

export async function proposeAppointmentAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await op.proposeAppointmentTime(await staffForAction("appointment.manage"), id, obj(fd));
    return { ok: true, message: "New time proposed. The patient can accept it from their portal." };
  });
}

export async function declineAppointmentAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await op.declineAppointment(await staffForAction("appointment.manage"), id, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Request declined; the reason is visible to the patient." };
  });
}

export async function cancelAppointmentAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await op.cancelAppointmentByStaff(await staffForAction("appointment.manage"), id, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Appointment cancelled." };
  });
}

export async function bookAppointmentAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const appt = await op.bookAppointment(await staffForAction("appointment.manage"), obj(fd));
    return { ok: true, message: "Appointment booked.", redirectTo: `/staff/appointments/${appt.id}` };
  });
}

export async function checkInAction(appointmentId: string): Promise<ActionResult> {
  return runAction(async () => {
    const v = await op.checkInAppointment(await staffForAction("visit.manage"), appointmentId);
    return { ok: true, message: `Checked in — queue number ${v.queueNumber}.`, redirectTo: `/staff/queue?highlight=${v.id}` };
  });
}

export async function walkInAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const v = await op.registerWalkIn(await staffForAction("visit.manage"), obj(fd));
    return { ok: true, message: `Added to the queue — number ${v.queueNumber}.`, redirectTo: `/staff/queue?highlight=${v.id}` };
  });
}

export async function assignClinicianAction(visitId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await op.assignVisitClinician(await staffForAction("visit.manage"), visitId, String(fd.get("clinicianId") ?? ""));
    return { ok: true, message: "Clinician assigned." };
  });
}

export async function cancelVisitAction(visitId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await op.cancelVisit(await staffForAction("visit.manage"), visitId, String(fd.get("reason") ?? "left"));
    return { ok: true, message: "Visit cancelled." };
  });
}

export async function admitAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const a = await ip.admitPatient(await staffForAction("admission.admit"), obj(fd));
    return { ok: true, message: `Admitted — ${a.number}.`, redirectTo: `/staff/inpatients/${a.id}` };
  });
}

export async function transferAction(admissionId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await ip.transferBed(await staffForAction("admission.transfer"), admissionId, obj(fd));
    return { ok: true, message: "Transfer completed. Bed history updated." };
  });
}

export async function dischargeAction(admissionId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await ip.dischargePatient(await staffForAction("admission.discharge"), admissionId, obj(fd));
    return { ok: true, message: "Patient discharged. The bed is now available and room charges were posted." };
  });
}

export async function careTeamAction(admissionId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await ip.addCareTeamMember(await staffForAction(["admission.admit", "admission.discharge"]), admissionId, String(fd.get("staffId") ?? ""), String(fd.get("role") ?? ""));
    return { ok: true, message: "Care team updated." };
  });
}

export async function bedServiceAction(bedId: string, outOfService: boolean, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await ip.setBedService(await staffForAction("admin.config"), bedId, outOfService, String(fd.get("reason") ?? ""));
    return { ok: true, message: outOfService ? "Bed marked out of service." : "Bed returned to service." };
  });
}
