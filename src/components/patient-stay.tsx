import Link from "next/link";
import { FileText } from "lucide-react";
import { formatDate, formatDateTime, formatMoney, humanize, type HospitalLocale } from "@/lib/format";
import { Card, StatusBadge } from "./ui";

type Stay = {
  id: string;
  number: string;
  status: string;
  admittedAt: Date;
  dischargedAt: Date | null;
  reason: string;
  department: { name: string };
  attendingId: string;
  attending: { displayName: string; title: string | null };
  careTeam: { role: string; staffId: string; staff: { displayName: string; title: string | null } }[];
  bedAssignments: { id: string; startedAt: Date; endedAt: Date | null; bed: { label: string; room: { name: string; ward: { name: string } } } }[];
  documents: { id: string; type: string; title: string; publishedAt: Date | null }[];
  invoices: { id: string; number: string; status: string; totalMinor: number; paidMinor: number; issuedAt: Date }[];
};

/** Patient-facing view of an admission: plain language, no internal clinical notes. */
export function StayDetail({ stay, loc, current }: { stay: Stay; loc: HospitalLocale; current?: boolean }) {
  const bed = stay.bedAssignments.find((b) => !b.endedAt)?.bed;
  return (
    <>
      <p className="text-sm text-ink-soft">{current ? "Current stay" : "Hospital stay"} · <span className="id-mono">{stay.number}</span></p>
      <h1 className="mb-4 text-2xl font-semibold">{current ? "My hospital stay" : `${stay.department.name} stay`}</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Where you are">
          <dl className="space-y-2 text-sm">
            <div><dt className="text-xs text-muted">Status</dt><dd><StatusBadge status={stay.status} kind="adm" /></dd></div>
            {current && <div><dt className="text-xs text-muted">Ward, room and bed</dt><dd className="text-base font-semibold">{bed ? `${bed.room.ward.name} · room ${bed.room.name} · bed ${bed.label}` : "Being arranged"}</dd></div>}
            <div><dt className="text-xs text-muted">Department</dt><dd>{stay.department.name}</dd></div>
            <div><dt className="text-xs text-muted">Admitted</dt><dd>{formatDateTime(stay.admittedAt, loc)}</dd></div>
            {stay.dischargedAt && <div><dt className="text-xs text-muted">Discharged</dt><dd>{formatDateTime(stay.dischargedAt, loc)}</dd></div>}
            <div><dt className="text-xs text-muted">Reason for admission</dt><dd>{stay.reason}</dd></div>
          </dl>
        </Card>
        <Card title="Your care team">
          <ul className="space-y-2 text-sm">
            <li><span className="font-medium">{stay.attending.displayName}</span>{stay.attending.title && `, ${stay.attending.title}`} <span className="text-xs text-muted">— doctor in charge</span></li>
            {stay.careTeam.filter((c) => c.staffId !== stay.attendingId).map((c, i) => (
              <li key={i}><span className="font-medium">{c.staff.displayName}</span>{c.staff.title && `, ${c.staff.title}`} <span className="text-xs text-muted">— {c.role.toLowerCase()}</span></li>
            ))}
          </ul>
        </Card>
        <Card title="Bed history">
          <ol className="space-y-2 text-sm">
            {stay.bedAssignments.map((b) => (
              <li key={b.id} className="flex flex-wrap justify-between gap-2">
                <span>{b.bed.room.ward.name} · room {b.bed.room.name} · bed {b.bed.label}</span>
                <span className="text-xs text-muted">{formatDateTime(b.startedAt, loc)} – {b.endedAt ? formatDateTime(b.endedAt, loc) : "now"}</span>
              </li>
            ))}
          </ol>
        </Card>
        <Card title="Documents shared with you">
          {stay.documents.length === 0 ? <p className="text-sm text-ink-soft">None yet. Your care team shares instructions and summaries here when they are ready.</p> : (
            <ul className="space-y-2 text-sm">
              {stay.documents.map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2">
                  <Link href={`/patient/documents/${d.id}`} className="inline-flex items-center gap-1.5 font-medium text-spruce-800 hover:underline"><FileText className="size-4" aria-hidden />{d.title}</Link>
                  <span className="text-xs text-muted">{humanize(d.type)} · {formatDate(d.publishedAt, loc)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {stay.invoices.length > 0 && (
          <Card title="Bills for this stay" className="md:col-span-2">
            <ul className="divide-y divide-line text-sm">
              {stay.invoices.map((i) => (
                <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/patient/bills/invoices/${i.id}`} className="id-mono font-medium text-spruce-800 hover:underline">{i.number}</Link>
                  <span className="tabular-nums">{formatMoney(i.totalMinor, loc)} · balance {formatMoney(i.totalMinor - i.paidMinor, loc)}</span>
                  <StatusBadge status={i.status} kind="inv" />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
