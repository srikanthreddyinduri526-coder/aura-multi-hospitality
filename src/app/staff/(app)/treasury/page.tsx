import { requireStaff } from "@/server/actor";
import { treasuryDashboard } from "@/server/services/treasury";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDate, formatDateTime, formatMoney, humanize } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, Pill, StatusBadge, Table, Td, Th } from "@/components/ui";
import { ActionButton, ActionForm, SelectField, SubmitButton, TextField } from "@/components/forms";
import { createTreasuryInstrumentAction, recordYieldCreditAction, redeemInstrumentAction } from "../../actions/finance";

export const metadata = { title: "Treasury & investment yields" };

const TYPES = ["FIXED_DEPOSIT", "TREASURY_BILL", "MUTUAL_FUND", "CORPORATE_BOND", "RESERVE_ACCOUNT"].map((v) => ({
  value: v,
  label: humanize(v),
}));

export default async function TreasuryPage() {
  const actor = await requireStaff(["treasury.view", "treasury.manage"]);
  const [data, loc] = await Promise.all([load(() => treasuryDashboard(actor)), getLocale()]);
  const canManage = actor.perms.has("treasury.manage");

  return (
    <>
      <PageHeader
        eyebrow="Treasury & Capital Reserves"
        title="Treasury & investment yields"
        subtitle="Track fixed deposits, treasury bills, liquid reserve funds, and accrued yield income."
      />

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active instruments</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.summary.activeCount}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active principal</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.summary.totalPrincipalMinor, loc)}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Accrued yield</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-spruce-700">{formatMoney(data.summary.totalAccruedMinor, loc)}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Weighted avg yield</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{(data.summary.weightedYieldBps / 100).toFixed(2)}% p.a.</p>
        </Card>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Investment portfolio" bodyClassName="p-0">
            {data.instruments.length === 0 ? (
              <EmptyState title="No treasury instruments placed" />
            ) : (
              <Table caption="Treasury portfolio">
                <thead>
                  <tr>
                    <Th>Code</Th>
                    <Th>Instrument & Institution</Th>
                    <Th align="right">Principal</Th>
                    <Th align="right">Yield %</Th>
                    <Th align="right">Accrued</Th>
                    <Th>Status</Th>
                    {canManage && <Th><span className="sr-only">Actions</span></Th>}
                  </tr>
                </thead>
                <tbody>
                  {data.instruments.map((inst) => (
                    <tr key={inst.id} className="align-top">
                      <Td><IdText>{inst.code}</IdText></Td>
                      <Td className="font-medium">
                        {inst.name}
                        <div className="text-xs font-normal text-muted">
                          {inst.institution} · {humanize(inst.instrumentType)}
                          {inst.maturityDate && ` · Matures ${formatDate(inst.maturityDate, loc)}`}
                        </div>
                      </Td>
                      <Td align="right" className="tabular-nums font-medium">{formatMoney(inst.principalMinor, loc)}</Td>
                      <Td align="right" className="tabular-nums">{(inst.annualYieldBps / 100).toFixed(2)}%</Td>
                      <Td align="right" className="tabular-nums text-spruce-700">{formatMoney(inst.accruedYieldMinor, loc)}</Td>
                      <Td><StatusBadge status={inst.status} kind="treasury" /></Td>
                      {canManage && (
                        <Td>
                          {inst.status !== "REDEEMED" && (
                            <details>
                              <summary className="cursor-pointer text-sm text-spruce-700">Manage</summary>
                              <div className="mt-2 w-56 space-y-3">
                                <ActionForm action={recordYieldCreditAction.bind(null, inst.id)} resetOnSuccess className="space-y-2">
                                  <TextField name="amount" label={`Credit yield (${loc.currency})`} required />
                                  <TextField name="notes" label="Note" />
                                  <SubmitButton size="sm">Record yield</SubmitButton>
                                </ActionForm>
                                <ActionButton action={redeemInstrumentAction.bind(null, inst.id)} variant="secondary" confirmMessage="Redeem full principal and accrued yield?">
                                  Redeem instrument
                                </ActionButton>
                              </div>
                            </details>
                          )}
                        </Td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="Treasury ledger (append-only)" bodyClassName="p-0">
            <Table caption="Treasury transactions">
              <thead><tr><Th>When</Th><Th>Instrument</Th><Th>Type</Th><Th align="right">Amount</Th><Th>Notes</Th></tr></thead>
              <tbody>
                {data.transactions.map((t) => (
                  <tr key={t.id}>
                    <Td className="whitespace-nowrap text-xs">{formatDateTime(t.createdAt, loc)}</Td>
                    <Td><IdText>{t.instrument.code}</IdText> · {t.instrument.name}</Td>
                    <Td><Pill>{humanize(t.type)}</Pill></Td>
                    <Td align="right" className="font-medium tabular-nums">{formatMoney(t.amountMinor, loc)}</Td>
                    <Td className="text-xs text-ink-soft">{t.notes ?? "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>

        {canManage && (
          <Card title="Place new treasury investment">
            <ActionForm action={createTreasuryInstrumentAction} resetOnSuccess className="space-y-3">
              <TextField name="name" label="Instrument title" required />
              <SelectField name="instrumentType" label="Type" options={TYPES} required />
              <TextField name="institution" label="Bank / AMC / Issuer" required />
              <div className="grid grid-cols-2 gap-2">
                <TextField name="principal" label={`Principal (${loc.currency})`} required />
                <TextField name="annualYieldPct" type="number" step="0.01" label="Annual yield %" required />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <TextField name="startDate" type="date" label="Start date" defaultValue={new Date().toISOString().slice(0, 10)} required />
                <TextField name="maturityDate" type="date" label="Maturity date" />
              </div>
              <SubmitButton>Place investment</SubmitButton>
            </ActionForm>
          </Card>
        )}
      </div>
    </>
  );
}
