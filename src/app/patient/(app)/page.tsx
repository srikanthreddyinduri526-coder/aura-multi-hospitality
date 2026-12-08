import Link from "next/link";
import { BedDouble, CalendarDays, FileText, Wallet } from "lucide-react";
import { requirePatient } from "@/server/actor";
import { portalHome } from "@/server/services/portal";
import { getLocale } from "@/server/settings";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/format";
import { Card, LinkButton, StatusBadge } from "@/components/ui";

export const metadata = { title: "My health portal" };

export default async function PatientHome() {
  const actor = await requirePatient();
  const [h, loc] = await Promise.all([portalHome(actor), getLocale()]);
  const bed = h.stay?.bedAssignments.find((b) => !b.endedAt)?.bed;
  return (
    <>
      <h1 className="text-2xl font-semibold">Hello, {h.patient.firstName}</h1>
      <p className="mb-6 text-sm text-ink-soft">
        Hospital number <span className="id-mono font-semibold text-ink">{h.patient.mrn}</span>
        {h.patient.abhaNumber && <> · ABHA <span className="id-mono font-medium text-ink">{h.patient.abhaNumber}</span></>}
      </p>

      {h.stay && (
        <section aria-labelledby="stay-h" className="mb-5 rounded-md border-2 border-plum-200 bg-white p-5">
          <div className="flex items-start gap-3">
            <BedDouble className="mt-0.5 size-6 shrink-0 text-plum-600" aria-hidden />
            <div className="flex-1">
              <h2 id="stay-h" className="text-lg font-semibold">My hospital stay</h2>
              <p className="text-sm text-ink-soft">Admitted {formatDateTime(h.stay.admittedAt, loc)} · {h.stay.department.name}</p>
              <dl className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                <div><dt className="text-xs text-muted">Ward and bed</dt><dd className="font-medium">{bed ? `${bed.room.ward.name}, room ${bed.room.name}, bed ${bed.label}` : "Being arranged"}</dd></div>
                <div><dt className="text-xs text-muted">Doctor in charge</dt><dd className="font-medium">{h.stay.attending.displayName}</dd></div>
                <div><dt className="text-xs text-muted">Shared with you</dt><dd className="font-medium">{h.stay.documents.length} document(s)</dd></div>
              </dl>
              <div className="mt-3"><LinkButton href="/patient/stay" variant="primary">View my stay</LinkButton></div>
            </div>
          </div>
        </section>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><CalendarDays className="size-4 text-spruce-700" aria-hidden />Next appointment</span>} actions={<Link href="/patient/appointments" className="text-sm text-spruce-700 hover:underline">All</Link>}>
          {h.nextAppt ? (
            <div>
              <p className="text-lg font-semibold">{formatDateTime(h.nextAppt.scheduledStart, loc)}</p>
              <p className="text-sm text-ink-soft">{h.nextAppt.department.name}{h.nextAppt.clinician && ` · ${h.nextAppt.clinician.displayName}`}</p>
              <p className="mt-1 text-xs text-muted">Please arrive 15 minutes early and bring this hospital number.</p>
            </div>
          ) : (
            <p className="text-sm text-ink-soft">No confirmed appointment.</p>
          )}
          {h.openRequests.length > 0 && (
            <ul className="mt-3 space-y-1 border-t border-line pt-3 text-sm">
              {h.openRequests.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2">
                  <span>{r.department.name}</span>
                  <StatusBadge status={r.status} kind="appt" label={r.status === "PROPOSED" ? "New time offered — please respond" : "Waiting for confirmation"} />
                </li>
              ))}
            </ul>
          )}
          <div className="mt-4"><LinkButton href="/patient/appointments#request" size="sm">Request an appointment</LinkButton></div>
        </Card>

        <Card title={<span className="flex items-center gap-2"><Wallet className="size-4 text-spruce-700" aria-hidden />Balance</span>} actions={<Link href="/patient/bills" className="text-sm text-spruce-700 hover:underline">Bills</Link>}>
          <p className="text-2xl font-semibold tabular-nums">{formatMoney(h.outstandingMinor, loc)}</p>
          <p className="text-sm text-ink-soft">{h.outstandingCount ? `${h.outstandingCount} invoice(s) with a balance. Pay at the hospital cashier.` : "Nothing to pay."}</p>
        </Card>

        <Card className="md:col-span-2" title={<span className="flex items-center gap-2"><FileText className="size-4 text-spruce-700" aria-hidden />Recent documents</span>} actions={<Link href="/patient/documents" className="text-sm text-spruce-700 hover:underline">All documents</Link>}>
          {h.docs.length === 0 ? <p className="text-sm text-ink-soft">Your care team hasn&apos;t shared any documents yet.</p> : (
            <ul className="divide-y divide-line">
              {h.docs.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                  <Link href={`/patient/documents/${d.id}`} className="font-medium text-spruce-800 hover:underline">{d.title}</Link>
                  <span className="text-xs text-muted">{humanize(d.type)} · {formatDate(d.publishedAt, loc)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </>
  );
}
