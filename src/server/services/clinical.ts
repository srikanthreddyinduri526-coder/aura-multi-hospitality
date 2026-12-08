import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import type { Prisma } from "@/generated/prisma/client";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { DomainError, notFoundError, stateError, validationError } from "../errors";
import { assertChartAccess } from "../scope";

export type NoteContent = Record<string, string>;

/** Section layout per note type. Keys are stored in ClinicalNote.content. */
export const NOTE_SECTIONS: Record<string, { key: string; label: string; rows?: number }[]> = {
  CONSULTATION: [
    { key: "complaint", label: "Presenting complaint", rows: 2 },
    { key: "history", label: "History", rows: 3 },
    { key: "examination", label: "Examination", rows: 3 },
    { key: "assessment", label: "Assessment / diagnosis", rows: 2 },
    { key: "plan", label: "Plan", rows: 3 },
    { key: "patientAdvice", label: "Advice for the patient (plain language)", rows: 3 },
  ],
  PROGRESS: [
    { key: "subjective", label: "Subjective", rows: 2 },
    { key: "objective", label: "Objective", rows: 2 },
    { key: "assessment", label: "Assessment", rows: 2 },
    { key: "plan", label: "Plan", rows: 2 },
  ],
  NURSING: [
    { key: "observation", label: "Observations", rows: 3 },
    { key: "care", label: "Care given", rows: 3 },
    { key: "handover", label: "Handover", rows: 2 },
  ],
  DISCHARGE_SUMMARY: [
    { key: "diagnosis", label: "Final diagnosis", rows: 2 },
    { key: "course", label: "Hospital course", rows: 4 },
    { key: "procedures", label: "Procedures", rows: 2 },
    { key: "medications", label: "Discharge medications", rows: 3 },
    { key: "instructions", label: "Instructions for the patient (plain language)", rows: 4 },
    { key: "followUp", label: "Follow-up", rows: 2 },
  ],
};

const noteTypeSchema = z.enum(["CONSULTATION", "PROGRESS", "NURSING", "DISCHARGE_SUMMARY"]);

function notePermission(type: string) {
  return type === "NURSING" ? (["ward.care"] as const) : (["note.write"] as const);
}

function cleanContent(type: string, raw: Record<string, unknown>): NoteContent {
  const out: NoteContent = {};
  for (const s of NOTE_SECTIONS[type] ?? []) {
    const v = raw[s.key];
    if (typeof v === "string") out[s.key] = v.slice(0, 8000);
  }
  return out;
}

/** Validates that the visit/admission belongs to the patient and is open for documentation. */
export async function resolveContext(
  patientId: string,
  ctx: { visitId?: string | null; admissionId?: string | null },
  opts: { requireOpen?: boolean } = {},
) {
  if (!ctx.visitId && !ctx.admissionId) throw validationError("Choose the visit or admission this belongs to.");
  if (ctx.visitId) {
    const v = await prisma.visit.findFirst({ where: { id: ctx.visitId, patientId } });
    if (!v) throw validationError("That visit does not belong to this patient.");
    if (opts.requireOpen && (v.status === "CANCELLED")) throw stateError("This visit was cancelled.");
    return { visitId: v.id, admissionId: null as string | null };
  }
  const a = await prisma.admission.findFirst({ where: { id: ctx.admissionId!, patientId } });
  if (!a) throw validationError("That admission does not belong to this patient.");
  if (opts.requireOpen && a.status !== "ACTIVE") throw stateError("This admission is closed.");
  return { visitId: null as string | null, admissionId: a.id };
}

export async function getChart(actor: StaffActor, patientId: string) {
  await assertChartAccess(actor, patientId, { auditAccess: true, reason: "chart" });
  const patient = await prisma.patient.findUniqueOrThrow({
    where: { id: patientId },
    include: {
      allergies: { where: { active: true }, orderBy: { recordedAt: "desc" } },
      vitals: { orderBy: { recordedAt: "desc" }, take: 10 },
      visits: {
        orderBy: { arrivedAt: "desc" },
        take: 30,
        include: { clinician: { select: { displayName: true } }, department: { select: { name: true } } },
      },
      admissions: {
        orderBy: { admittedAt: "desc" },
        include: {
          attending: { select: { displayName: true } },
          department: { select: { name: true } },
          bedAssignments: { orderBy: { startedAt: "desc" }, take: 1, include: { bed: { include: { room: { include: { ward: true } } } } } },
        },
      },
      notes: {
        orderBy: { createdAt: "desc" },
        take: 50,
        include: { _count: { select: { versions: true } } },
      },
      labOrders: {
        orderBy: { orderedAt: "desc" },
        take: 50,
        include: { test: true, results: { orderBy: { version: "desc" }, take: 1 } },
      },
      radiologyOrders: {
        orderBy: { orderedAt: "desc" },
        take: 50,
        include: { modality: true },
      },
      surgicalCases: {
        orderBy: { scheduledStart: "desc" },
        take: 20,
        include: { theatre: true, leadSurgeon: { select: { displayName: true } }, anesthetist: { select: { displayName: true } } },
      },
      prescriptions: {
        orderBy: { createdAt: "desc" },
        take: 30,
        include: { items: { include: { medicine: true } } },
      },
      documents: { orderBy: { createdAt: "desc" }, take: 50 },
    },
  });
  const authorIds = new Set<string>();
  patient.notes.forEach((n) => authorIds.add(n.authorId));
  patient.labOrders.forEach((o) => authorIds.add(o.orderedById));
  patient.radiologyOrders.forEach((o) => authorIds.add(o.orderedById));
  patient.prescriptions.forEach((p) => authorIds.add(p.prescriberId));
  patient.vitals.forEach((v) => authorIds.add(v.recordedById));
  patient.documents.forEach((d) => authorIds.add(d.authorId));
  const staff = await prisma.staffProfile.findMany({
    where: { OR: [{ id: { in: [...authorIds] } }, { userId: { in: [...authorIds] } }] },
    select: { id: true, userId: true, displayName: true },
  });
  const names: Record<string, string> = {};
  for (const s of staff) {
    names[s.id] = s.displayName;
    names[s.userId] = s.displayName;
  }
  // Results are visible to clinicians only once released by the laboratory.
  const labOrders = patient.labOrders.map((o) => ({ ...o, results: o.status === "RELEASED" ? o.results : [] }));
  return { patient: { ...patient, labOrders }, names };
}

export const noteDraftInput = z.object({
  noteId: z.string().optional(),
  patientId: z.string().min(1),
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  type: noteTypeSchema,
});

export async function saveNoteDraft(actor: StaffActor, raw: Record<string, unknown>) {
  const input = noteDraftInput.parse(raw);
  await authorize(actor, notePermission(input.type), { entityType: "Patient", entityId: input.patientId, patientId: input.patientId });
  await assertChartAccess(actor, input.patientId);
  const content = cleanContent(input.type, raw);
  if (input.noteId) {
    const note = await prisma.clinicalNote.findFirst({ where: { id: input.noteId, patientId: input.patientId } });
    if (!note) throw notFoundError("Note");
    if (note.status !== "DRAFT") throw stateError("This note is finalized. Add an amendment instead.");
    if (note.authorId !== actor.staffId) throw new DomainError("FORBIDDEN", "Only the author can edit a draft.");
    await prisma.clinicalNote.update({ where: { id: note.id }, data: { content } });
    await audit({ actor: asAuditActor(actor), action: "note.save_draft", entityType: "ClinicalNote", entityId: note.id, patientId: note.patientId });
    return note.id;
  }
  const ctx = await resolveContext(input.patientId, input, { requireOpen: true });
  if (input.type === "DISCHARGE_SUMMARY" && !ctx.admissionId) throw validationError("Discharge summaries belong to an admission.");
  const note = await prisma.clinicalNote.create({
    data: { patientId: input.patientId, ...ctx, type: input.type, content, authorId: actor.staffId },
  });
  await audit({ actor: asAuditActor(actor), action: "note.create", entityType: "ClinicalNote", entityId: note.id, patientId: note.patientId, details: { type: input.type } });
  return note.id;
}

export async function finalizeNote(actor: StaffActor, noteId: string) {
  const note = await prisma.clinicalNote.findUnique({ where: { id: noteId } });
  if (!note) throw notFoundError("Note");
  await authorize(actor, notePermission(note.type), { entityType: "ClinicalNote", entityId: noteId, patientId: note.patientId });
  await assertChartAccess(actor, note.patientId);
  if (note.authorId !== actor.staffId) throw new DomainError("FORBIDDEN", "Only the author can finalize a draft.");
  const content = note.content as NoteContent;
  if (!Object.values(content).some((v) => v && v.trim())) throw validationError("The note is empty.");
  await prisma.$transaction(async (tx) => {
    const n = await tx.clinicalNote.updateMany({
      where: { id: noteId, status: "DRAFT" },
      data: { status: "FINAL", finalizedAt: new Date(), currentVersion: 1 },
    });
    if (n.count === 0) throw stateError("This note was already finalized.");
    await tx.clinicalNoteVersion.create({
      data: { noteId, version: 1, kind: "FINALIZED", content: content as Prisma.InputJsonValue, authorId: actor.staffId },
    });
    await audit({ actor: asAuditActor(actor), action: "note.finalize", entityType: "ClinicalNote", entityId: noteId, patientId: note.patientId }, tx);
  });
}

export async function amendNote(actor: StaffActor, noteId: string, raw: Record<string, unknown>) {
  const note = await prisma.clinicalNote.findUnique({ where: { id: noteId } });
  if (!note) throw notFoundError("Note");
  await authorize(actor, notePermission(note.type), { entityType: "ClinicalNote", entityId: noteId, patientId: note.patientId });
  await assertChartAccess(actor, note.patientId);
  if (note.status !== "FINAL") throw stateError("Only finalized notes can be amended. Edit the draft instead.");
  const reason = z.string().trim().min(5, "Explain why the note is being amended").max(500).parse(raw.reason ?? "");
  const content = cleanContent(note.type, raw);
  await prisma.$transaction(async (tx) => {
    const version = note.currentVersion + 1;
    const n = await tx.clinicalNote.updateMany({
      where: { id: noteId, currentVersion: note.currentVersion },
      data: { content, currentVersion: version },
    });
    if (n.count === 0) throw stateError("Someone else amended this note. Reload to see the latest version.");
    await tx.clinicalNoteVersion.create({
      data: { noteId, version, kind: "AMENDMENT", content: content as Prisma.InputJsonValue, reason, authorId: actor.staffId },
    });
    await audit({ actor: asAuditActor(actor), action: "note.amend", entityType: "ClinicalNote", entityId: noteId, patientId: note.patientId, details: { version } }, tx);
  });
}

export async function getNote(actor: StaffActor, noteId: string) {
  const note = await prisma.clinicalNote.findUnique({
    where: { id: noteId },
    include: { versions: { orderBy: { version: "asc" } }, visit: true, admission: true },
  });
  if (!note) throw notFoundError("Note");
  await assertChartAccess(actor, note.patientId, { auditAccess: true, reason: "note" });
  const ids = [note.authorId, ...note.versions.map((v) => v.authorId)];
  const staff = await prisma.staffProfile.findMany({ where: { id: { in: ids } }, select: { id: true, displayName: true } });
  return { note, names: Object.fromEntries(staff.map((s) => [s.id, s.displayName])) as Record<string, string> };
}

const optInt = (min: number, max: number, label: string) =>
  z
    .union([z.literal(""), z.coerce.number().int(`${label} must be a whole number`).min(min, `${label} looks out of range`).max(max, `${label} looks out of range`)])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v));
const optDec = (min: number, max: number, label: string) =>
  z
    .union([z.literal(""), z.coerce.number().min(min, `${label} looks out of range`).max(max, `${label} looks out of range`)])
    .optional()
    .transform((v) => (v === "" || v === undefined ? null : v));

export const vitalsInput = z.object({
  patientId: z.string().min(1),
  visitId: z.string().optional(),
  admissionId: z.string().optional(),
  temperatureC: optDec(30, 45, "Temperature"),
  pulse: optInt(20, 250, "Pulse"),
  respiratoryRate: optInt(4, 80, "Respiratory rate"),
  systolic: optInt(50, 260, "Systolic BP"),
  diastolic: optInt(20, 180, "Diastolic BP"),
  spo2: optInt(40, 100, "SpO₂"),
  weightKg: optDec(0.3, 400, "Weight"),
  painScore: optInt(0, 10, "Pain score"),
});

export async function recordVitals(actor: StaffActor, raw: unknown) {
  const input = vitalsInput.parse(raw);
  await authorize(actor, "ward.care", { entityType: "Patient", entityId: input.patientId, patientId: input.patientId });
  await assertChartAccess(actor, input.patientId);
  const ctx = await resolveContext(input.patientId, input, { requireOpen: true });
  const { patientId, visitId: _v, admissionId: _a, ...values } = input;
  void _v;
  void _a;
  if (Object.values(values).every((v) => v === null)) throw validationError("Enter at least one measurement.");
  const v = await prisma.vital.create({ data: { patientId, ...ctx, ...values, recordedById: actor.staffId } });
  await audit({ actor: asAuditActor(actor), action: "vitals.record", entityType: "Vital", entityId: v.id, patientId });
}

export const allergyInput = z.object({
  patientId: z.string().min(1),
  substance: z.string().trim().min(2, "Enter the substance").max(120),
  reaction: z.string().trim().max(200).optional(),
  severity: z.enum(["MILD", "MODERATE", "SEVERE", "UNKNOWN"]).default("UNKNOWN"),
});

export async function addAllergy(actor: StaffActor, raw: unknown) {
  const input = allergyInput.parse(raw);
  await authorize(actor, ["note.write", "ward.care"], { entityType: "Patient", entityId: input.patientId, patientId: input.patientId });
  await assertChartAccess(actor, input.patientId);
  const a = await prisma.allergy.create({
    data: { ...input, reaction: input.reaction || null, recordedById: actor.staffId },
  });
  await audit({ actor: asAuditActor(actor), action: "allergy.add", entityType: "Allergy", entityId: a.id, patientId: input.patientId });
}

export async function deactivateAllergy(actor: StaffActor, allergyId: string) {
  const a = await prisma.allergy.findUnique({ where: { id: allergyId } });
  if (!a) throw notFoundError("Allergy");
  await authorize(actor, "note.write", { entityType: "Allergy", entityId: allergyId, patientId: a.patientId });
  await assertChartAccess(actor, a.patientId);
  await prisma.allergy.update({ where: { id: allergyId }, data: { active: false } });
  await audit({ actor: asAuditActor(actor), action: "allergy.deactivate", entityType: "Allergy", entityId: allergyId, patientId: a.patientId });
}

/** Clinician's worklist: today's outpatient queue and inpatients in scope. */
export async function clinicianWorklist(actor: StaffActor) {
  await authorize(actor, "chart.view");
  const visitScope: Prisma.VisitWhereInput =
    actor.careScope === "HOSPITAL"
      ? {}
      : actor.careScope === "DEPARTMENT" && actor.departmentId
        ? { OR: [{ clinicianId: actor.staffId }, { departmentId: actor.departmentId, clinicianId: null }] }
        : { clinicianId: actor.staffId };
  const admissionScope: Prisma.AdmissionWhereInput = {
    OR: [
      { attendingId: actor.staffId },
      { careTeam: { some: { staffId: actor.staffId } } },
      ...(actor.wardIds.length
        ? [{ bedAssignments: { some: { endedAt: null, bed: { room: { wardId: { in: actor.wardIds } } } } } }]
        : []),
      ...(actor.careScope === "DEPARTMENT" && actor.departmentId ? [{ departmentId: actor.departmentId }] : []),
      ...(actor.careScope === "HOSPITAL" ? [{}] : []),
    ],
  };
  const [visits, admissions, pendingResults, drafts] = await Promise.all([
    prisma.visit.findMany({
      where: { status: { in: ["WAITING", "IN_CONSULTATION"] }, ...visitScope },
      orderBy: [{ status: "desc" }, { priority: "desc" }, { arrivedAt: "asc" }],
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        department: { select: { name: true } },
        clinician: { select: { displayName: true } },
      },
    }),
    prisma.admission.findMany({
      where: { status: "ACTIVE", ...admissionScope },
      orderBy: { admittedAt: "asc" },
      include: {
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true, dateOfBirth: true, sex: true } },
        attending: { select: { displayName: true } },
        bedAssignments: { where: { endedAt: null }, include: { bed: { include: { room: { include: { ward: true } } } } } },
        notes: { where: { type: "DISCHARGE_SUMMARY" }, select: { status: true } },
      },
    }),
    prisma.labOrder.findMany({
      where: { orderedById: actor.staffId, status: "RELEASED", releasedAt: { gte: new Date(Date.now() - 3 * 86400_000) } },
      orderBy: { releasedAt: "desc" },
      take: 10,
      include: {
        test: { select: { name: true } },
        patient: { select: { id: true, mrn: true, firstName: true, lastName: true } },
        results: { orderBy: { version: "desc" }, take: 1 },
      },
    }),
    prisma.clinicalNote.findMany({
      where: { authorId: actor.staffId, status: "DRAFT" },
      orderBy: { updatedAt: "desc" },
      take: 10,
      include: { patient: { select: { id: true, mrn: true, firstName: true, lastName: true } } },
    }),
  ]);
  return { visits, admissions, pendingResults, drafts };
}
