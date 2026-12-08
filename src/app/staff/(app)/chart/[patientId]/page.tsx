import Link from "next/link";
import { FilePlus2, FileText, Printer } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { getChart, NOTE_SECTIONS } from "@/server/services/clinical";
import { orderCatalog } from "@/server/services/orders";
import { getPatientBanner } from "@/server/services/patients";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDate, formatDateTime, humanize } from "@/lib/format";
import { Card, EmptyState, IdText, LinkButton, Notice, PageHeader, StatusBadge, Table, Td, Th, Tabs, qs, Pill } from "@/components/ui";
import { PatientBanner } from "@/components/patient-banner";
import { ActionButton } from "@/components/forms";
import { AllergyForm, DocumentForm, LabOrderForm, NoteForm, PrescriptionForm, RadiologyOrderForm, ReasonForm, VitalsForm } from "@/components/staff-forms";
import {
  addAllergyAction,
  cancelLabOrderAction,
  cancelPrescriptionAction,
  cancelRadiologyOrderAction,
  completeVisitAction,
  createDocumentAction,
  deactivateAllergyAction,
  draftFromLabAction,
  draftFromNoteAction,
  draftFromRxAction,
  labOrderAction,
  prescriptionAction,
  radiologyOrderAction,
  recordVitalsAction,
  saveNoteAction,
  startConsultationAction,
} from "../../../actions/clinical";

export const metadata = { title: "Patient chart" };

const NOTE_LABEL: Record<string, string> = {
  CONSULTATION: "Consultation note",
  PROGRESS: "Progress note",
  NURSING: "Nursing note",
  DISCHARGE_SUMMARY: "Discharge summary",
};

export default async function Chart({ params, searchParams }: { params: Promise<{ patientId: string }>; searchParams: SP }) {
  const actor = await requireStaff("chart.view");
  const { patientId } = await params;
  const sp = await searchParams;
  const { patient: p, names } = await load(() => getChart(actor, patientId));
  const can = (perm: Parameters<typeof actor.perms.has>[0]) => actor.perms.has(perm);
  const [banner, loc, catalog] = await Promise.all([
    load(() => getPatientBanner(actor, patientId)),
    getLocale(),
    can("order.write") ? orderCatalog() : Promise.resolve(null),
  ]);

  // ── Encounter context: which visit or admission new entries belong to ──
  const ctxRaw = one(sp.ctx) ?? "";
  const activeAdm = p.admissions.find((a) => a.status === "ACTIVE");
  const openVisit = p.visits.find((v) => v.status === "WAITING" || v.status === "IN_CONSULTATION");
  let ctxVisit = ctxRaw.startsWith("visit:") ? p.visits.find((v) => v.id === ctxRaw.slice(6)) : undefined;
  let ctxAdm = ctxRaw.startsWith("adm:") ? p.admissions.find((a) => a.id === ctxRaw.slice(4)) : undefined;
  if (!ctxVisit && !ctxAdm) {
    if (activeAdm) ctxAdm = activeAdm;
    else if (openVisit) ctxVisit = openVisit;
  }
  const ctxKey = ctxVisit ? `visit:${ctxVisit.id}` : ctxAdm ? `adm:${ctxAdm.id}` : "";
  const ctxOpen = ctxVisit ? ctxVisit.status !== "CANCELLED" && ctxVisit.status !== "COMPLETED" : ctxAdm ? ctxAdm.status === "ACTIVE" : false;
  // Completed visits may still receive late documentation (e.g. a lab report) but not new orders.
  const hidden: Record<string, string> = { patientId, ...(ctxVisit ? { visitId: ctxVisit.id } : {}), ...(ctxAdm ? { admissionId: ctxAdm.id } : {}) };
  const inCtx = (x: { visitId: string | null; admissionId: string | null }) =>
    !ctxKey || (ctxVisit ? x.visitId === ctxVisit.id : x.admissionId === ctxAdm?.id);

  const TAB_ALIASES: Record<string, string> = { lab: "orders", medication: "meds", medications: "meds" };
  const requestedTab = one(sp.tab) ?? "summary";
  const resolvedTab = TAB_ALIASES[requestedTab] ?? requestedTab;
  const tab = ["summary", "notes", "orders", "meds", "vitals", "documents"].includes(resolvedTab) ? resolvedTab : "summary";
  const newType = one(sp.new);
  const showAll = one(sp.all) === "1";
  const href = (o: Record<string, string | undefined>) => qs(`/staff/chart/${patientId}`, { ctx: ctxKey || undefined, tab, all: showAll ? "1" : undefined, ...o });

  const notes = p.notes.filter((n) => showAll || inCtx(n));
  const labs = p.labOrders.filter((o) => showAll || inCtx(o));
  const rads = p.radiologyOrders.filter((o) => showAll || inCtx(o));
  const rxs = p.prescriptions.filter((r) => showAll || inCtx(r));
  const docs = p.documents.filter((d) => showAll || inCtx(d));
  const vitals = p.vitals;

  const noteTypes = [
    ...(can("note.write") && ctxVisit ? ["CONSULTATION"] : []),
    ...(can("note.write") && ctxAdm ? ["PROGRESS", "DISCHARGE_SUMMARY"] : []),
    ...(can("ward.care") && !can("note.write") ? ["NURSING"] : can("ward.care") && ctxAdm ? ["NURSING"] : []),
  ];
  const ctxLabel = ctxVisit
    ? `${ctxVisit.number} · ${ctxVisit.department.name} · ${formatDate(ctxVisit.arrivedAt, loc)}`
    : ctxAdm
      ? `${ctxAdm.number} · ${ctxAdm.department.name} · admitted ${formatDate(ctxAdm.admittedAt, loc)}`
      : "All encounters — choose one to add notes or orders";

  return (
    <>
      <PageHeader
        eyebrow="Patient chart"
        title={`${p.lastName.toUpperCase()}, ${p.firstName}`}
        actions={
          <>
            {ctxVisit?.status === "WAITING" && can("note.write") && (
              <ActionButton action={startConsultationAction.bind(null, ctxVisit.id)} variant="primary" size="md">Start consultation</ActionButton>
            )}
            {ctxVisit?.status === "IN_CONSULTATION" && can("note.write") && (
              <ActionButton
                action={completeVisitAction.bind(null, ctxVisit.id)}
                variant="primary"
                size="md"
                confirmMessage="Complete this visit? The consultation note must be finalized first."
              >
                Complete visit
              </ActionButton>
            )}
            {ctxAdm && <LinkButton href={`/staff/inpatients/${ctxAdm.id}`}>Admission</LinkButton>}
          </>
        }
      />
      <PatientBanner p={banner} loc={loc} />

      <Card className="mb-4" bodyClassName="flex flex-wrap items-center gap-x-4 gap-y-2 py-2.5">
        <span className="text-xs font-semibold uppercase tracking-wide text-muted">Working in</span>
        <span className="text-sm font-medium">{ctxLabel}</span>
        {ctxVisit && <StatusBadge status={ctxVisit.status} kind="visit" />}
        {ctxAdm && <StatusBadge status={ctxAdm.status} kind="adm" />}
        <details className="relative ml-auto">
          <summary className="cursor-pointer text-sm font-medium text-spruce-700 hover:underline">Change encounter</summary>
          <div className="absolute right-0 z-30 mt-1 max-h-80 w-80 overflow-y-auto rounded-md border border-line bg-white p-1 shadow-lg">
            {p.admissions.map((a) => (
              <Link key={a.id} href={qs(`/staff/chart/${patientId}`, { ctx: `adm:${a.id}`, tab })} className="block rounded px-2 py-1.5 text-sm hover:bg-spruce-50">
                <span className="id-mono">{a.number}</span> · {a.department.name}
                <span className="block text-xs text-muted">Admission · {formatDate(a.admittedAt, loc)} · {a.status === "ACTIVE" ? "active" : "discharged"}</span>
              </Link>
            ))}
            {p.visits.filter((v) => v.status !== "CANCELLED").map((v) => (
              <Link key={v.id} href={qs(`/staff/chart/${patientId}`, { ctx: `visit:${v.id}`, tab })} className="block rounded px-2 py-1.5 text-sm hover:bg-spruce-50">
                <span className="id-mono">{v.number}</span> · {v.department.name}
                <span className="block text-xs text-muted">Outpatient · {formatDate(v.arrivedAt, loc)} · {humanize(v.status)}</span>
              </Link>
            ))}
            {p.admissions.length + p.visits.length === 0 && <p className="px-2 py-1.5 text-sm text-muted">No encounters yet.</p>}
          </div>
        </details>
        <Link href={href({ all: showAll ? undefined : "1" })} className="text-sm text-ink-soft hover:underline">
          {showAll ? "Show this encounter only" : "Show all encounters"}
        </Link>
      </Card>

      <Tabs
        current={tab}
        hrefFor={(k) => href({ tab: k, new: undefined })}
        tabs={[
          { key: "summary", label: "Summary" },
          { key: "notes", label: "Notes", count: notes.length },
          { key: "orders", label: "Lab & Imaging", count: labs.length + rads.length },
          { key: "meds", label: "Medication", count: rxs.length },
          { key: "vitals", label: "Vitals", count: vitals.length },
          { key: "documents", label: "Documents", count: docs.length },
        ]}
      />

      {tab === "summary" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card title="Encounters" bodyClassName="p-0">
              {p.admissions.length + p.visits.length === 0 ? <EmptyState title="No encounters yet" /> : (
                <Table caption="Encounters">
                  <thead><tr><Th>Encounter</Th><Th>Department</Th><Th>Clinician</Th><Th>Date</Th><Th>Status</Th></tr></thead>
                  <tbody>
                    {p.admissions.map((a) => (
                      <tr key={a.id} className={ctxAdm?.id === a.id ? "bg-spruce-50/60" : ""}>
                        <Td className="whitespace-nowrap"><Link href={qs(`/staff/chart/${patientId}`, { ctx: `adm:${a.id}` })} className="hover:underline"><IdText>{a.number}</IdText></Link><div className="text-xs text-ink-soft">Inpatient</div></Td>
                        <Td>{a.department.name}</Td>
                        <Td>{a.attending.displayName}</Td>
                        <Td className="whitespace-nowrap">{formatDate(a.admittedAt, loc)}{a.dischargedAt && <><br />– {formatDate(a.dischargedAt, loc)}</>}</Td>
                        <Td><StatusBadge status={a.status} kind="adm" /></Td>
                      </tr>
                    ))}
                    {p.visits.map((v) => (
                      <tr key={v.id} className={ctxVisit?.id === v.id ? "bg-spruce-50/60" : ""}>
                        <Td className="whitespace-nowrap"><Link href={qs(`/staff/chart/${patientId}`, { ctx: `visit:${v.id}` })} className="hover:underline"><IdText>{v.number}</IdText></Link><div className="text-xs text-ink-soft">Outpatient</div></Td>
                        <Td>{v.department.name}</Td>
                        <Td>{v.clinician?.displayName ?? "—"}</Td>
                        <Td className="whitespace-nowrap">{formatDate(v.arrivedAt, loc)}</Td>
                        <Td><StatusBadge status={v.status} kind="visit" /></Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
            <Card title="Recent results (released)" bodyClassName="p-0">
              {p.labOrders.filter((o) => o.status === "RELEASED").length === 0 ? <EmptyState title="No released results" /> : (
                <Table caption="Recent results">
                  <thead><tr><Th>Test</Th><Th>Result</Th><Th>Range</Th><Th>Flag</Th><Th>Released</Th></tr></thead>
                  <tbody>
                    {p.labOrders.filter((o) => o.status === "RELEASED").slice(0, 8).map((o) => (
                      <tr key={o.id}>
                        <Td>{o.test.name}</Td>
                        <Td className="font-medium tabular-nums">{o.results[0]?.value} {o.results[0]?.unit}</Td>
                        <Td className="text-ink-soft">{o.results[0]?.refRange ?? "—"}</Td>
                        <Td>{o.results[0] && <StatusBadge status={o.results[0].flag} kind="flag" />}</Td>
                        <Td>{o.releasedAt ? formatDateTime(o.releasedAt, loc) : "—"}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          <div className="space-y-4">
            <Card title="Allergies">
              {p.allergies.length === 0 ? <p className="text-sm text-ink-soft">No known allergies recorded.</p> : (
                <ul className="mb-3 space-y-2">
                  {p.allergies.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-2 text-sm">
                      <div>
                        <span className="font-medium">{a.substance}</span> <Pill tone={a.severity === "SEVERE" ? "critical" : "attention"}>{humanize(a.severity)}</Pill>
                        {a.reaction && <div className="text-xs text-ink-soft">{a.reaction}</div>}
                      </div>
                      {can("note.write") && (
                        <ActionButton action={deactivateAllergyAction.bind(null, a.id)} variant="ghost" confirmMessage={`Mark the ${a.substance} allergy as inactive (entered in error or resolved)?`}>Remove</ActionButton>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {(can("note.write") || can("ward.care")) && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-sm font-medium text-spruce-700">Record an allergy</summary>
                  <div className="mt-2"><AllergyForm action={addAllergyAction} patientId={patientId} /></div>
                </details>
              )}
            </Card>
            <Card title="Latest vitals">
              {vitals[0] ? <VitalsSummary v={vitals[0]} when={formatDateTime(vitals[0].recordedAt, loc)} by={names[vitals[0].recordedById]} /> : <p className="text-sm text-ink-soft">None recorded.</p>}
            </Card>
          </div>
        </div>
      )}

      {tab === "notes" && (
        <div className="space-y-4">
          {noteTypes.length > 0 && ctxOpen && !newType && (
            <div className="flex flex-wrap gap-2">
              {noteTypes.map((t) => (
                <LinkButton key={t} href={href({ new: t })} icon={FilePlus2} variant={t === "CONSULTATION" || t === "PROGRESS" ? "primary" : "secondary"}>New {NOTE_LABEL[t].toLowerCase()}</LinkButton>
              ))}
            </div>
          )}
          {!ctxOpen && (can("note.write") || can("ward.care")) && (
            <Notice title="Read only">Choose an open visit or active admission to write a new note. Finalized notes can still be amended from the note itself.</Notice>
          )}
          {newType && noteTypes.includes(newType) && ctxOpen && (
            <Card title={`New ${NOTE_LABEL[newType].toLowerCase()} — ${ctxLabel}`} actions={<Link href={href({ new: undefined })} className="text-sm text-ink-soft hover:underline">Cancel</Link>}>
              <NoteForm action={saveNoteAction} sections={NOTE_SECTIONS[newType]} hidden={{ ...hidden, type: newType }} />
            </Card>
          )}
          <Card title="Notes" bodyClassName="p-0">
            {notes.length === 0 ? <EmptyState title="No notes for this encounter" /> : (
              <Table caption="Clinical notes">
                <thead><tr><Th>Type</Th><Th>Author</Th><Th>Written</Th><Th>Status</Th><Th>Versions</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
                <tbody>
                  {notes.map((n) => (
                    <tr key={n.id}>
                      <Td><Link href={`/staff/chart/${patientId}/notes/${n.id}`} className="font-medium hover:underline">{NOTE_LABEL[n.type]}</Link></Td>
                      <Td>{names[n.authorId] ?? "—"}</Td>
                      <Td>{formatDateTime(n.createdAt, loc)}</Td>
                      <Td><StatusBadge status={n.status} kind="note" />{n.currentVersion > 1 && <span className="ml-1 text-xs text-muted">amended</span>}</Td>
                      <Td className="tabular-nums">{n._count.versions}</Td>
                      <Td className="whitespace-nowrap text-right">
                        <Link href={`/staff/chart/${patientId}/notes/${n.id}`} className="text-sm font-medium text-spruce-700 hover:underline">{n.status === "DRAFT" && n.authorId === actor.staffId ? "Continue" : "Open"}</Link>
                        {n.status === "FINAL" && can("document.publish") && n.type !== "NURSING" && n.type !== "PROGRESS" && (
                          <span className="ml-2 inline-block"><ActionButton action={draftFromNoteAction.bind(null, n.id)} variant="ghost">Prepare patient copy</ActionButton></span>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {tab === "orders" && (
        <div className="space-y-4">
          {can("order.write") && catalog && (ctxOpen ? (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card title={`Order lab tests — ${ctxLabel}`}>
                <LabOrderForm action={labOrderAction} hidden={hidden} tests={catalog.tests.map((t) => ({ id: t.id, label: `${t.name} (${t.specimen})` }))} />
              </Card>
              {catalog.modalities.length > 0 && (
                <Card title={`Order radiology / imaging — ${ctxLabel}`}>
                  <RadiologyOrderForm action={radiologyOrderAction} hidden={hidden} modalities={catalog.modalities.map((m) => ({ id: m.id, label: `${m.name} (${m.bodyPart})` }))} />
                </Card>
              )}
            </div>
          ) : (
            <Notice>Choose an open visit or active admission to place lab or imaging orders.</Notice>
          ))}
          <Card title="Radiology & imaging orders" bodyClassName="p-0">
            {rads.length === 0 ? <EmptyState title="No radiology orders" /> : (
              <Table caption="Radiology orders">
                <thead><tr><Th>Order</Th><Th>Modality</Th><Th>Ordered</Th><Th>Priority</Th><Th>Status</Th><Th>Findings & Impression</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
                <tbody>
                  {rads.map((o) => (
                    <tr key={o.id} className="align-top">
                      <Td><IdText>{o.number}</IdText></Td>
                      <Td>{o.modality.name}<div className="text-xs text-muted">{o.modality.bodyPart}</div></Td>
                      <Td>{formatDateTime(o.orderedAt, loc)}<div className="text-xs text-muted">{names[o.orderedById] ?? ""}</div></Td>
                      <Td><StatusBadge status={o.priority} kind="prio" /></Td>
                      <Td><StatusBadge status={o.status} kind="rad" /></Td>
                      <Td className="text-xs">
                        {o.status === "VERIFIED" || o.status === "REPORTED" ? (
                          <div>
                            <p className="font-medium text-ink">{o.impression}</p>
                            {o.findings && <p className="mt-0.5 text-ink-soft">{o.findings}</p>}
                          </div>
                        ) : <span className="text-muted">Pending</span>}
                      </Td>
                      <Td className="whitespace-nowrap">
                        {(o.status === "ORDERED" || o.status === "SCHEDULED") && can("order.write") && (
                          <details>
                            <summary className="cursor-pointer text-sm text-brick-700">Cancel…</summary>
                            <div className="mt-2 w-64"><ReasonForm action={cancelRadiologyOrderAction.bind(null, o.id)} submit="Cancel scan" /></div>
                          </details>
                        )}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
          <Card title="Lab orders" description="Results appear here only after the laboratory has reviewed and released them." bodyClassName="p-0">
            {labs.length === 0 ? <EmptyState title="No lab orders" /> : (
              <Table caption="Lab orders">
                <thead><tr><Th>Order</Th><Th>Test</Th><Th>Ordered</Th><Th>Priority</Th><Th>Status</Th><Th>Result</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
                <tbody>
                  {labs.map((o) => {
                    const r = o.results[0];
                    return (
                      <tr key={o.id} className="align-top">
                        <Td><IdText>{o.number}</IdText></Td>
                        <Td>{o.test.name}<div className="text-xs text-muted">{o.test.specimen}</div></Td>
                        <Td>{formatDateTime(o.orderedAt, loc)}<div className="text-xs text-muted">{names[o.orderedById] ?? ""}</div></Td>
                        <Td><StatusBadge status={o.priority} kind="prio" /></Td>
                        <Td><StatusBadge status={o.status} kind="lab" />{o.cancelReason && <div className="mt-1 text-xs text-muted">{o.cancelReason}</div>}</Td>
                        <Td>
                          {r ? (
                            <div>
                              <span className="font-semibold tabular-nums">{r.value} {r.unit}</span> <StatusBadge status={r.flag} kind="flag" />
                              <div className="text-xs text-muted">Ref: {r.refRange ?? "—"}{r.version > 1 && ` · amended (v${r.version})`}</div>
                              {r.comment && <div className="text-xs text-ink-soft">{r.comment}</div>}
                            </div>
                          ) : <span className="text-xs text-muted">Pending</span>}
                        </Td>
                        <Td className="whitespace-nowrap">
                          {o.status === "RELEASED" && can("document.publish") && <ActionButton action={draftFromLabAction.bind(null, o.id)} variant="ghost">Prepare report</ActionButton>}
                          {o.status === "ORDERED" && can("order.write") && (
                            <details>
                              <summary className="cursor-pointer text-sm text-brick-700">Cancel…</summary>
                              <div className="mt-2 w-64"><ReasonForm action={cancelLabOrderAction.bind(null, o.id)} submit="Cancel order" /></div>
                            </details>
                          )}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {tab === "meds" && (
        <div className="space-y-4">
          {can("order.write") && catalog && (ctxOpen ? (
            <Card title={`New prescription — ${ctxLabel}`}>
              {banner.allergies && banner.allergies.length > 0 && (
                <div className="mb-3"><Notice tone="critical" title="Allergies">{banner.allergies.map((a) => `${a.substance} (${humanize(a.severity)})`).join(", ")}</Notice></div>
              )}
              <PrescriptionForm action={prescriptionAction} hidden={hidden} medicines={catalog.medicines.map((m) => ({ id: m.id, label: `${m.name} ${m.strength} ${m.form}` }))} />
            </Card>
          ) : (
            <Notice>Choose an open visit or active admission to prescribe.</Notice>
          ))}
          <Card title="Prescriptions" bodyClassName="p-0">
            {rxs.length === 0 ? <EmptyState title="No prescriptions" /> : (
              <ul className="divide-y divide-line">
                {rxs.map((rx) => (
                  <li key={rx.id} className="px-4 py-3">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <IdText>{rx.number}</IdText>
                      <StatusBadge status={rx.status} kind="rx" />
                      <span className="text-xs text-muted">{formatDateTime(rx.createdAt, loc)} · {names[rx.prescriberId] ?? ""}</span>
                      <div className="ml-auto flex items-center gap-2">
                        {can("document.publish") && rx.status !== "CANCELLED" && <ActionButton action={draftFromRxAction.bind(null, rx.id)} variant="ghost">Prepare patient instructions</ActionButton>}
                        {can("order.write") && (rx.status === "ACTIVE" || rx.status === "PARTIALLY_DISPENSED") && (
                          <details>
                            <summary className="cursor-pointer text-sm text-brick-700">Cancel…</summary>
                            <div className="mt-2 w-64"><ReasonForm action={cancelPrescriptionAction.bind(null, rx.id)} submit="Cancel prescription" /></div>
                          </details>
                        )}
                      </div>
                    </div>
                    <table className="w-full text-sm">
                      <tbody>
                        {rx.items.map((it) => (
                          <tr key={it.id} className="border-t border-line/60">
                            <td className="py-1 pr-3 font-medium">{it.medicine.name} {it.medicine.strength}</td>
                            <td className="py-1 pr-3">{it.dose} · {it.route} · {it.frequency} · {it.durationDays} d</td>
                            <td className="py-1 pr-3 text-ink-soft">{it.instructions}</td>
                            <td className="py-1 text-right tabular-nums">{it.quantityDispensed}/{it.quantityPrescribed} dispensed</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {rx.cancelReason && <p className="mt-1 text-xs text-muted">Cancelled: {rx.cancelReason}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "vitals" && (
        <div className="space-y-4">
          {can("ward.care") && (ctxOpen ? (
            <Card title={`Record vitals — ${ctxLabel}`}><VitalsForm action={recordVitalsAction} hidden={hidden} /></Card>
          ) : (
            <Notice>Choose an open visit or active admission to record vitals.</Notice>
          ))}
          <Card title="Vitals (latest 10)" bodyClassName="p-0">
            {vitals.length === 0 ? <EmptyState title="No vitals recorded" /> : (
              <Table caption="Vitals">
                <thead><tr><Th>Time</Th><Th align="right">Temp °C</Th><Th align="right">Pulse</Th><Th align="right">RR</Th><Th align="right">BP</Th><Th align="right">SpO₂</Th><Th align="right">Weight</Th><Th align="right">Pain</Th><Th>By</Th></tr></thead>
                <tbody>
                  {vitals.map((v) => (
                    <tr key={v.id}>
                      <Td>{formatDateTime(v.recordedAt, loc)}</Td>
                      <Td align="right">{v.temperatureC?.toString() ?? "—"}</Td>
                      <Td align="right">{v.pulse ?? "—"}</Td>
                      <Td align="right">{v.respiratoryRate ?? "—"}</Td>
                      <Td align="right">{v.systolic ? `${v.systolic}/${v.diastolic ?? "—"}` : "—"}</Td>
                      <Td align="right">{v.spo2 != null ? `${v.spo2}%` : "—"}</Td>
                      <Td align="right">{v.weightKg?.toString() ?? "—"}</Td>
                      <Td align="right">{v.painScore ?? "—"}</Td>
                      <Td>{names[v.recordedById] ?? "—"}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {tab === "documents" && (
        <div className="space-y-4">
          <Notice>Patients see a document only after it is published. Drafts and withdrawn documents stay internal.</Notice>
          {can("document.publish") && ctxKey && (
            <Card title={`New document for the patient — ${ctxLabel}`}><DocumentForm action={createDocumentAction} hidden={hidden} /></Card>
          )}
          <Card title="Documents" bodyClassName="p-0">
            {docs.length === 0 ? <EmptyState title="No documents" /> : (
              <Table caption="Documents">
                <thead><tr><Th>Title</Th><Th>Type</Th><Th>Created</Th><Th>Status</Th><Th><span className="sr-only">Open</span></Th></tr></thead>
                <tbody>
                  {docs.map((d) => (
                    <tr key={d.id}>
                      <Td><Link href={`/staff/documents/${d.id}`} className="inline-flex items-center gap-1.5 font-medium hover:underline"><FileText className="size-4 text-muted" aria-hidden />{d.title}</Link>{d.fileName && <div className="text-xs text-muted">{d.fileName}</div>}</Td>
                      <Td>{humanize(d.type)}</Td>
                      <Td>{formatDateTime(d.createdAt, loc)}<div className="text-xs text-muted">{names[d.authorId] ?? ""}</div></Td>
                      <Td><StatusBadge status={d.status} kind="doc" /></Td>
                      <Td className="text-right"><Link href={`/staff/documents/${d.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-spruce-700 hover:underline"><Printer className="size-3.5" aria-hidden />Review</Link></Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>
      )}
    </>
  );
}

function VitalsSummary({ v, when, by }: { v: { temperatureC: { toString(): string } | null; pulse: number | null; respiratoryRate: number | null; systolic: number | null; diastolic: number | null; spo2: number | null; weightKg: { toString(): string } | null; painScore: number | null }; when: string; by?: string }) {
  const items: [string, string][] = [
    ["Temp", v.temperatureC ? `${v.temperatureC.toString()} °C` : "—"],
    ["Pulse", v.pulse != null ? `${v.pulse}/min` : "—"],
    ["BP", v.systolic ? `${v.systolic}/${v.diastolic ?? "—"}` : "—"],
    ["SpO₂", v.spo2 != null ? `${v.spo2}%` : "—"],
    ["RR", v.respiratoryRate != null ? `${v.respiratoryRate}/min` : "—"],
    ["Pain", v.painScore != null ? `${v.painScore}/10` : "—"],
  ];
  return (
    <>
      <dl className="grid grid-cols-3 gap-2 text-sm">
        {items.map(([k, val]) => (
          <div key={k}><dt className="text-xs text-muted">{k}</dt><dd className="font-medium tabular-nums">{val}</dd></div>
        ))}
      </dl>
      <p className="mt-2 text-xs text-muted">{when}{by && ` · ${by}`}</p>
    </>
  );
}
