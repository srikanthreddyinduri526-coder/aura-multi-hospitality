import "server-only";
import { randomBytes } from "node:crypto";
import { constants as fsConstants } from "node:fs";
import { copyFile, mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { prisma } from "../db";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type PatientActor, type StaffActor } from "../actor";
import { audit, auditSafe } from "../audit";
import { notFoundError, stateError, validationError } from "../errors";
import { quarantineDir, storageDir } from "../env";
import { scanBuffer, ScannerError } from "../scanner";
import { parseIntSetting, SCAN_MAX_ATTEMPTS_DEFAULT } from "@/lib/runtime-config";
import type { ScanStatus } from "@/generated/prisma/enums";
import { assertChartAccess } from "../scope";
import { NOTE_SECTIONS, resolveContext, type NoteContent } from "./clinical";

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

/** Accept only formats identified by their file signature, not by the client-supplied type. */
export function sniffMime(buf: Uint8Array): "application/pdf" | "image/png" | "image/jpeg" | null {
  if (buf.length >= 5 && buf[0] === 0x25 && buf[1] === 0x50 && buf[2] === 0x44 && buf[3] === 0x46 && buf[4] === 0x2d) return "application/pdf";
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) return "image/png";
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  return null;
}

const DOC_TYPES = ["VISIT_SUMMARY", "LAB_REPORT", "PRESCRIPTION", "DISCHARGE_SUMMARY", "MEDICATION_INSTRUCTIONS", "FOLLOW_UP_INSTRUCTIONS", "OTHER"] as const;

export type DocBody = { sections: { heading: string; text: string }[] };

function noteToBody(type: string, content: NoteContent, patientFacingOnly: boolean): DocBody {
  const sections = (NOTE_SECTIONS[type] ?? [])
    .filter((s) => (content[s.key] ?? "").trim())
    .filter((s) => !patientFacingOnly || ["patientAdvice", "diagnosis", "medications", "instructions", "followUp", "assessment", "plan", "course", "procedures"].includes(s.key))
    .map((s) => ({ heading: s.label.replace(/ \(plain language\)/, ""), text: content[s.key] }));
  return { sections };
}

async function createDraft(actor: StaffActor, data: Prisma.PatientDocumentUncheckedCreateInput) {
  const doc = await prisma.patientDocument.create({ data: { ...data, status: "DRAFT", authorId: actor.staffId } });
  await audit({ actor: asAuditActor(actor), action: "document.create", entityType: "PatientDocument", entityId: doc.id, patientId: doc.patientId, details: { type: doc.type } });
  return doc;
}

/** Prepare a patient copy of a finalized note (visit summary or discharge summary). */
export async function draftFromNote(actor: StaffActor, noteId: string) {
  await authorize(actor, "document.publish", { entityType: "ClinicalNote", entityId: noteId });
  const note = await prisma.clinicalNote.findUnique({ where: { id: noteId } });
  if (!note) throw notFoundError("Note");
  await assertChartAccess(actor, note.patientId);
  if (note.status !== "FINAL") throw stateError("Finalize the note before sharing it with the patient.");
  if (note.type === "NURSING" || note.type === "PROGRESS") throw stateError("Nursing and progress notes are not shared with patients.");
  const isDischarge = note.type === "DISCHARGE_SUMMARY";
  return createDraft(actor, {
    patientId: note.patientId,
    visitId: note.visitId,
    admissionId: note.admissionId,
    type: isDischarge ? "DISCHARGE_SUMMARY" : "VISIT_SUMMARY",
    title: isDischarge ? "Discharge summary and instructions" : "Visit summary",
    body: noteToBody(note.type, note.content as NoteContent, true) as unknown as Prisma.InputJsonValue,
    sourceNoteId: note.id,
    authorId: actor.staffId,
  });
}

export async function draftFromLabOrder(actor: StaffActor, orderId: string) {
  await authorize(actor, "document.publish", { entityType: "LabOrder", entityId: orderId });
  const order = await prisma.labOrder.findUnique({ where: { id: orderId }, include: { test: true, results: { orderBy: { version: "desc" }, take: 1 } } });
  if (!order) throw notFoundError("Lab order");
  await assertChartAccess(actor, order.patientId);
  if (order.status !== "RELEASED" || !order.results[0]) throw stateError("Only released results can be shared.");
  const r = order.results[0];
  return createDraft(actor, {
    patientId: order.patientId,
    visitId: order.visitId,
    admissionId: order.admissionId,
    type: "LAB_REPORT",
    title: `Lab report: ${order.test.name}`,
    body: {
      sections: [
        { heading: "Test", text: `${order.test.name} (${order.number})` },
        { heading: "Result", text: `${r.value}${r.unit ? " " + r.unit : ""}` },
        ...(r.refRange ? [{ heading: "Reference range", text: `${r.refRange}${r.unit ? " " + r.unit : ""}` }] : []),
        { heading: "Interpretation", text: r.flag === "NORMAL" ? "Within the reference range" : `Flagged ${r.flag.toLowerCase()} — your clinician will discuss this with you` },
        ...(r.comment ? [{ heading: "Comment", text: r.comment }] : []),
      ],
    } as unknown as Prisma.InputJsonValue,
    sourceLabOrderId: order.id,
    authorId: actor.staffId,
  });
}

export async function draftFromPrescription(actor: StaffActor, rxId: string) {
  await authorize(actor, "document.publish", { entityType: "Prescription", entityId: rxId });
  const rx = await prisma.prescription.findUnique({ where: { id: rxId }, include: { items: { include: { medicine: true } } } });
  if (!rx) throw notFoundError("Prescription");
  await assertChartAccess(actor, rx.patientId);
  return createDraft(actor, {
    patientId: rx.patientId,
    visitId: rx.visitId,
    admissionId: rx.admissionId,
    type: "PRESCRIPTION",
    title: `Prescription ${rx.number}`,
    body: {
      sections: [
        ...rx.items.map((i) => ({
          heading: `${i.medicine.name} ${i.medicine.strength}`,
          text: `${i.dose} ${i.route}, ${i.frequency} for ${i.durationDays} day(s). Quantity: ${i.quantityPrescribed} ${i.medicine.unit}.${i.instructions ? " " + i.instructions : ""}`,
        })),
        ...(rx.notes ? [{ heading: "Notes", text: rx.notes }] : []),
      ],
    } as unknown as Prisma.InputJsonValue,
    sourcePrescriptionId: rx.id,
    authorId: actor.staffId,
  });
}

export const freeDocInput = z.object({
  patientId: z.string().min(1),
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  type: z.enum(DOC_TYPES),
  title: z.string().trim().min(3, "Enter a title").max(120),
  text: z.string().trim().max(8000).optional(),
});

/** Free-text instructions and/or an uploaded file (PDF, PNG, JPEG ≤ 5 MB). */
export async function createDocument(actor: StaffActor, raw: Record<string, unknown>, file?: File | null) {
  const input = freeDocInput.parse(raw);
  await authorize(actor, "document.publish", { entityType: "Patient", entityId: input.patientId, patientId: input.patientId });
  await assertChartAccess(actor, input.patientId);
  const ctx = await resolveContext(input.patientId, input);
  let fileData: Pick<Prisma.PatientDocumentUncheckedCreateInput, "fileKey" | "fileName" | "mimeType" | "sizeBytes" | "scanStatus" | "nextScanAt"> = {};
  if (file && file.size > 0) {
    if (file.size > MAX_UPLOAD_BYTES) throw validationError("Files must be 5 MB or smaller.", { file: ["Too large"] });
    const buf = new Uint8Array(await file.arrayBuffer());
    const mime = sniffMime(buf);
    if (!mime) throw validationError("Only PDF, PNG or JPEG files can be attached.", { file: ["Unsupported file type"] });
    // Uploads land in quarantine and are only moved to private storage once the
    // malware scan reports them clean.
    const key = randomBytes(24).toString("hex");
    const dir = path.resolve(quarantineDir());
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, key), buf, { flag: "wx" });
    const safeName = (file.name || "document").replace(/[^\w.\- ]+/g, "_").slice(0, 100);
    fileData = { fileKey: key, fileName: safeName, mimeType: mime, sizeBytes: buf.length, scanStatus: "PENDING", nextScanAt: new Date() };
  }
  if (!input.text && !fileData.fileKey) throw validationError("Add text or attach a file.");
  const doc = await createDraft(actor, {
    patientId: input.patientId,
    ...ctx,
    type: input.type,
    title: input.title,
    body: input.text ? ({ sections: [{ heading: input.title, text: input.text }] } as unknown as Prisma.InputJsonValue) : undefined,
    ...fileData,
    authorId: actor.staffId,
  });
  // First scan attempt right away; a scanner outage leaves the file quarantined
  // and queued for retry rather than failing the upload.
  const scanStatus = fileData.fileKey ? await processScan(doc.id).catch(() => "PENDING" as const) : null;
  return { ...doc, scanStatus };
}

export async function publishDocument(actor: StaffActor, docId: string) {
  await authorize(actor, "document.publish", { entityType: "PatientDocument", entityId: docId });
  const doc = await prisma.patientDocument.findUnique({ where: { id: docId } });
  if (!doc) throw notFoundError("Document");
  await assertChartAccess(actor, doc.patientId);
  if (doc.fileKey && doc.scanStatus !== "CLEAN") {
    throw stateError("The attached file has not passed the malware scan, so this document cannot be published yet.");
  }
  const n = await prisma.patientDocument.updateMany({
    where: { id: docId, status: "DRAFT" },
    data: { status: "PUBLISHED", publishedAt: new Date(), publishedById: actor.staffId },
  });
  if (n.count === 0) throw stateError("Only draft documents can be published.");
  await audit({ actor: asAuditActor(actor), action: "document.publish", entityType: "PatientDocument", entityId: docId, patientId: doc.patientId, details: { type: doc.type } });
}

export async function withdrawDocument(actor: StaffActor, docId: string, reasonRaw: string) {
  await authorize(actor, "document.publish", { entityType: "PatientDocument", entityId: docId });
  const reason = z.string().trim().min(5, "Explain why").max(300).parse(reasonRaw);
  const doc = await prisma.patientDocument.findUnique({ where: { id: docId } });
  if (!doc) throw notFoundError("Document");
  await assertChartAccess(actor, doc.patientId);
  const n = await prisma.patientDocument.updateMany({
    where: { id: docId, status: { in: ["PUBLISHED", "DRAFT"] } },
    data: { status: "WITHDRAWN", withdrawnAt: new Date(), withdrawnById: actor.staffId, withdrawReason: reason },
  });
  if (n.count === 0) throw stateError("This document was already withdrawn.");
  await audit({ actor: asAuditActor(actor), action: "document.withdraw", entityType: "PatientDocument", entityId: docId, patientId: doc.patientId });
}

async function authorNames(ids: (string | null)[]) {
  const staff = await prisma.staffProfile.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, displayName: true, title: true } });
  return Object.fromEntries(staff.map((s) => [s.id, s.title ? `${s.displayName}, ${s.title}` : s.displayName])) as Record<string, string>;
}

export async function getDocumentForStaff(actor: StaffActor, docId: string) {
  const doc = await prisma.patientDocument.findUnique({
    where: { id: docId },
    include: { patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } }, visit: { select: { number: true } }, admission: { select: { number: true } } },
  });
  if (!doc) throw notFoundError("Document");
  await assertChartAccess(actor, doc.patientId, { auditAccess: true, reason: "document" });
  return { doc, names: await authorNames([doc.authorId, doc.publishedById]) };
}

/** Patients see only their own PUBLISHED documents; anything else is "not found". */
export async function getDocumentForPatient(actor: PatientActor, docId: string) {
  const doc = await prisma.patientDocument.findFirst({
    where: { id: docId, patientId: actor.patientId, status: "PUBLISHED" },
    include: { patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } }, visit: { select: { number: true } }, admission: { select: { number: true } } },
  });
  if (!doc) throw notFoundError("Document");
  await audit({ actor: asAuditActor(actor), action: "document.view", entityType: "PatientDocument", entityId: docId, patientId: actor.patientId });
  return { doc, names: await authorNames([doc.authorId, doc.publishedById]) };
}

/** Reads a released file. Only documents whose scan is CLEAN may be passed here. */
export async function readDocumentFile(doc: { fileKey: string | null; scanStatus: ScanStatus | null }): Promise<Buffer> {
  if (!doc.fileKey || doc.scanStatus !== "CLEAN" || !/^[a-f0-9]{48}$/.test(doc.fileKey)) throw notFoundError("File");
  return readFile(path.join(path.resolve(storageDir()), doc.fileKey));
}

// ── Malware scanning ────────────────────────────────────────────────────────

/** Backoff between automatic attempts: 1, 2, 4, 8 … minutes. */
const RETRY_BASE_MS = 60_000;
/** A claimed scan is retried by someone else if it has not finished within this time. */
const CLAIM_LEASE_MS = 5 * 60_000;

export function scanMaxAttempts(): number {
  return parseIntSetting("SCAN_MAX_ATTEMPTS", process.env.SCAN_MAX_ATTEMPTS, SCAN_MAX_ATTEMPTS_DEFAULT, 1, 20);
}

async function moveFile(from: string, to: string) {
  await mkdir(path.dirname(to), { recursive: true });
  try {
    await rename(from, to);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "EXDEV") throw e;
    await copyFile(from, to, fsConstants.COPYFILE_EXCL);
    await unlink(from);
  }
}

async function readIfExists(p: string): Promise<Buffer | null> {
  try {
    return await readFile(p);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/**
 * Scans one quarantined file if it is due. Outcomes:
 * - clean    → file moved to private storage, scanStatus CLEAN (downloadable, publishable);
 * - infected → file stays in quarantine, scanStatus INFECTED (never served);
 * - scanner error → attempt counted; PENDING with backoff, or FAILED after the
 *   maximum attempts (staff can retry once the scanner is back).
 * Returns the resulting scan status.
 */
export async function processScan(docId: string): Promise<ScanStatus | null> {
  const now = new Date();
  const claimed = await prisma.patientDocument.updateMany({
    where: { id: docId, scanStatus: "PENDING", OR: [{ nextScanAt: null }, { nextScanAt: { lte: now } }] },
    data: { nextScanAt: new Date(now.getTime() + CLAIM_LEASE_MS) },
  });
  const doc = await prisma.patientDocument.findUnique({ where: { id: docId } });
  if (!doc || claimed.count === 0 || !doc.fileKey) return doc?.scanStatus ?? null;
  const key = doc.fileKey;
  const qPath = path.join(path.resolve(quarantineDir()), key);
  const sPath = path.join(path.resolve(storageDir()), key);
  const sys = { actor: null, entityType: "PatientDocument", entityId: doc.id, patientId: doc.patientId } as const;

  // Files uploaded before scanning existed are still in private storage.
  let inQuarantine = true;
  let buf = await readIfExists(qPath);
  if (!buf) {
    buf = await readIfExists(sPath);
    inQuarantine = false;
  }
  if (!buf) {
    await prisma.patientDocument.update({ where: { id: doc.id }, data: { scanStatus: "FAILED", scanError: "file missing", nextScanAt: null, scanAttempts: { increment: 1 } } });
    await auditSafe({ ...sys, action: "document.scan", outcome: "FAILURE", details: { reason: "file missing", final: true } });
    return "FAILED";
  }

  let verdict;
  try {
    verdict = await scanBuffer(buf);
  } catch (err) {
    const reason = err instanceof ScannerError ? err.reason : "scanner error";
    const attempts = doc.scanAttempts + 1;
    const final = attempts >= scanMaxAttempts();
    await prisma.patientDocument.update({
      where: { id: doc.id },
      data: {
        scanAttempts: attempts,
        scanError: reason.slice(0, 120),
        scanStatus: final ? "FAILED" : "PENDING",
        nextScanAt: final ? null : new Date(Date.now() + RETRY_BASE_MS * 2 ** (attempts - 1)),
      },
    });
    console.warn(JSON.stringify({ event: "document.scan_error", documentId: doc.id, attempts, reason, final }));
    await auditSafe({ ...sys, action: "document.scan", outcome: "FAILURE", details: { reason: reason.slice(0, 60), attempts, final } });
    return final ? "FAILED" : "PENDING";
  }

  if (verdict.verdict === "clean") {
    if (inQuarantine) await moveFile(qPath, sPath);
    await prisma.patientDocument.update({
      where: { id: doc.id },
      data: { scanStatus: "CLEAN", scannedAt: new Date(), scanError: null, scanSignature: null, nextScanAt: null, scanAttempts: { increment: 1 } },
    });
    await auditSafe({ ...sys, action: "document.scan", details: { verdict: "clean" } });
    return "CLEAN";
  }
  if (!inQuarantine) await moveFile(sPath, qPath);
  await prisma.patientDocument.update({
    where: { id: doc.id },
    data: { scanStatus: "INFECTED", scannedAt: new Date(), scanSignature: verdict.signature, scanError: null, nextScanAt: null, scanAttempts: { increment: 1 } },
  });
  console.warn(JSON.stringify({ event: "document.infected", documentId: doc.id, signature: verdict.signature }));
  await auditSafe({ ...sys, action: "document.scan", outcome: "DENIED", details: { verdict: "infected", signature: verdict.signature } });
  return "INFECTED";
}

/** Staff "Retry scan": re-queues a failed or waiting file and scans it now. */
export async function retryScan(actor: StaffActor, docId: string): Promise<ScanStatus | null> {
  await authorize(actor, "document.publish", { entityType: "PatientDocument", entityId: docId });
  const doc = await prisma.patientDocument.findUnique({ where: { id: docId } });
  if (!doc) throw notFoundError("Document");
  await assertChartAccess(actor, doc.patientId);
  const n = await prisma.patientDocument.updateMany({
    where: { id: docId, OR: [{ scanStatus: "FAILED" }, { scanStatus: "PENDING", scanAttempts: { gt: 0 } }] },
    data: { scanStatus: "PENDING", scanAttempts: 0, scanError: null, nextScanAt: new Date() },
  });
  if (n.count === 0) throw stateError("This file is not waiting for a scan retry.");
  await audit({ actor: asAuditActor(actor), action: "document.scan_retry", entityType: "PatientDocument", entityId: docId, patientId: doc.patientId });
  return processScan(docId);
}

/** Background job: scans every queued file that is due. Used by `npm run scan:pending`. */
export async function scanPending(limit = 50): Promise<Record<string, number>> {
  const due = await prisma.patientDocument.findMany({
    where: { scanStatus: "PENDING", OR: [{ nextScanAt: null }, { nextScanAt: { lte: new Date() } }] },
    orderBy: { nextScanAt: "asc" },
    take: limit,
    select: { id: true },
  });
  const counts: Record<string, number> = { CLEAN: 0, INFECTED: 0, PENDING: 0, FAILED: 0 };
  for (const d of due) {
    const r = await processScan(d.id);
    if (r) counts[r] = (counts[r] ?? 0) + 1;
  }
  return counts;
}
