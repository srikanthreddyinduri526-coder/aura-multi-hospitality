import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { expectDomainError, key, newPatientInput, patientActor, prisma, staff } from "./support/fixtures";
import { loadPatientActor, loadStaffActor, type StaffActor } from "@/server/actor";
import { assertChartAccess } from "@/server/scope";
import { throttle } from "@/server/throttle";
import { mfaRequiredFor } from "@/server/env";
import * as clinical from "@/server/services/clinical";
import * as docs from "@/server/services/documents";
import * as billing from "@/server/services/billing";
import * as portal from "@/server/services/portal";
import * as lab from "@/server/services/lab";
import * as sec from "@/server/services/security";
import * as op from "@/server/services/outpatient";
import { registerPatient } from "@/server/services/patients";
import { DEMO_PASSWORD_FOR_TESTS } from "./support/constants";

async function sessionFor(userId: string) {
  const id = randomUUID();
  await prisma.session.create({ data: { id, token: randomUUID(), userId, expiresAt: new Date(Date.now() + 3600_000) } });
  return id;
}

describe("authorization: deny by default and care scope", () => {
  let anitaId: string, vikramId: string;
  beforeAll(async () => {
    anitaId = (await prisma.patientAccount.findFirstOrThrow({ where: { user: { email: "anita.sharma@patient.test" } } })).patientId;
    vikramId = (await prisma.patientAccount.findFirstOrThrow({ where: { user: { email: "vikram.singh@patient.test" } } })).patientId;
  });

  it("cashier, lab, pharmacy and admin roles cannot open clinical charts; each denial is audited", async () => {
    for (const email of ["cashier@riverbend.test", "lab@riverbend.test", "pharmacy@riverbend.test", "admin@riverbend.test"]) {
      const a = await staff(email);
      await expectDomainError(clinical.getChart(a, vikramId), "FORBIDDEN");
      const ev = await prisma.auditEvent.findFirst({ where: { actorUserId: a.userId, outcome: "DENIED" }, orderBy: { id: "desc" } });
      expect(ev).toMatchObject({ action: "access.denied", entityType: "Patient", entityId: vikramId, patientId: vikramId });
      expect(ev?.at).toBeInstanceOf(Date);
    }
  });

  it("cashier cannot read clinical notes even by id", async () => {
    const cashier = await staff("cashier@riverbend.test");
    const note = await prisma.clinicalNote.findFirstOrThrow({ where: { patientId: vikramId } });
    await expectDomainError(clinical.getNote(cashier, note.id), "FORBIDDEN");
  });

  it("lab staff see identification fields only on the lab worklist", async () => {
    const labTech = await staff("lab@riverbend.test");
    const q = await lab.labQueue(labTech, { status: "ALL" });
    const p = q.rows[0].patient as Record<string, unknown>;
    expect(Object.keys(p).sort()).toEqual(["dateOfBirth", "firstName", "id", "lastName", "mrn", "sex"]);
  });

  it("an ASSIGNED-scope doctor cannot open an unrelated patient's chart; a DEPARTMENT-scope doctor can open their department's patients", async () => {
    const rao = await staff("dr.rao@riverbend.test"); // paediatrics
    await expectDomainError(assertChartAccess(rao, vikramId), "FORBIDDEN");
    const iyer = await staff("dr.iyer@riverbend.test"); // general medicine, department scope
    await expect(assertChartAccess(iyer, vikramId)).resolves.toBeUndefined();
  });

  it("a doctor cannot start a consultation for a patient outside their scope", async () => {
    const reception = await staff("reception@riverbend.test");
    const gm = await prisma.department.findFirstOrThrow({ where: { code: "GM" } });
    const p = await registerPatient(reception, newPatientInput());
    const v = await op.registerWalkIn(reception, { patientId: p.patient.id, departmentId: gm.id, reason: "Headache", idempotencyKey: key() });
    await expectDomainError(op.startConsultation(await staff("dr.bose@riverbend.test"), v.id), "FORBIDDEN");
  });

  it("patients cannot reach another patient's documents, invoices, receipts, visits or stays (all look 'not found')", async () => {
    const anita = await patientActor("anita.sharma@patient.test");
    const farahId = (await prisma.patientAccount.findFirstOrThrow({ where: { user: { email: "farah.siddiqui@patient.test" } } })).patientId;
    const doc = await prisma.patientDocument.findFirstOrThrow({ where: { patientId: farahId, status: "PUBLISHED" } });
    const inv = await prisma.invoice.findFirstOrThrow({ where: { patientId: farahId } });
    const stay = await prisma.admission.findFirstOrThrow({ where: { patientId: farahId } });
    const visit = await prisma.visit.findFirst({ where: { patientId: vikramId } });
    await expectDomainError(docs.getDocumentForPatient(anita, doc.id), "NOT_FOUND");
    await expectDomainError(billing.getInvoiceForPatient(anita, inv.id), "NOT_FOUND");
    await expectDomainError(portal.myStay(anita, stay.id), "NOT_FOUND");
    if (visit) await expectDomainError(portal.myVisit(anita, visit.id), "NOT_FOUND");
    const pay = await prisma.payment.findFirst({ where: { patientId: { not: anitaId } } });
    if (pay) await expectDomainError(billing.getReceipt(anita, pay.id), "NOT_FOUND");
  });

  it("unpublished and withdrawn documents are invisible to the patient", async () => {
    const anita = await patientActor("anita.sharma@patient.test");
    const draft = await prisma.patientDocument.findFirstOrThrow({ where: { patientId: anitaId, status: "DRAFT" } });
    await expectDomainError(docs.getDocumentForPatient(anita, draft.id), "NOT_FOUND");
    expect((await portal.myDocuments(anita)).map((d) => d.id)).not.toContain(draft.id);
    const published = await prisma.patientDocument.findFirstOrThrow({ where: { patientId: anitaId, status: "PUBLISHED" } });
    const author = await prisma.staffProfile.findUniqueOrThrow({ where: { id: published.authorId }, include: { user: true } });
    const doctor = await staff(author.user.email);
    await docs.withdrawDocument(doctor, published.id, "Issued to the wrong encounter");
    await expectDomainError(docs.getDocumentForPatient(anita, published.id), "NOT_FOUND");
  });

  it("staff accounts cannot act as patients and vice versa", async () => {
    const staffUser = await prisma.user.findUniqueOrThrow({ where: { email: "cashier@riverbend.test" } });
    const patientUser = await prisma.user.findUniqueOrThrow({ where: { email: "anita.sharma@patient.test" } });
    expect(await loadPatientActor(staffUser.id)).toBeNull();
    expect(await loadStaffActor(patientUser.id)).toBeNull();
  });
});

describe("account security", () => {
  let admin: StaffActor;
  beforeAll(async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { email: "admin@riverbend.test" } });
    const sid = await sessionFor(u.id);
    admin = (await loadStaffActor(u.id, { id: sid, stepUpAt: null }))!;
  });

  it("security changes require re-authentication; a wrong password is refused and audited", async () => {
    await expectDomainError(sec.inviteStaff(admin, { email: `x-${key().slice(0, 6)}@riverbend.test`, displayName: "New Person", roles: ["NURSE"], careScope: "ASSIGNED" }), "FORBIDDEN");
    await expectDomainError(sec.stepUp(admin, "wrong-password-1"), "VALIDATION");
    const fail = await prisma.auditEvent.findFirst({ where: { actorUserId: admin.userId, action: "auth.step_up", outcome: "FAILURE" } });
    expect(fail).not.toBeNull();
    await sec.stepUp(admin, DEMO_PASSWORD_FOR_TESTS);
    const s = await prisma.session.findUniqueOrThrow({ where: { id: admin.sessionId! } });
    expect(s.stepUpAt).not.toBeNull();
  });

  it("no self-escalation: an administrator cannot change their own access or disable themselves", async () => {
    const fresh = await staff("admin@riverbend.test", { steppedUp: true });
    await expectDomainError(sec.updateStaffAccess(fresh, fresh.staffId, { roles: ["ADMIN", "DOCTOR"], careScope: "HOSPITAL" }), "FORBIDDEN");
    await expectDomainError(sec.setStaffStatus(fresh, fresh.staffId, "DISABLED"), "FORBIDDEN");
    const ev = await prisma.auditEvent.findFirst({ where: { actorUserId: fresh.userId, action: "security.access_change", outcome: "DENIED" } });
    expect(ev?.details).toMatchObject({ reason: "self_change" });
  });

  it("staff invitation → single-use acceptance → role change applies on the next request → disable revokes sessions at once", async () => {
    const a = await staff("admin@riverbend.test", { steppedUp: true });
    const email = `inv-${key().slice(0, 8)}@riverbend.test`;
    const res = await sec.inviteStaff(a, { email, displayName: "Test Nurse", roles: ["NURSE"], careScope: "ASSIGNED" });
    const token = new URL(res.link!).pathname.split("/").pop()!;
    await sec.acceptStaffInvitation(token, { password: "Strong-pass-2026", confirm: "Strong-pass-2026" }, "10.0.0.9");
    await expectDomainError(sec.acceptStaffInvitation(token, { password: "Strong-pass-2026", confirm: "Strong-pass-2026" }, "10.0.0.9"), "STATE");

    const user = await prisma.user.findUniqueOrThrow({ where: { email }, include: { staff: true } });
    const sid = await sessionFor(user.id);
    const before = (await loadStaffActor(user.id))!;
    expect(before.perms.has("ward.care")).toBe(true);
    await sec.updateStaffAccess(a, user.staff!.id, { roles: ["CASHIER"], careScope: "ASSIGNED" });
    const after = (await loadStaffActor(user.id))!;
    expect(after.perms.has("ward.care")).toBe(false);
    expect(after.perms.has("billing.view")).toBe(true);

    await sec.setStaffStatus(a, user.staff!.id, "DISABLED");
    expect(await loadStaffActor(user.id)).toBeNull();
    expect(await prisma.session.findUnique({ where: { id: sid } })).toBeNull();
  });

  it("expired and revoked invitations cannot be used", async () => {
    const a = await staff("admin@riverbend.test", { steppedUp: true });
    const r1 = await sec.inviteStaff(a, { email: `exp-${key().slice(0, 8)}@riverbend.test`, displayName: "Expired Person", roles: ["CASHIER"], careScope: "ASSIGNED" });
    await prisma.staffInvitation.update({ where: { id: r1.invitationId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await expectDomainError(sec.acceptStaffInvitation(new URL(r1.link!).pathname.split("/").pop()!, { password: "Strong-pass-2026", confirm: "Strong-pass-2026" }, "10.0.0.10"), "STATE");
    const r2 = await sec.inviteStaff(a, { email: `rev-${key().slice(0, 8)}@riverbend.test`, displayName: "Revoked Person", roles: ["CASHIER"], careScope: "ASSIGNED" });
    await sec.revokeStaffInvitation(a, r2.invitationId);
    await expectDomainError(sec.acceptStaffInvitation(new URL(r2.link!).pathname.split("/").pop()!, { password: "Strong-pass-2026", confirm: "Strong-pass-2026" }, "10.0.0.10"), "STATE");
  });

  it("only an administrator may grant the administrator role", async () => {
    // A receptionist given security.manage by mistake still cannot mint administrators.
    const r = await staff("reception@riverbend.test", { steppedUp: true });
    r.perms.add("security.manage");
    await expectDomainError(sec.inviteStaff(r, { email: `adm-${key().slice(0, 6)}@riverbend.test`, displayName: "Sneaky Admin", roles: ["ADMIN"], careScope: "HOSPITAL" }), "FORBIDDEN");
  });

  it("weak passwords are rejected; length rules, no composition rules (ASVS V6.2.x)", async () => {
    const ok = (p: string) => sec.passwordSchema.safeParse(p).success;
    expect(ok("short1")).toBe(false); // < 10 characters
    expect(ok("x".repeat(129))).toBe(false); // > 128 characters
    // SEC-05: common passwords and context words are refused …
    expect(ok("Password123")).toBe(false);
    expect(ok("1234567890")).toBe(false);
    expect(ok("qwertyuiop")).toBe(false);
    expect(ok("Riverbend2026")).toBe(false);
    expect(ok("tessera-2026!")).toBe(false);
    // … while any composition is allowed, including long letters-only passphrases
    expect(ok("onlyletterslong")).toBe(true);
    expect(ok("correct horse battery staple")).toBe(true);
    expect(ok("Letters-and-1234")).toBe(true);
    expect(ok("riverbend tower garden swing")).toBe(true); // contains a context word but is a real passphrase
    expect(ok("a".repeat(64) + "Zb")).toBe(true); // 64+ characters permitted
    expect(sec.passwordSchema.parse("  spaced passphrase  ")).toBe("  spaced passphrase  "); // never trimmed
  });

  it("rate limiting stops repeated attempts", async () => {
    const k = `test:${key()}`;
    for (let i = 0; i < 3; i++) await throttle(k, 3, 60);
    await expectDomainError(throttle(k, 3, 60), "RATE_LIMITED");
  });

  it("MFA is always required for staff in production, whatever the waiver says", () => {
    expect(mfaRequiredFor("production", "true")).toBe(true);
    expect(mfaRequiredFor("staging", "true")).toBe(true);
    expect(mfaRequiredFor("development", "true")).toBe(false);
    expect(mfaRequiredFor("development", undefined)).toBe(true);
  });
});

describe("audit trail and uploads", () => {
  it("audit events are append-only at the database level", async () => {
    await expect(prisma.auditEvent.updateMany({ data: { action: "tampered" } })).rejects.toThrow();
    await expect(prisma.auditEvent.deleteMany({})).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe('TRUNCATE "AuditEvent"')).rejects.toThrow();
  });

  it("uploads are type-checked by content and stored privately under random names", async () => {
    const doctor = await staff("dr.mehta@riverbend.test");
    const vikram = await prisma.patientAccount.findFirstOrThrow({ where: { user: { email: "vikram.singh@patient.test" } } });
    const adm = await prisma.admission.findFirstOrThrow({ where: { patientId: vikram.patientId, status: "ACTIVE" } });
    const fake = new File([new TextEncoder().encode("<script>alert(1)</script>")], "report.pdf", { type: "application/pdf" });
    await expectDomainError(docs.createDocument(doctor, { patientId: vikram.patientId, admissionId: adm.id, type: "OTHER", title: "Fake PDF" }, fake), "VALIDATION");
    const big = new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png");
    await expectDomainError(docs.createDocument(doctor, { patientId: vikram.patientId, admissionId: adm.id, type: "OTHER", title: "Too big" }, big), "VALIDATION");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
    const d = await docs.createDocument(doctor, { patientId: vikram.patientId, admissionId: adm.id, type: "OTHER", title: "X-ray image" }, new File([png], "../../etc/passwd.png"));
    expect(d.fileKey).toMatch(/^[a-f0-9]{48}$/);
    expect(d.fileName).not.toContain("/");
    expect(d.status).toBe("DRAFT");
    const stored = await readFile(path.join(process.env.STORAGE_DIR!, d.fileKey!));
    expect(stored.length).toBe(png.length);
    // the storage directory is outside the public web root
    expect(path.resolve(process.env.STORAGE_DIR!).includes(`${path.sep}public${path.sep}`)).toBe(false);
  });
});
