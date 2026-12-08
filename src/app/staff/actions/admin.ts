"use server";

import { runAction, formToObject, type ActionResult } from "@/server/action";
import { staffForAction } from "@/server/actor";
import * as admin from "@/server/services/admin";
import * as security from "@/server/services/security";

const obj = (fd: FormData) => formToObject(fd);

export async function saveSettingsAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await admin.saveSettings(await staffForAction("admin.config"), obj(fd));
    return { ok: true, message: "Settings saved." };
  });
}
export async function saveDepartmentAction(id: string | null, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await admin.saveDepartment(await staffForAction("admin.config"), id, obj(fd));
    return { ok: true, message: "Department saved." };
  });
}
export async function departmentActiveAction(id: string, active: boolean): Promise<ActionResult> {
  return runAction(async () => {
    await admin.setDepartmentActive(await staffForAction("admin.config"), id, active);
    return { ok: true, message: active ? "Department reopened." : "Department closed." };
  });
}
export async function saveServiceAction(id: string | null, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await admin.saveService(await staffForAction("admin.config"), id, obj(fd));
    return { ok: true, message: "Service charge saved. New prices apply to new charges only." };
  });
}
export async function saveWardAction(id: string | null, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await admin.saveWard(await staffForAction("admin.config"), id, obj(fd));
    return { ok: true, message: "Ward saved." };
  });
}
export async function addRoomAction(wardId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await admin.addRoom(await staffForAction("admin.config"), wardId, String(fd.get("name") ?? ""));
    return { ok: true, message: "Room added." };
  });
}
export async function addBedsAction(roomId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const n = await admin.addBeds(await staffForAction("admin.config"), roomId, String(fd.get("labels") ?? ""));
    return { ok: true, message: `${n} bed(s) added.` };
  });
}
export async function saveLabTestAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await admin.saveLabTest(await staffForAction("admin.config"), obj(fd));
    return { ok: true, message: "Lab test added." };
  });
}
export async function saveMedicineAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await admin.saveMedicine(await staffForAction(["admin.config", "pharmacy.stock"]), obj(fd));
    return { ok: true, message: "Medicine added." };
  });
}

// ── Security ──
export async function inviteStaffAction(fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    const res = await security.inviteStaff(await staffForAction("security.manage"), obj(fd));
    return {
      ok: true,
      message: res.link
        ? `Invitation created (single use, 72 hours). Share securely: ${res.link}`
        : "Invitation e-mailed.",
    };
  });
}
export async function revokeInviteAction(id: string): Promise<ActionResult> {
  return runAction(async () => {
    await security.revokeStaffInvitation(await staffForAction("security.manage"), id);
    return { ok: true, message: "Invitation revoked." };
  });
}
export async function updateAccessAction(staffId: string, fd: FormData): Promise<ActionResult> {
  return runAction(async () => {
    await security.updateStaffAccess(await staffForAction("security.manage"), staffId, obj(fd));
    return { ok: true, message: "Access updated. It applies to this person's open sessions immediately." };
  });
}
export async function setStaffStatusAction(staffId: string, status: "ACTIVE" | "DISABLED"): Promise<ActionResult> {
  return runAction(async () => {
    await security.setStaffStatus(await staffForAction("security.manage"), staffId, status);
    return { ok: true, message: status === "DISABLED" ? "Account disabled and all sessions revoked." : "Account re-enabled." };
  });
}
export async function resetMfaAction(staffId: string): Promise<ActionResult> {
  return runAction(async () => {
    await security.resetStaffMfa(await staffForAction("security.manage"), staffId);
    return { ok: true, message: "Two-step verification reset. They must enrol again at next sign-in." };
  });
}
export async function revokeSessionAction(sessionId: string): Promise<ActionResult> {
  return runAction(async () => {
    await security.revokeSession(await staffForAction("security.manage"), sessionId);
    return { ok: true, message: "Session revoked." };
  });
}
