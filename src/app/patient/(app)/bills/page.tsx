import Link from "next/link";
import { requirePatient } from "@/server/actor";
import { myBills } from "@/server/services/portal";
import { getLocale } from "@/server/settings";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/format";
import { Card, EmptyState, Notice, StatusBadge } from "@/components/ui";

export const metadata = { title: "Bills and receipts" };

export default async function Bills() {
  const actor = await requirePatient();
  const [{ invoices, payments, claims }, loc] = await Promise.all([myBills(actor), getLocale()]);
  const balance = invoices.reduce((s, i) => s + (i.totalMinor - i.paidMinor), 0);
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Bills and receipts</h1>
      <div className="mb-4 rounded-md border border-line bg-white p-4">
        <p className="text-sm text-ink-soft">Total balance</p>
        <p className="text-3xl font-semibold tabular-nums">{formatMoney(balance, loc)}</p>
      </div>
      <div className="mb-4"><Notice>Online payment is not available. Please pay at the hospital cashier (cash, card, UPI or bank transfer). Your receipt appears here once recorded.</Notice></div>
      <div className="space-y-4">
        <Card title="Invoices" bodyClassName="p-0">
          {invoices.length === 0 ? <EmptyState title="No bills" /> : (
            <ul className="divide-y divide-line">
              {invoices.map((i) => (
                <li key={i.id}>
                  <Link href={`/patient/bills/invoices/${i.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-spruce-50/50">
                    <div>
                      <p className="id-mono font-medium">{i.number}</p>
                      <p className="text-xs text-ink-soft">{i.admission ? `Hospital stay from ${formatDate(i.admission.admittedAt, loc)}` : i.visit ? `Visit on ${formatDate(i.visit.arrivedAt, loc)}` : ""} · issued {formatDate(i.issuedAt, loc)}</p>
                    </div>
                    <div className="text-right">
                      <p className="tabular-nums">{formatMoney(i.totalMinor, loc)}</p>
                      <p className="text-xs text-ink-soft tabular-nums">Balance {formatMoney(i.totalMinor - i.paidMinor, loc)}</p>
                    </div>
                    <StatusBadge status={i.status} kind="inv" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Receipts" bodyClassName="p-0">
          {payments.length === 0 ? <p className="p-4 text-sm text-ink-soft">No payments yet.</p> : (
            <ul className="divide-y divide-line">
              {payments.map((p) => (
                <li key={p.id}>
                  <Link href={`/patient/bills/receipts/${p.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-spruce-50/50">
                    <span><span className="id-mono font-medium">{p.receiptNumber}</span> <span className="text-xs text-ink-soft">for {p.invoice.number} · {formatDateTime(p.receivedAt, loc)} · {humanize(p.method)}</span></span>
                    <span className={"tabular-nums " + (p.reversedAt ? "text-muted line-through" : "")}>{formatMoney(p.amountMinor, loc)}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
        {claims.length > 0 && (
          <Card title="Insurance & PM-JAY claims" bodyClassName="p-0">
            <ul className="divide-y divide-line">
              {claims.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div>
                    <p className="id-mono font-medium">{c.number} · {c.payer.name}</p>
                    <p className="text-xs text-ink-soft">Policy {c.policyNumber} · Claimed {formatMoney(c.claimedMinor, loc)}{c.settledMinor > 0 ? ` · Settled ${formatMoney(c.settledMinor, loc)}` : ""}</p>
                  </div>
                  <StatusBadge status={c.status} kind="claim" />
                </li>
              ))}
            </ul>
          </Card>
        )}
      </div>
    </>
  );
}
