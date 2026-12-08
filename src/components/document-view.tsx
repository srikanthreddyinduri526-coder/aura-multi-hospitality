import { Paperclip } from "lucide-react";
import { formatCalendarDate, formatDateTime, humanize, sexShort, type HospitalLocale } from "@/lib/format";

type Doc = {
  id: string;
  type: string;
  title: string;
  body: unknown;
  fileName: string | null;
  mimeType: string | null;
  sizeBytes: number | null;
  createdAt: Date;
  publishedAt: Date | null;
  authorId: string;
  publishedById: string | null;
  patient: { mrn: string; firstName: string; lastName: string; dateOfBirth: Date; sex: string };
  visit: { number: string } | null;
  admission: { number: string } | null;
};

type Hospital = { name: string; addressLine: string | null; phone: string | null };

/** Printable patient-facing document. Shared by the staff review screen and the patient portal. */
export function DocumentView({ doc, names, hospital, loc, fileHref }: { doc: Doc; names: Record<string, string>; hospital: Hospital; loc: HospitalLocale; fileHref?: string }) {
  const body = (doc.body ?? null) as { sections?: { heading: string; text: string }[] } | null;
  const sections = body?.sections ?? [];
  return (
    <article className="print-sheet mx-auto max-w-3xl rounded-md border border-line bg-white p-6 sm:p-8 print:border-0 print:p-0">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b-2 border-spruce-700 pb-3">
        <div>
          <p className="text-lg font-semibold text-spruce-800">{hospital.name}</p>
          <p className="text-xs text-ink-soft">{[hospital.addressLine, hospital.phone].filter(Boolean).join(" · ")}</p>
        </div>
        <div className="text-right text-xs text-ink-soft">
          <p className="font-semibold uppercase tracking-wide text-ink">{humanize(doc.type)}</p>
          {(doc.visit || doc.admission) && <p>Ref. {doc.visit?.number ?? doc.admission?.number}</p>}
          <p>{doc.publishedAt ? `Issued ${formatDateTime(doc.publishedAt, loc)}` : "Draft — not issued"}</p>
        </div>
      </header>
      <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-muted">Patient</dt><dd className="font-medium">{doc.patient.firstName} {doc.patient.lastName}</dd></div>
        <div><dt className="text-xs text-muted">MRN</dt><dd className="id-mono font-medium">{doc.patient.mrn}</dd></div>
        <div><dt className="text-xs text-muted">Date of birth</dt><dd>{formatCalendarDate(doc.patient.dateOfBirth)}</dd></div>
        <div><dt className="text-xs text-muted">Sex</dt><dd>{sexShort(doc.patient.sex)}</dd></div>
      </dl>
      <h1 className="mb-4 text-xl font-semibold">{doc.title}</h1>
      {sections.length > 0 ? (
        <div className="space-y-4 text-[0.95rem] leading-relaxed">
          {sections.map((s, i) => (
            <section key={i}>
              <h2 className="text-sm font-semibold text-spruce-800">{s.heading}</h2>
              <p className="whitespace-pre-wrap">{s.text}</p>
            </section>
          ))}
        </div>
      ) : !doc.fileName ? (
        <p className="text-sm text-muted">This document has no text.</p>
      ) : null}
      {doc.fileName && (
        <p className="mt-5 flex items-center gap-2 rounded border border-line bg-paper px-3 py-2 text-sm">
          <Paperclip className="size-4 text-muted" aria-hidden />
          {fileHref ? <a href={fileHref} className="font-medium text-spruce-700 hover:underline">{doc.fileName}</a> : doc.fileName}
          {doc.sizeBytes != null && <span className="text-xs text-muted">({Math.ceil(doc.sizeBytes / 1024)} KB)</span>}
          {!fileHref && <span className="text-xs text-muted">— not available for download (security check incomplete)</span>}
        </p>
      )}
      <footer className="mt-8 border-t border-line pt-3 text-xs text-ink-soft">
        Prepared by {names[doc.authorId] ?? "the care team"}
        {doc.publishedById && <> · released by {names[doc.publishedById] ?? "—"}</>}
        <span className="mt-1 block">If anything here is unclear, contact the hospital. In an emergency, go to the nearest emergency department.</span>
      </footer>
    </article>
  );
}
