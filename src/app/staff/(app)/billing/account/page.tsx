import Link from "next/link";
import { notFound } from "next/navigation";
import { requireStaff } from "@/server/actor";
import { prisma } from "@/server/db";
import { encounterAccount } from "@/server/services/billing";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/format";
import { Card, DL, EmptyState, IdText, Notice, PageHeader, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionButton } from "@/components/forms";
import { ChargeForm, InvoiceForm, ReasonForm } from "@/components/staff-forms";
import { addChargeAction, issueInvoiceAction, postRoomChargesAction, voidChargeAction } from "../../../actions/departments";

export const metadata = { title: "Billing account" };

export default async function Account({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("billing.view");
  const sp = await searchParams;
  const visitId = one(sp.visit);
  const admissionId = one(sp.admission);
  if (!visitId && !admissionId) notFound();
  const [acct, loc, services] = await Promise.all([
    load(() => encounterAccount(actor, { visitId, admissionId })),
    getLocale(),
    prisma.serviceItem.findMany({ where: { active: true, category: { in: ["PROCEDURE", "OTHER", "CONSULTATION", "NURSING"] } }, orderBy: { name: "asc" } }),
  ]);
  const can = (p: Parameters<typeof actor.perms.has>[0]) => actor.perms.has(p);
  const pending = acct.charges.filter((c) => c.status === "PENDING");
  const hidden: Record<string, string> = visitId ? { visitId } : { admissionId: admissionId! };
  const enc = acct.visit ?? acct.admission!;
  const p = acct.patient;
  return (
    <>
      <PageHeader
        back={{ href: "/staff/billing", label: "Pending charges" }}
        eyebrow={`${p.mrn} · ${enc.number}`}
        title={`${p.lastName.toUpperCase()}, ${p.firstName}`}
        subtitle={acct.visit ? `Outpatient visit · ${acct.visit.department.name} · ${formatDate(acct.visit.arrivedAt, loc)}` : `Inpatient stay · ${acct.admission!.department.name} · admitted ${formatDate(acct.admission!.admittedAt, loc)}`}
        actions={
          <>
            {acct.visit && <StatusBadge status={acct.visit.status} kind="visit" />}
            {acct.admission && <StatusBadge status={acct.admission.status} kind="adm" />}
            {acct.admission && can("billing.charge") && (
              <ActionButton action={postRoomChargesAction.bind(null, acct.admission.id)} size="md">Post room charges to date</ActionButton>
            )}
          </>
        }
      />
      {acct.admission?.status === "ACTIVE" && <div className="mb-4"><Notice>The patient is still admitted. Room charges are posted per day; an interim invoice is allowed.</Notice></div>}
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={`Pending charges (${pending.length})`} description={pending.length ? `Total ${formatMoney(pending.reduce((s, c) => s + c.amountMinor, 0), loc)}` : undefined}>
            {pending.length === 0 ? <EmptyState title="Nothing pending" /> : can("billing.invoice") ? (
              <InvoiceForm
                action={issueInvoiceAction}
                hidden={hidden}
                charges={pending.map((c) => ({ id: c.id, description: c.description, category: humanize(c.category), qty: c.quantity, amount: formatMoney(c.amountMinor, loc), date: formatDate(c.serviceDate, loc) }))}
              />
            ) : (
              <p className="text-sm text-ink-soft">You can view but not invoice these charges.</p>
            )}
          </Card>
          <Card title="All charges" bodyClassName="p-0">
            <Table caption="All charges">
              <thead><tr><Th>Date</Th><Th>Description</Th><Th align="right">Qty</Th><Th align="right">Amount</Th><Th>Status</Th><Th><span className="sr-only">Actions</span></Th></tr></thead>
              <tbody>
                {acct.charges.map((c) => (
                  <tr key={c.id} className="align-top">
                    <Td className="whitespace-nowrap text-xs">{formatDate(c.serviceDate, loc)}</Td>
                    <Td>{c.description}<div className="text-xs text-muted">{humanize(c.category)}</div>{c.voidReason && <div className="text-xs text-brick-700">Void: {c.voidReason}</div>}</Td>
                    <Td align="right" className="tabular-nums">{c.quantity}</Td>
                    <Td align="right" className={"tabular-nums " + (c.status === "VOID" ? "text-muted line-through" : "")}>{formatMoney(c.amountMinor, loc)}</Td>
                    <Td><StatusBadge status={c.status} kind="charge" /></Td>
                    <Td className="text-right">
                      {c.status === "PENDING" && can("billing.correct") && (
                        <details>
                          <summary className="cursor-pointer text-xs text-brick-700">Void…</summary>
                          <div className="mt-2 w-60 text-left"><ReasonForm action={voidChargeAction.bind(null, c.id)} submit="Void charge" /></div>
                        </details>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
          {can("billing.charge") && (
            <Card title="Add a charge" description="Use for services not posted automatically (procedures, dressings, certificates).">
              <ChargeForm action={addChargeAction} hidden={hidden} services={services.map((s) => ({ value: s.id, label: `${s.name} — ${formatMoney(s.priceMinor, loc)}` }))} />
            </Card>
          )}
        </div>
        <div className="space-y-4">
          <Card title="Patient">
            <DL cols={1} items={[["MRN", <IdText key="m">{p.mrn}</IdText>], ["Name", `${p.firstName} ${p.lastName}`], ["Clinician", acct.visit?.clinician?.displayName ?? acct.admission?.attending.displayName ?? "—"]]} />
          </Card>
          <Card title="Invoices" bodyClassName="p-0">
            {acct.invoices.length === 0 ? <p className="p-4 text-sm text-ink-soft">No invoices yet.</p> : (
              <ul className="divide-y divide-line">
                {acct.invoices.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-2 px-4 py-2 text-sm">
                    <div>
                      <Link href={`/staff/billing/invoices/${i.id}`} className="id-mono font-medium hover:underline">{i.number}</Link>
                      <div className="text-xs text-muted">{formatDateTime(i.issuedAt, loc)}</div>
                    </div>
                    <div className="text-right">
                      <div className="tabular-nums">{formatMoney(i.totalMinor, loc)}</div>
                      <StatusBadge status={i.status} kind="inv" />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
