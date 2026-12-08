import { requireStaff } from "@/server/actor";
import { getLabOrder } from "@/server/services/lab";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { ageFrom, formatDateTime, sexShort } from "@/lib/format";
import { Card, DL, IdText, Notice, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionButton } from "@/components/forms";
import { CollectForm, ResultForm } from "@/components/staff-forms";
import { collectSampleAction, enterResultAction, releaseResultAction, startLabAction } from "../../../actions/departments";

export const metadata = { title: "Lab order" };

export default async function LabOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("lab.work");
  const { id } = await params;
  const { order: o, names } = await load(() => getLabOrder(actor, id));
  const loc = await getLocale();
  const latest = o.results[o.results.length - 1];
  const canRelease = actor.perms.has("lab.release");
  const selfEntered = latest?.enteredById === actor.staffId;
  const range = o.test.refText ?? (o.test.refLow != null || o.test.refHigh != null ? `${o.test.refLow ?? ""}–${o.test.refHigh ?? ""} ${o.test.unit ?? ""}` : "—");
  return (
    <>
      <PageHeader
        back={{ href: "/staff/lab", label: "Lab worklist" }}
        eyebrow={o.number}
        title={o.test.name}
        actions={<><StatusBadge status={o.priority} kind="prio" /><StatusBadge status={o.status} kind="lab" /></>}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Order">
            <DL
              cols={3}
              items={[
                ["Patient", <span key="p">{o.patient.lastName.toUpperCase()}, {o.patient.firstName} · {ageFrom(o.patient.dateOfBirth)} {sexShort(o.patient.sex)}</span>],
                ["MRN", <IdText key="m">{o.patient.mrn}</IdText>],
                ["Encounter", o.visit?.number ?? o.admission?.number ?? "—"],
                ["Specimen", o.test.specimen],
                ["Reference range", range],
                ["Ordered", `${formatDateTime(o.orderedAt, loc)} · ${names[o.orderedById] ?? ""}`],
                ["Clinical information", o.clinicalInfo || "—"],
                ["Specimen label", o.specimenLabel ? <IdText key="s">{o.specimenLabel}</IdText> : "—"],
                ["Collected", o.collectedAt ? `${formatDateTime(o.collectedAt, loc)} · ${names[o.collectedById ?? ""] ?? ""}` : "—"],
              ]}
            />
          </Card>

          {o.status === "ORDERED" && (
            <Card title="Step 1 — Collect sample"><CollectForm action={collectSampleAction.bind(null, o.id)} /></Card>
          )}
          {o.status === "COLLECTED" && (
            <Card title="Step 2 — Start processing">
              <ActionButton action={startLabAction.bind(null, o.id)} variant="primary" size="md">Start processing</ActionButton>
            </Card>
          )}
          {o.status === "IN_PROGRESS" && (
            <Card title="Step 3 — Enter result" description="Saved results go to review; clinicians do not see them yet.">
              <ResultForm action={enterResultAction.bind(null, o.id)} unit={o.test.unit} />
            </Card>
          )}
          {o.status === "AWAITING_REVIEW" && latest && (
            <Card title="Step 4 — Review and release">
              <p className="mb-3 text-sm">
                Result <strong className="tabular-nums">{latest.value} {latest.unit}</strong> <StatusBadge status={latest.flag} kind="flag" /> entered by {names[latest.enteredById] ?? "—"} at {formatDateTime(latest.enteredAt, loc)}.
              </p>
              {!canRelease ? (
                <Notice>You do not have permission to release results.</Notice>
              ) : selfEntered ? (
                <Notice tone="attention" title="Second reviewer required">You entered this result. Another lab team member must review and release it.</Notice>
              ) : (
                <ActionButton action={releaseResultAction.bind(null, o.id)} variant="primary" size="md" confirmMessage="Release this result to the ordering clinician?">Release result</ActionButton>
              )}
              <details className="mt-4">
                <summary className="cursor-pointer text-sm font-medium text-spruce-700">Correct before release</summary>
                <div className="mt-2"><ResultForm action={enterResultAction.bind(null, o.id)} unit={o.test.unit} /></div>
              </details>
            </Card>
          )}
          {o.status === "RELEASED" && (
            <Card title="Correct a released result" description="Creates a new version; the result returns to review and the previous version stays on record.">
              <details>
                <summary className="cursor-pointer text-sm font-medium text-brick-700">Enter a correction…</summary>
                <div className="mt-2"><ResultForm action={enterResultAction.bind(null, o.id)} unit={o.test.unit} amendment /></div>
              </details>
            </Card>
          )}
          {o.status === "CANCELLED" && <Notice title="Cancelled">{o.cancelReason}</Notice>}
        </div>

        <Card title="Result history" bodyClassName="p-0">
          {o.results.length === 0 ? <p className="p-4 text-sm text-ink-soft">No results yet.</p> : (
            <Table caption="Result versions">
              <thead><tr><Th>v</Th><Th>Result</Th><Th>Entered</Th></tr></thead>
              <tbody>
                {[...o.results].reverse().map((r) => (
                  <tr key={r.id} className="align-top">
                    <Td className="tabular-nums">{r.version}</Td>
                    <Td>
                      <span className="font-medium tabular-nums">{r.value} {r.unit}</span> <StatusBadge status={r.flag} kind="flag" />
                      {r.comment && <div className="text-xs text-ink-soft">{r.comment}</div>}
                      {r.reason && <div className="text-xs text-brick-700">Correction: {r.reason}</div>}
                    </Td>
                    <Td className="text-xs">{names[r.enteredById] ?? "—"}<div className="text-muted">{formatDateTime(r.enteredAt, loc)}</div></Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
          {o.releasedAt && <p className="border-t border-line px-4 py-2 text-xs text-muted">Released {formatDateTime(o.releasedAt, loc)} by {names[o.releasedById ?? ""] ?? "—"}</p>}
        </Card>
      </div>
    </>
  );
}
