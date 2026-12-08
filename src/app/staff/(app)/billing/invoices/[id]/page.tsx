import { requireStaff } from "@/server/actor";
import { getInvoiceForStaff } from "@/server/services/billing";
import { getLocale, getSettings } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime, formatMoney, humanize, minorDigits } from "@/lib/format";
import { Card, PageHeader, StatusBadge } from "@/components/ui";
import { PrintButton } from "@/components/forms";
import { PaymentForm, ReasonForm } from "@/components/staff-forms";
import { InvoiceView } from "@/components/billing-view";
import { recordPaymentAction, reversePaymentAction, voidInvoiceAction } from "../../../../actions/departments";

export const metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("billing.view");
  const { id } = await params;
  const { inv, names } = await load(() => getInvoiceForStaff(actor, id));
  const [loc, hospital] = await Promise.all([getLocale(), getSettings()]);
  const can = (p: Parameters<typeof actor.perms.has>[0]) => actor.perms.has(p);
  const balance = inv.totalMinor - inv.paidMinor;
  const open = inv.status === "ISSUED" || inv.status === "PARTIALLY_PAID";
  const digits = minorDigits(loc.currency);
  const activePayments = inv.payments.filter((p) => !p.reversedAt);
  return (
    <>
      <PageHeader
        back={{ href: inv.admission ? `/staff/billing/account?admission=${inv.admission.id}` : inv.visit ? `/staff/billing/account?visit=${inv.visit.id}` : "/staff/billing/invoices", label: "Account" }}
        eyebrow={inv.number}
        title={`Invoice — ${inv.patient.lastName.toUpperCase()}, ${inv.patient.firstName}`}
        subtitle={`Issued by ${names[inv.issuedById] ?? "—"} · ${formatDateTime(inv.issuedAt, loc)}`}
        actions={<><StatusBadge status={inv.status} kind="inv" /><PrintButton label="Print invoice" /></>}
      />
      <div className="grid gap-4 xl:grid-cols-[1fr_22rem]">
        <InvoiceView inv={inv} hospital={hospital} loc={loc} receiptHref={(pid) => `/staff/billing/receipts/${pid}`} />
        <div className="no-print space-y-4">
          {open && can("billing.payment") && (
            <Card title="Record payment" description={`Balance ${formatMoney(balance, loc)}. Part payments are allowed; overpayment is refused.`}>
              <PaymentForm key={balance} action={recordPaymentAction.bind(null, inv.id)} balance={(balance / 10 ** digits).toFixed(digits)} />
            </Card>
          )}
          {can("billing.correct") && activePayments.length > 0 && inv.status !== "VOID" && (
            <Card title="Reverse a payment" description="For payments recorded in error. The receipt is kept and marked reversed.">
              <div className="space-y-3">
                {activePayments.map((p) => (
                  <details key={p.id}>
                    <summary className="cursor-pointer text-sm">
                      <span className="id-mono">{p.receiptNumber}</span> · {formatMoney(p.amountMinor, loc)} · {humanize(p.method)} · {names[p.receivedById] ?? ""}
                    </summary>
                    <div className="mt-2"><ReasonForm action={reversePaymentAction.bind(null, p.id)} submit="Reverse payment" confirmMessage="Reverse this payment?" /></div>
                  </details>
                ))}
              </div>
            </Card>
          )}
          {can("billing.correct") && open && activePayments.length === 0 && (
            <Card title="Void invoice" description="Returns its charges to the pending list so a corrected invoice can be issued.">
              <ReasonForm action={voidInvoiceAction.bind(null, inv.id)} submit="Void invoice" confirmMessage="Void this invoice?" />
            </Card>
          )}
          {inv.status === "VOID" && <Card title="Voided">{inv.voidReason} — {names[inv.voidedById ?? ""] ?? ""} {formatDateTime(inv.voidedAt, loc)}</Card>}
        </div>
      </div>
    </>
  );
}
