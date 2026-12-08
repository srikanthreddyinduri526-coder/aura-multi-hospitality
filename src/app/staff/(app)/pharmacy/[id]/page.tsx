import { AlertOctagon } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { getPrescriptionForDispensing } from "@/server/services/pharmacy";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { ageFrom, formatCalendarDate, formatDateTime, humanize, sexShort } from "@/lib/format";
import { Card, IdText, Notice, PageHeader, Pill, StatusBadge, Table, Td, Th } from "@/components/ui";
import { DispenseForm } from "@/components/staff-forms";
import { dispenseAction } from "../../../actions/departments";

export const metadata = { title: "Dispense" };

export default async function DispensePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("pharmacy.dispense");
  const { id } = await params;
  const { rx, names } = await load(() => getPrescriptionForDispensing(actor, id));
  const loc = await getLocale();
  const open = rx.status === "ACTIVE" || rx.status === "PARTIALLY_DISPENSED";
  const lines = rx.items.flatMap((it) => it.dispenseLines.map((l) => ({ ...l, item: it })));
  return (
    <>
      <PageHeader
        back={{ href: "/staff/pharmacy", label: "Prescriptions" }}
        eyebrow={rx.number}
        title={`${rx.patient.lastName.toUpperCase()}, ${rx.patient.firstName}`}
        subtitle={`Prescribed by ${names[rx.prescriberId] ?? "—"} · ${formatDateTime(rx.createdAt, loc)}`}
        actions={<StatusBadge status={rx.status} kind="rx" />}
      />
      <section aria-label="Patient" className="mb-4 flex flex-wrap items-center gap-3 rounded-md border border-line bg-white px-4 py-2.5">
        <span className="text-sm"><IdText>{rx.patient.mrn}</IdText> · {ageFrom(rx.patient.dateOfBirth)} y · {sexShort(rx.patient.sex)}</span>
        {rx.patient.allergies.length ? (
          <Pill tone="critical" icon={AlertOctagon}>Allergies: {rx.patient.allergies.map((a) => `${a.substance} (${humanize(a.severity)})`).join(", ")}</Pill>
        ) : (
          <Pill tone="muted">No known allergies recorded</Pill>
        )}
      </section>
      {rx.notes && <div className="mb-4"><Notice title="Prescriber's note">{rx.notes}</Notice></div>}
      <div className="space-y-4">
        <Card title="Prescribed items" bodyClassName="p-0">
          <Table caption="Prescribed items">
            <thead><tr><Th>Medicine</Th><Th>Directions</Th><Th align="right">Prescribed</Th><Th align="right">Dispensed</Th></tr></thead>
            <tbody>
              {rx.items.map((it) => (
                <tr key={it.id}>
                  <Td className="font-medium">{it.medicine.name} {it.medicine.strength} <span className="text-xs text-muted">{it.medicine.form}</span></Td>
                  <Td>{it.dose} · {it.route} · {it.frequency} · {it.durationDays} days{it.instructions && <div className="text-xs text-ink-soft">{it.instructions}</div>}</Td>
                  <Td align="right" className="tabular-nums">{it.quantityPrescribed} {it.medicine.unit}</Td>
                  <Td align="right" className="tabular-nums">{it.quantityDispensed}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
        </Card>
        {open ? (
          <Card title="Dispense">
            <DispenseForm
              action={dispenseAction.bind(null, rx.id)}
              items={rx.items.map((it) => ({
                id: it.id,
                label: `${it.medicine.name} ${it.medicine.strength}`,
                remaining: it.quantityPrescribed - it.quantityDispensed,
                unit: it.medicine.unit,
                batches: it.medicine.batches.map((b) => ({ id: b.id, label: `${b.batchNo} · exp ${formatCalendarDate(b.expiryDate)} · ${b.quantityOnHand} on hand`, available: b.quantityOnHand })),
              }))}
            />
          </Card>
        ) : rx.status === "CANCELLED" ? (
          <Notice title="Cancelled">{rx.cancelReason}</Notice>
        ) : null}
        <Card title="Dispensing history" bodyClassName="p-0">
          {lines.length === 0 ? <p className="p-4 text-sm text-ink-soft">Nothing dispensed yet.</p> : (
            <Table caption="Dispensing history">
              <thead><tr><Th>When</Th><Th>Medicine</Th><Th>Batch</Th><Th align="right">Qty</Th><Th>By</Th></tr></thead>
              <tbody>
                {lines.map((l) => (
                  <tr key={l.id}>
                    <Td>{formatDateTime(l.dispense.createdAt, loc)}</Td>
                    <Td>{l.item.medicine.name} {l.item.medicine.strength}</Td>
                    <Td><IdText>{l.batch.batchNo}</IdText></Td>
                    <Td align="right" className="tabular-nums">{l.quantity}</Td>
                    <Td>{names[l.dispense.dispensedById] ?? "—"}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </Card>
      </div>
    </>
  );
}
