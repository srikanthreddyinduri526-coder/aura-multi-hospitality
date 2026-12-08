import Link from "next/link";
import clsx from "clsx";
import { BedDouble, CircleDashed, Wrench } from "lucide-react";
import { requireStaff } from "@/server/actor";
import { getBedBoard } from "@/server/services/inpatient";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { ageFrom, formatDate, sexShort } from "@/lib/format";
import { Card, PageHeader, Pill } from "@/components/ui";
import { ReasonForm } from "@/components/staff-forms";
import { ActionButton } from "@/components/forms";
import { bedServiceAction } from "../../actions/front";

export const metadata = { title: "Bed board" };

export default async function Beds({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff("bed.view");
  const sp = await searchParams;
  const show = one(sp.show);
  const [wards, loc] = await Promise.all([load(() => getBedBoard(actor)), getLocale()]);
  const all = wards.flatMap((w) => w.rooms.flatMap((r) => r.beds));
  const occupied = all.filter((b) => b.assignments.length).length;
  const oos = all.filter((b) => b.outOfService).length;
  const canAdmit = actor.perms.has("admission.admit");
  const canConfig = actor.perms.has("admin.config");
  return (
    <>
      <PageHeader
        title="Bed board"
        subtitle={`${all.length} beds · ${occupied} occupied · ${all.length - occupied - oos} available · ${oos} out of service`}
        actions={
          <div className="flex gap-2 text-xs">
            <Pill tone="success" icon={CircleDashed}>Available</Pill>
            <Pill tone="progress" icon={BedDouble}>Occupied</Pill>
            <Pill tone="neutral" icon={Wrench}>Out of service</Pill>
          </div>
        }
      />
      <div className="space-y-4">
        {wards.map((w) => (
          <Card key={w.id} title={w.name} description={w.dailyItem ? `${w.dailyItem.name}` : undefined}>
            <div className="space-y-3">
              {w.rooms.map((r) => (
                <div key={r.id}>
                  <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">Room {r.name}</p>
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {r.beds
                      .filter((b) => show !== "available" || (!b.outOfService && !b.assignments.length))
                      .map((b) => {
                        const a = b.assignments[0]?.admission;
                        const state = b.outOfService ? "oos" : a ? "occ" : "free";
                        return (
                          <li
                            key={b.id}
                            className={clsx(
                              "rounded-md border p-2.5 text-sm",
                              state === "free" && "border-spruce-200 bg-spruce-50/60",
                              state === "occ" && "border-plum-200 bg-white",
                              state === "oos" && "border-line bg-stone-100 text-ink-soft",
                            )}
                          >
                            <div className="flex items-center justify-between">
                              <span className="font-semibold">{b.label}</span>
                              {state === "free" && <Pill tone="success" icon={CircleDashed}>Available</Pill>}
                              {state === "occ" && <Pill tone="progress" icon={BedDouble}>Occupied</Pill>}
                              {state === "oos" && <Pill tone="neutral" icon={Wrench}>Out of service</Pill>}
                            </div>
                            {a && (
                              <div className="mt-1.5">
                                <Link href={`/staff/inpatients/${a.id}`} className="font-medium hover:underline">{a.patient.lastName.toUpperCase()}, {a.patient.firstName}</Link>
                                <p className="text-xs text-ink-soft"><span className="id-mono">{a.patient.mrn}</span> · {ageFrom(a.patient.dateOfBirth)} {sexShort(a.patient.sex)} · since {formatDate(a.admittedAt, loc)}</p>
                                <p className="text-xs text-ink-soft">{a.attending.displayName}</p>
                              </div>
                            )}
                            {state === "oos" && <p className="mt-1 text-xs">{b.outOfServiceReason}</p>}
                            {state === "free" && canAdmit && (
                              <Link href={`/staff/patients?admitBed=${b.id}`} className="mt-1.5 inline-block text-xs font-medium text-spruce-700 hover:underline">Admit a patient here</Link>
                            )}
                            {canConfig && state === "free" && (
                              <details className="mt-1 text-xs">
                                <summary className="cursor-pointer text-muted">Take out of service</summary>
                                <ReasonForm action={bedServiceAction.bind(null, b.id, true)} submit="Mark out of service" label="Reason" variant="secondary" />
                              </details>
                            )}
                            {canConfig && state === "oos" && (
                              <div className="mt-1.5"><ActionButton action={bedServiceAction.bind(null, b.id, false)}>Return to service</ActionButton></div>
                            )}
                          </li>
                        );
                      })}
                  </ul>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
