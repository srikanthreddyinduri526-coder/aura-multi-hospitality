"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { staffForAction } from "@/server/actor";
import * as gov from "@/server/services/governance";
import * as net from "@/server/services/network";
import * as cgov from "@/server/services/clinical-governance";
import * as surg from "@/server/services/surgery";
import * as rad from "@/server/services/radiology";

const obj = (fd: FormData) => formToObject(fd);

// ── Platform Governance & ABDM ──

export async function saveAbdmConfigAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await gov.saveAbdmConfig(await staffForAction("platform.governance"), obj(fd));
    return { ok: true, message: "ABDM / HFR configuration saved." };
  });
}

export async function createDemoRequestAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await gov.createDemoRequest(await staffForAction("platform.governance"), obj(fd));
    return { ok: true, message: "Demo request logged." };
  });
}

export async function reviewDemoRequestAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await gov.reviewDemoRequest(await staffForAction("platform.governance"), id, obj(fd));
    return { ok: true, message: "Demo request updated." };
  });
}

// ── Hospital Network & Tariffs ──

export async function saveBranchAction(id: string | null, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await net.saveBranch(await staffForAction("branch.manage"), id, obj(fd));
    return { ok: true, message: id ? "Branch updated." : "Branch added to network." };
  });
}

export async function saveTariffPlanAction(id: string | null, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await net.saveTariffPlan(await staffForAction("tariff.manage"), id, obj(fd));
    return { ok: true, message: id ? "Tariff plan updated." : "Tariff plan created." };
  });
}

export async function setTariffRateAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await net.setTariffRate(await staffForAction("tariff.manage"), obj(fd));
    return { ok: true, message: "Tariff rate saved." };
  });
}

// ── Clinical Governance ──

export async function createClinicalReviewAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await cgov.createClinicalReview(await staffForAction(["clinical.governance", "department.manage"]), obj(fd));
    return { ok: true, message: "Clinical governance review logged." };
  });
}

export async function updateClinicalReviewAction(id: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await cgov.updateClinicalReview(await staffForAction(["clinical.governance", "department.manage"]), id, obj(fd));
    return { ok: true, message: "Clinical review updated." };
  });
}

// ── Surgery, OT & Anesthesia ──

export async function scheduleSurgeryAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const sc = await surg.scheduleSurgery(await staffForAction("surgery.manage"), obj(fd));
    return { ok: true, message: `Surgery ${sc.number} scheduled.`, redirectTo: `/staff/surgery/${sc.id}` };
  });
}

export async function recordAnesthesiaAction(caseId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await surg.recordAnesthesiaEvaluation(await staffForAction("anesthesia.manage"), caseId, obj(fd));
    return { ok: true, message: "Pre-anesthesia & ASA evaluation saved." };
  });
}

export async function transitionSurgeryAction(caseId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await surg.transitionSurgeryStatus(await staffForAction(["surgery.manage", "anesthesia.manage"]), caseId, obj(fd));
    return { ok: true, message: "Surgical case status updated." };
  });
}

// ── Radiology & Imaging ──

export async function scheduleRadiologyAction(orderId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await rad.scheduleRadiologyScan(await staffForAction("radiology.work"), orderId, String(fd.get("scheduledFor") ?? ""));
    return { ok: true, message: "Imaging scan scheduled." };
  });
}

export async function markImagingDoneAction(orderId: string): Promise<ActionResult> {
  return runAction(async () => {
    await rad.markImagingDone(await staffForAction("radiology.work"), orderId);
    return { ok: true, message: "Imaging marked complete. Ready for reporting." };
  });
}

export async function enterRadiologyReportAction(orderId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await rad.enterRadiologyReport(await staffForAction("radiology.work"), orderId, obj(fd));
    return { ok: true, message: "Radiology findings saved." };
  });
}

export async function verifyRadiologyReportAction(orderId: string, publish: boolean): Promise<ActionResult> {
  return runAction(async () => {
    await rad.verifyRadiologyReport(await staffForAction("radiology.verify"), orderId, publish);
    return { ok: true, message: publish ? "Report verified and published to patient portal." : "Report verified." };
  });
}
