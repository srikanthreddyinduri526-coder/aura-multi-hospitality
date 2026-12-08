"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { patientForAction } from "@/server/actor";
import { throttle } from "@/server/throttle";
import * as op from "@/server/services/outpatient";
import { updateOwnContact } from "@/server/services/patients";

export async function requestAppointmentAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await patientForAction();
    await throttle(`appt-request:${actor.patientId}`, 10, 3600);
    await op.requestAppointment(actor, formToObject(fd));
    return { ok: true, message: "Request sent. Reception will confirm a time or suggest another one.", redirectTo: "/patient/appointments" };
  });
}

export async function acceptProposalAction(appointmentId: string): Promise<ActionResult> {
  return runAction(async () => {
    await op.acceptProposal(await patientForAction(), appointmentId);
    return { ok: true, message: "Appointment confirmed." };
  });
}

export async function cancelOwnAppointmentAction(appointmentId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await op.cancelOwnAppointment(await patientForAction(), appointmentId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Appointment cancelled." };
  });
}

export async function updateContactAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await updateOwnContact(await patientForAction(), formToObject(fd));
    return { ok: true, message: "Contact details updated." };
  });
}
