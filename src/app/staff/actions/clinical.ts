"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { staffForAction } from "@/server/actor";
import * as op from "@/server/services/outpatient";
import * as clinical from "@/server/services/clinical";
import * as orders from "@/server/services/orders";
import * as docs from "@/server/services/documents";

const obj = (fd: FormData) => formToObject(fd);

export async function startConsultationAction(visitId: string): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction("note.write");
    const { patientId } = await op.startConsultation(actor, visitId);
    return { ok: true, message: "Consultation started.", redirectTo: `/staff/chart/${patientId}?ctx=visit:${visitId}` };
  });
}

export async function completeVisitAction(visitId: string): Promise<ActionResult> {
  return runAction(async () => {
    await op.completeVisit(await staffForAction("note.write"), visitId);
    return { ok: true, message: "Visit completed. Charges are now with billing." };
  });
}

export async function saveNoteAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const actor = await staffForAction(["note.write", "ward.care"]);
    const id = await clinical.saveNoteDraft(actor, obj(fd));
    const patientId = String(fd.get("patientId"));
    if (fd.get("intent") === "finalize") {
      await clinical.finalizeNote(actor, id);
      return { ok: true, message: "Note finalized.", redirectTo: `/staff/chart/${patientId}/notes/${id}` };
    }
    return { ok: true, message: "Draft saved.", redirectTo: `/staff/chart/${patientId}/notes/${id}` };
  });
}

export async function finalizeNoteAction(noteId: string): Promise<ActionResult> {
  return runAction(async () => {
    await clinical.finalizeNote(await staffForAction(["note.write", "ward.care"]), noteId);
    return { ok: true, message: "Note finalized. Further changes are recorded as amendments." };
  });
}

export async function amendNoteAction(noteId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await clinical.amendNote(await staffForAction(["note.write", "ward.care"]), noteId, obj(fd));
    return { ok: true, message: "Amendment saved. The previous version is preserved." };
  });
}

export async function recordVitalsAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await clinical.recordVitals(await staffForAction("ward.care"), obj(fd));
    return { ok: true, message: "Vitals recorded." };
  });
}

export async function addAllergyAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await clinical.addAllergy(await staffForAction(["note.write", "ward.care"]), obj(fd));
    return { ok: true, message: "Allergy recorded." };
  });
}

export async function deactivateAllergyAction(allergyId: string): Promise<ActionResult> {
  return runAction(async () => {
    await clinical.deactivateAllergy(await staffForAction("note.write"), allergyId);
    return { ok: true, message: "Allergy marked inactive." };
  });
}

export async function labOrderAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ids = await orders.createLabOrders(await staffForAction("order.write"), obj(fd));
    return { ok: true, message: `${ids.length} lab order(s) sent to the laboratory.` };
  });
}

export async function cancelLabOrderAction(orderId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await orders.cancelLabOrder(await staffForAction("order.write"), orderId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Lab order cancelled and its charge voided." };
  });
}

export async function radiologyOrderAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const ids = await orders.createRadiologyOrders(await staffForAction("order.write"), obj(fd));
    return { ok: true, message: `${ids.length} radiology order(s) sent to imaging.` };
  });
}

export async function cancelRadiologyOrderAction(orderId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await orders.cancelRadiologyOrder(await staffForAction("order.write"), orderId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Radiology order cancelled and its charge voided." };
  });
}

export async function prescriptionAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const o = obj(fd);
    // rows: med[], dose[], route[], freq[], days[], qty[], instr[]
    const arr = (k: string) => (Array.isArray(o[k]) ? (o[k] as string[]) : o[k] ? [o[k] as string] : []);
    const meds = arr("medicineId");
    const items = meds
      .map((medicineId, i) => ({
        medicineId,
        dose: arr("dose")[i],
        route: arr("route")[i],
        frequency: arr("frequency")[i],
        durationDays: arr("durationDays")[i],
        quantityPrescribed: arr("quantityPrescribed")[i],
        instructions: arr("instructions")[i],
      }))
      .filter((it) => it.medicineId);
    const rx = await orders.createPrescription(await staffForAction("order.write"), { ...o, items });
    return { ok: true, message: `Prescription ${rx.number} sent to the pharmacy.` };
  });
}

export async function cancelPrescriptionAction(rxId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await orders.cancelPrescription(await staffForAction("order.write"), rxId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Prescription cancelled." };
  });
}

export async function draftFromNoteAction(noteId: string): Promise<ActionResult> {
  return runAction(async () => {
    const d = await docs.draftFromNote(await staffForAction("document.publish"), noteId);
    return { ok: true, message: "Patient copy prepared. Review it, then publish.", redirectTo: `/staff/documents/${d.id}` };
  });
}

export async function draftFromLabAction(orderId: string): Promise<ActionResult> {
  return runAction(async () => {
    const d = await docs.draftFromLabOrder(await staffForAction("document.publish"), orderId);
    return { ok: true, message: "Lab report prepared. Review it, then publish.", redirectTo: `/staff/documents/${d.id}` };
  });
}

export async function draftFromRxAction(rxId: string): Promise<ActionResult> {
  return runAction(async () => {
    const d = await docs.draftFromPrescription(await staffForAction("document.publish"), rxId);
    return { ok: true, message: "Medication instructions prepared. Review, then publish.", redirectTo: `/staff/documents/${d.id}` };
  });
}

export async function createDocumentAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const file = fd.get("file");
    const d = await docs.createDocument(await staffForAction("document.publish"), obj(fd), file instanceof File ? file : null);
    const scan =
      d.scanStatus === "INFECTED" ? " The attached file failed the malware scan and has been quarantined."
      : d.scanStatus === "PENDING" || d.scanStatus === "FAILED" ? " The attached file is quarantined until the malware scan completes."
      : "";
    return { ok: true, message: `Document saved as a draft (not yet visible to the patient).${scan}`, redirectTo: `/staff/documents/${d.id}` };
  });
}

export async function publishDocumentAction(docId: string): Promise<ActionResult> {
  return runAction(async () => {
    await docs.publishDocument(await staffForAction("document.publish"), docId);
    return { ok: true, message: "Published. The patient can now see this document." };
  });
}

export async function retryScanAction(docId: string): Promise<ActionResult> {
  return runAction(async () => {
    const r = await docs.retryScan(await staffForAction("document.publish"), docId);
    const msg: Record<string, string> = {
      CLEAN: "Scan complete: the file is clean and can be published.",
      INFECTED: "The scanner found malware. The file stays quarantined.",
      PENDING: "The scanner is still unavailable. Another attempt is scheduled automatically.",
      FAILED: "The scanner is still unavailable. Try again later or contact IT.",
    };
    return { ok: true, message: msg[r ?? "PENDING"] };
  });
}

export async function withdrawDocumentAction(docId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await docs.withdrawDocument(await staffForAction("document.publish"), docId, String(fd.get("reason") ?? ""));
    return { ok: true, message: "Document withdrawn from the patient portal." };
  });
}
