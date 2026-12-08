import { requireStaff } from "@/server/actor";
import { financeDashboard } from "@/server/services/finance";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDate, formatMoney, humanize } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, Pill, Table, Td, Th } from "@/components/ui";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/forms";
import { createLedgerAccountAction, postJournalEntryAction } from "../../actions/finance";

export const metadata = { title: "Finance, general ledger & P&L" };

const ACCOUNT_TYPES = ["ASSET", "LIABILITY", "EQUITY", "REVENUE", "EXPENSE"].map((v) => ({ value: v, label: humanize(v) }));

export default async function FinancePage() {
  const actor = await requireStaff(["finance.view", "finance.manage"]);
  const [data, loc] = await Promise.all([load(() => financeDashboard(actor)), getLocale()]);
  const canManage = actor.perms.has("finance.manage");
  const accOpts = data.accounts.map((a) => ({ value: a.id, label: `${a.code} — ${a.name} (${humanize(a.type)})` }));
  const totalHospitalRev = data.pnl.billedRevenue + data.pnl.ledgerRevenue;
  const totalOutflow = data.pnl.ledgerExpenses + data.pnl.procurementCommitments + data.pnl.payrollOutflow;
  const netMargin = totalHospitalRev - totalOutflow;

  return (
    <>
      <PageHeader
        eyebrow="Finance & Accounting"
        title="General ledger & P&L statement"
        subtitle="Double-entry chart of accounts, live hospital revenue by service line, and operating P&L."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Billed patient revenue</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.pnl.billedRevenue, loc)}</p>
          <p className="text-xs text-muted">Cash collected: {formatMoney(data.pnl.cashCollected, loc)}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Ledger operating expenses</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.pnl.ledgerExpenses, loc)}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Payroll & procurement</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.pnl.payrollOutflow + data.pnl.procurementCommitments, loc)}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Net operating surplus</p>
          <p className={`mt-1 text-2xl font-semibold tabular-nums ${netMargin >= 0 ? "text-spruce-700" : "text-brick-600"}`}>
            {formatMoney(netMargin, loc)}
          </p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <div className="grid gap-4 md:grid-cols-2">
            <Card title="Revenue by service category" bodyClassName="p-0">
              <Table caption="Revenue by category">
                <thead><tr><Th>Category</Th><Th align="right">Amount</Th></tr></thead>
                <tbody>
                  {data.pnl.chargesByCategory.map((c) => (
                    <tr key={c.category}>
                      <Td>{humanize(c.category)}</Td>
                      <Td align="right" className="font-medium tabular-nums">{formatMoney(c.totalMinor, loc)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
            <Card title="Collections by payment method" bodyClassName="p-0">
              <Table caption="Collections by method">
                <thead><tr><Th>Method</Th><Th align="right">Collected</Th></tr></thead>
                <tbody>
                  {data.pnl.paymentsByMethod.map((p) => (
                    <tr key={p.method}>
                      <Td>{humanize(p.method)}</Td>
                      <Td align="right" className="font-medium tabular-nums">{formatMoney(p.totalMinor, loc)}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </Card>
          </div>

          <Card title="Chart of accounts" bodyClassName="p-0">
            <Table caption="Ledger accounts">
              <thead>
                <tr>
                  <Th>Code</Th>
                  <Th>Account</Th>
                  <Th>Type</Th>
                  <Th align="right">Debit</Th>
                  <Th align="right">Credit</Th>
                  <Th align="right">Balance</Th>
                </tr>
              </thead>
              <tbody>
                {data.accounts.map((a) => (
                  <tr key={a.id}>
                    <Td><IdText>{a.code}</IdText></Td>
                    <Td className="font-medium">{a.name}</Td>
                    <Td><Pill>{humanize(a.type)}</Pill></Td>
                    <Td align="right" className="tabular-nums text-muted">{formatMoney(a.debit, loc)}</Td>
                    <Td align="right" className="tabular-nums text-muted">{formatMoney(a.credit, loc)}</Td>
                    <Td align="right" className="font-medium tabular-nums">{formatMoney(a.balance, loc)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>

          <Card title="Journal entries (append-only ledger)" bodyClassName="p-0">
            {data.entries.length === 0 ? (
              <EmptyState title="No journal entries posted" />
            ) : (
              <Table caption="Journal entries">
                <thead>
                  <tr>
                    <Th>Entry #</Th>
                    <Th>Date</Th>
                    <Th>Description</Th>
                    <Th>Postings (Debit / Credit)</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.entries.map((e) => (
                    <tr key={e.id} className="align-top">
                      <Td><IdText>{e.number}</IdText></Td>
                      <Td className="whitespace-nowrap text-xs">{formatDate(e.entryDate, loc)}</Td>
                      <Td className="font-medium">
                        {e.description}
                        {e.reference && <div className="text-xs text-muted">Ref: {e.reference}</div>}
                      </Td>
                      <Td className="text-xs">
                        {e.lines.map((l) => (
                          <div key={l.id} className="flex justify-between gap-4">
                            <span>{l.account.code} {l.account.name}</span>
                            <span className="tabular-nums font-medium">
                              {l.debitMinor > 0 ? `Dr ${formatMoney(l.debitMinor, loc)}` : `Cr ${formatMoney(l.creditMinor, loc)}`}
                            </span>
                          </div>
                        ))}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        {canManage && (
          <div className="space-y-4">
            <Card title="Post balanced journal entry">
              <ActionForm action={postJournalEntryAction} resetOnSuccess className="space-y-3">
                <TextField name="entryDate" type="date" label="Entry date" defaultValue={new Date().toISOString().slice(0, 10)} required />
                <TextField name="description" label="Narration / description" required />
                <SelectField name="debitAccountId" label="Debit account" options={accOpts} placeholder="Choose…" required />
                <SelectField name="creditAccountId" label="Credit account" options={accOpts} placeholder="Choose…" required />
                <TextField name="amount" label={`Amount (${loc.currency})`} required />
                <TextField name="reference" label="Voucher / reference #" />
                <TextField name="memo" label="Line memo" />
                <SubmitButton>Post journal entry</SubmitButton>
              </ActionForm>
            </Card>

            <Card title="Add ledger account">
              <ActionForm action={createLedgerAccountAction} resetOnSuccess className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="code" label="Code" placeholder="5200" required />
                  <SelectField name="type" label="Type" options={ACCOUNT_TYPES} required />
                </div>
                <TextField name="name" label="Account name" required />
                <SubmitButton variant="secondary">Create account</SubmitButton>
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
