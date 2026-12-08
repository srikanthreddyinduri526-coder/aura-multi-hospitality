import { notFound } from "next/navigation";
import { requireStaff } from "@/server/actor";
import { getNote, NOTE_SECTIONS } from "@/server/services/clinical";
import { getPatientBanner } from "@/server/services/patients";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime, humanize } from "@/lib/format";
import { Card, Notice, PageHeader, StatusBadge, Pill } from "@/components/ui";
import { PatientBanner } from "@/components/patient-banner";
import { ActionButton, PrintButton } from "@/components/forms";
import { NoteForm } from "@/components/staff-forms";
import { amendNoteAction, draftFromNoteAction, finalizeNoteAction, saveNoteAction } from "../../../../../actions/clinical";

export const metadata = { title: "Clinical note" };

const NOTE_LABEL: Record<string, string> = {
  CONSULTATION: "Consultation note",
  PROGRESS: "Progress note",
  NURSING: "Nursing note",
  DISCHARGE_SUMMARY: "Discharge summary",
};

export default async function NotePage({ params }: { params: Promise<{ patientId: string; noteId: string }> }) {
  const actor = await requireStaff("chart.view");
  const { patientId, noteId } = await params;
  const { note, names } = await load(() => getNote(actor, noteId));
  if (note.patientId !== patientId) notFound();
  const [banner, loc] = await Promise.all([load(() => getPatientBanner(actor, patientId)), getLocale()]);
  const sections = NOTE_SECTIONS[note.type] ?? [];
  const content = (note.content ?? {}) as Record<string, string>;
  const writePerm = note.type === "NURSING" ? "ward.care" : "note.write";
  const canWrite = actor.perms.has(writePerm);
  const isAuthor = note.authorId === actor.staffId;
  const ctxKey = note.visitId ? `visit:${note.visitId}` : note.admissionId ? `adm:${note.admissionId}` : "";
  const encounter = note.visit?.number ?? note.admission?.number ?? "";
  return (
    <>
      <PageHeader
        back={{ href: `/staff/chart/${patientId}?tab=notes${ctxKey ? `&ctx=${ctxKey}` : ""}`, label: "Chart" }}
        eyebrow={encounter}
        title={NOTE_LABEL[note.type]}
        actions={
          <>
            <StatusBadge status={note.status} kind="note" />
            {note.status === "FINAL" && actor.perms.has("document.publish") && (note.type === "CONSULTATION" || note.type === "DISCHARGE_SUMMARY") && (
              <ActionButton action={draftFromNoteAction.bind(null, note.id)} size="md">Prepare patient copy</ActionButton>
            )}
            <PrintButton />
          </>
        }
      />
      <PatientBanner p={banner} loc={loc} chartLink />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {note.status === "DRAFT" && isAuthor && canWrite ? (
            <Card title="Edit draft" description="Drafts are visible to the care team but are not part of the signed record until finalized.">
              <NoteForm
                action={saveNoteAction}
                sections={sections}
                defaults={content}
                hidden={{ noteId: note.id, patientId, type: note.type, ...(note.visitId ? { visitId: note.visitId } : {}), ...(note.admissionId ? { admissionId: note.admissionId } : {}) }}
              />
            </Card>
          ) : (
            <Card title={note.status === "DRAFT" ? "Draft (read only)" : `Current version (v${note.currentVersion})`}>
              {note.status === "DRAFT" && <div className="mb-3"><Notice tone="attention">Only {names[note.authorId] ?? "the author"} can edit or finalize this draft.</Notice></div>}
              <NoteBody sections={sections} content={content} />
              <p className="mt-4 text-xs text-muted">
                Written by {names[note.authorId] ?? "—"} · {formatDateTime(note.createdAt, loc)}
                {note.finalizedAt && <> · finalized {formatDateTime(note.finalizedAt, loc)}</>}
              </p>
            </Card>
          )}
          {note.status === "DRAFT" && isAuthor && canWrite && (
            <ActionButton action={finalizeNoteAction.bind(null, note.id)} variant="primary" size="md" confirmMessage="Finalize this note? It will become part of the signed record; later changes are recorded as amendments.">
              Finalize saved draft
            </ActionButton>
          )}
          {note.status === "FINAL" && canWrite && (
            <Card title="Amend" description="The current text is kept as a version. Give a reason; the amendment is attributed to you.">
              <details>
                <summary className="cursor-pointer text-sm font-medium text-spruce-700">Write an amendment</summary>
                <div className="mt-3">
                  <NoteForm action={amendNoteAction.bind(null, note.id)} sections={sections} defaults={content} hidden={{}} amend />
                </div>
              </details>
            </Card>
          )}
        </div>
        <Card title="Version history" bodyClassName="p-0">
          {note.versions.length === 0 ? (
            <p className="p-4 text-sm text-ink-soft">No signed versions yet.</p>
          ) : (
            <ol className="divide-y divide-line">
              {[...note.versions].reverse().map((v) => (
                <li key={v.id} className="px-4 py-3 text-sm">
                  <details>
                    <summary className="cursor-pointer">
                      <span className="font-medium">v{v.version}</span> <Pill tone={v.kind === "AMENDMENT" ? "info" : "success"}>{humanize(v.kind)}</Pill>
                      <span className="block text-xs text-muted">{names[v.authorId] ?? "—"} · {formatDateTime(v.createdAt, loc)}</span>
                      {v.reason && <span className="block text-xs text-ink-soft">Reason: {v.reason}</span>}
                    </summary>
                    <div className="mt-2 rounded border border-line bg-paper p-2">
                      <NoteBody sections={sections} content={(v.content ?? {}) as Record<string, string>} compact />
                    </div>
                  </details>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>
    </>
  );
}

function NoteBody({ sections, content, compact }: { sections: { key: string; label: string }[]; content: Record<string, string>; compact?: boolean }) {
  const filled = sections.filter((s) => content[s.key]?.trim());
  if (!filled.length) return <p className="text-sm text-muted">Empty.</p>;
  return (
    <dl className={compact ? "space-y-2 text-xs" : "space-y-3 text-sm"}>
      {filled.map((s) => (
        <div key={s.key}>
          <dt className="font-semibold text-ink-soft">{s.label}</dt>
          <dd className="whitespace-pre-wrap">{content[s.key]}</dd>
        </div>
      ))}
    </dl>
  );
}
