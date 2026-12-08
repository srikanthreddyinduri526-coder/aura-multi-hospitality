import Link from "next/link";
import { AlertOctagon, BedDouble, Hourglass } from "lucide-react";
import { ageFrom, formatDateTime, sexShort, type HospitalLocale } from "@/lib/format";
import { Pill } from "./ui";

type Banner = {
  id: string;
  mrn: string;
  firstName: string;
  lastName: string;
  dateOfBirth: Date;
  sex: string;
  phone?: string;
  allergies?: { substance: string; severity: string }[] | false;
  admissions: { id: string; number: string; admittedAt: Date; attending: { displayName: string }; bedAssignments: { bed: { label: string; room: { name: string; ward: { name: string } } } }[] }[];
  visits: { id: string; number: string; status: string; arrivedAt: Date; clinician: { displayName: string } | null }[];
};

/** Patient identity strip shown on every patient-specific screen: name + MRN always visible. */
export function PatientBanner({ p, loc, chartLink }: { p: Banner; loc: HospitalLocale; chartLink?: boolean }) {
  const adm = p.admissions[0];
  const bed = adm?.bedAssignments[0]?.bed;
  const visit = p.visits[0];
  return (
    <section aria-label="Patient" className="sticky top-14 z-20 -mx-4 mb-5 border-y border-line bg-white/95 px-4 py-2.5 backdrop-blur lg:-mx-6 lg:px-6 print:static print:mx-0 print:border-0 print:px-0">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
        <div className="min-w-0">
          <p className="text-base font-semibold leading-tight">
            {chartLink ? <Link href={`/staff/chart/${p.id}`} className="hover:underline">{p.lastName.toUpperCase()}, {p.firstName}</Link> : <>{p.lastName.toUpperCase()}, {p.firstName}</>}
          </p>
          <p className="text-xs text-ink-soft">
            <span className="id-mono font-semibold text-ink">{p.mrn}</span> · {ageFrom(p.dateOfBirth)} y · {sexShort(p.sex)} · DOB {new Date(p.dateOfBirth).toISOString().slice(0, 10)}
            {p.phone && <> · {p.phone}</>}
          </p>
        </div>
        {p.allergies !== undefined && p.allergies !== false && (
          p.allergies.length ? (
            <Pill tone="critical" icon={AlertOctagon}>
              Allergies: {p.allergies.map((a) => a.substance).join(", ")}
            </Pill>
          ) : (
            <Pill tone="muted">No known allergies recorded</Pill>
          )
        )}
        {adm && (
          <Pill tone="progress" icon={BedDouble}>
            {adm.number} · {bed ? `${bed.room.ward.name} / ${bed.label}` : "No bed"} · {adm.attending.displayName} · since {formatDateTime(adm.admittedAt, loc)}
          </Pill>
        )}
        {visit && (
          <Pill tone="attention" icon={Hourglass}>
            {visit.number} · {visit.status === "WAITING" ? "Waiting" : "In consultation"} · {visit.clinician?.displayName ?? "Unassigned"}
          </Pill>
        )}
      </div>
    </section>
  );
}
