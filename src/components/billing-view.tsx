import { formatDate, formatDateTime, formatMoney, humanize, type HospitalLocale } from "@/lib/format";
import { StatusBadge } from "./ui";

type Hospital = { name: string; addressLine: string | null; phone: string | null };
type Inv = {
  number: string;
  status: string;
  totalMinor: number;
  paidMinor: number;
  issuedAt: Date;
  voidedAt: Date | null;
  voidReason: string | null;
  patient: { mrn: string; firstName: string; lastName: string; addressLine?: string | null; city?: string | null };
  visit: { number: string; department?: { name: string } } | null;
  admission: { number: string; admittedAt: Date; dischargedAt: Date | null } | null;
  lines: { id: string; description: string; category: string; quantity: number; unitPriceMinor: number; amountMinor: number; serviceDate: Date }[];
  payments: { id: string; receiptNumber: string; amountMinor: number; method: string; reference: string | null; receivedAt: Date; reversedAt: Date | null }[];
};

function HospitalHead({ hospital, kind, right }: { hospital: Hospital; kind: string; right: React.ReactNode }) {
  return (
    <header className="mb-5 flex flex-wrap items-start justify-between gap-3 border-b-2 border-spruce-700 pb-3">
      <div>
        <p className="text-lg font-semibold text-spruce-800">{hospital.name}</p>
        <p className="text-xs text-ink-soft">{[hospital.addressLine, hospital.phone].filter(Boolean).join(" · ")}</p>
      </div>
      <div className="text-right text-xs text-ink-soft">
        <p className="text-sm font-semibold uppercase tracking-wide text-ink">{kind}</p>
        {right}
      </div>
    </header>
  );
}

/** Itemized, printable invoice (staff and patient views). */
export function InvoiceView({ inv, hospital, loc, receiptHref }: { inv: Inv; hospital: Hospital; loc: HospitalLocale; receiptHref?: (paymentId: string) => string }) {
  const balance = inv.status === "VOID" ? 0 : inv.totalMinor - inv.paidMinor;
  return (
    <article className="print-sheet mx-auto max-w-3xl rounded-md border border-line bg-white p-6 sm:p-8 print:border-0 print:p-0">
      <HospitalHead
        hospital={hospital}
        kind="Invoice"
        right={<><p className="id-mono text-ink">{inv.number}</p><p>Issued {formatDateTime(inv.issuedAt, loc)}</p><p className="mt-1"><StatusBadge status={inv.status} kind="inv" /></p></>}
      />
      <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-1 text-sm sm:grid-cols-3">
        <div><dt className="text-xs text-muted">Patient</dt><dd className="font-medium">{inv.patient.firstName} {inv.patient.lastName}</dd>{inv.patient.addressLine && <dd className="text-xs text-ink-soft">{inv.patient.addressLine}{inv.patient.city && `, ${inv.patient.city}`}</dd>}</div>
        <div><dt className="text-xs text-muted">MRN</dt><dd className="id-mono font-medium">{inv.patient.mrn}</dd></div>
        <div>
          <dt className="text-xs text-muted">{inv.admission ? "Hospital stay" : "Visit"}</dt>
          <dd>
            {inv.admission ? (
              <>{inv.admission.number} · {formatDate(inv.admission.admittedAt, loc)}{inv.admission.dischargedAt && ` – ${formatDate(inv.admission.dischargedAt, loc)}`}</>
            ) : inv.visit ? (
              <>{inv.visit.number}{inv.visit.department && ` · ${inv.visit.department.name}`}</>
            ) : "—"}
          </dd>
        </div>
      </dl>
      {inv.status === "VOID" && <p className="mb-4 rounded border border-brick-200 bg-brick-50 px-3 py-2 text-sm text-brick-800">Void {inv.voidedAt && `since ${formatDateTime(inv.voidedAt, loc)}`}: {inv.voidReason}</p>}
      <table className="w-full text-sm">
        <caption className="sr-only">Invoice lines</caption>
        <thead>
          <tr className="border-b border-line-strong text-left text-xs uppercase tracking-wide text-muted">
            <th className="py-1.5 font-medium">Date</th>
            <th className="py-1.5 font-medium">Description</th>
            <th className="py-1.5 text-right font-medium">Qty</th>
            <th className="py-1.5 text-right font-medium">Unit price</th>
            <th className="py-1.5 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {inv.lines.map((l) => (
            <tr key={l.id} className="border-b border-line">
              <td className="py-1.5 pr-2 text-xs text-ink-soft">{formatDate(l.serviceDate, loc)}</td>
              <td className="py-1.5 pr-2">{l.description}<span className="block text-xs text-muted">{humanize(l.category)}</span></td>
              <td className="py-1.5 text-right tabular-nums">{l.quantity}</td>
              <td className="py-1.5 text-right tabular-nums">{formatMoney(l.unitPriceMinor, loc)}</td>
              <td className="py-1.5 text-right tabular-nums">{formatMoney(l.amountMinor, loc)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot className="text-sm">
          <tr><td colSpan={4} className="pt-3 text-right font-semibold">Total</td><td className="pt-3 text-right font-semibold tabular-nums">{formatMoney(inv.totalMinor, loc)}</td></tr>
          <tr><td colSpan={4} className="text-right text-ink-soft">Paid</td><td className="text-right tabular-nums">{formatMoney(inv.paidMinor, loc)}</td></tr>
          <tr><td colSpan={4} className="text-right font-semibold">Balance due</td><td className="text-right text-base font-semibold tabular-nums">{formatMoney(balance, loc)}</td></tr>
        </tfoot>
      </table>
      {inv.payments.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-1 text-sm font-semibold">Payments</h2>
          <ul className="divide-y divide-line text-sm">
            {inv.payments.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <span>
                  {receiptHref ? <a href={receiptHref(p.id)} className="id-mono text-spruce-700 hover:underline">{p.receiptNumber}</a> : <span className="id-mono">{p.receiptNumber}</span>} · {formatDateTime(p.receivedAt, loc)} · {humanize(p.method)}
                  {p.reversedAt && <span className="ml-1 text-xs font-medium text-brick-700">reversed</span>}
                </span>
                <span className={"tabular-nums " + (p.reversedAt ? "text-muted line-through" : "")}>{formatMoney(p.amountMinor, loc)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <footer className="mt-8 border-t border-line pt-3 text-xs text-ink-soft">Payments are accepted at the hospital cashier. Please quote the invoice number.</footer>
    </article>
  );
}

type Rcpt = {
  receiptNumber: string;
  amountMinor: number;
  method: string;
  reference: string | null;
  receivedAt: Date;
  reversedAt: Date | null;
  reversalReason: string | null;
  invoice: { number: string; totalMinor: number; paidMinor: number; status: string; visit: { number: string } | null; admission: { number: string } | null };
  patient: { mrn: string; firstName: string; lastName: string };
};

export function ReceiptView({ p, receivedBy, hospital, loc }: { p: Rcpt; receivedBy: string; hospital: Hospital; loc: HospitalLocale }) {
  return (
    <article className="print-sheet mx-auto max-w-xl rounded-md border border-line bg-white p-6 sm:p-8 print:border-0 print:p-0">
      <HospitalHead hospital={hospital} kind="Payment receipt" right={<><p className="id-mono text-ink">{p.receiptNumber}</p><p>{formatDateTime(p.receivedAt, loc)}</p></>} />
      {p.reversedAt && <p className="mb-4 rounded border border-brick-200 bg-brick-50 px-3 py-2 text-sm text-brick-800">This payment was reversed on {formatDateTime(p.reversedAt, loc)}: {p.reversalReason}</p>}
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
        <div><dt className="text-xs text-muted">Received from</dt><dd className="font-medium">{p.patient.firstName} {p.patient.lastName}</dd></div>
        <div><dt className="text-xs text-muted">MRN</dt><dd className="id-mono">{p.patient.mrn}</dd></div>
        <div><dt className="text-xs text-muted">Invoice</dt><dd className="id-mono">{p.invoice.number}</dd></div>
        <div><dt className="text-xs text-muted">For</dt><dd>{p.invoice.admission?.number ?? p.invoice.visit?.number ?? "—"}</dd></div>
        <div><dt className="text-xs text-muted">Method</dt><dd>{humanize(p.method)}{p.reference && ` · ${p.reference}`}</dd></div>
        <div><dt className="text-xs text-muted">Received by</dt><dd>{receivedBy}</dd></div>
      </dl>
      <p className="mt-6 flex items-baseline justify-between border-y border-line py-3">
        <span className="text-sm font-semibold">Amount received</span>
        <span className="text-2xl font-semibold tabular-nums">{formatMoney(p.amountMinor, loc)}</span>
      </p>
      <p className="mt-3 text-xs text-ink-soft">Invoice balance outstanding as of printing: {formatMoney(p.invoice.status === "VOID" ? 0 : p.invoice.totalMinor - p.invoice.paidMinor, loc)}.</p>
    </article>
  );
}
