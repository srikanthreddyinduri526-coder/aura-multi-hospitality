import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { listDuplicateFlags } from "@/server/services/patients";
import { load } from "@/server/page";
import { formatCalendarDate } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, Table, Td, Th } from "@/components/ui";
import { ActionButton } from "@/components/forms";
import { resolveDuplicateAction } from "../../../actions/front";

export const metadata = { title: "Duplicate records" };

export default async function Duplicates() {
  const actor = await requireStaff("patient.duplicates");
  const flags = await load(() => listDuplicateFlags(actor));
  return (
    <>
      <PageHeader title="Possible duplicate patients" subtitle="Flagged automatically at registration. Confirming a duplicate records the decision; records are merged manually by medical records staff." />
      <Card bodyClassName="p-0">
        {flags.length === 0 ? <EmptyState title="No open duplicate flags" /> : (
          <Table caption="Possible duplicates">
            <thead><tr><Th>New record</Th><Th>Similar to</Th><Th>Why flagged</Th><Th><span className="sr-only">Decision</span></Th></tr></thead>
            <tbody>
              {flags.map((f) => (
                <tr key={f.id}>
                  {[f.patient, f.candidate].map((p) => (
                    <Td key={p.id}>
                      <Link className="font-medium hover:underline" href={`/staff/patients/${p.id}`}>{p.lastName.toUpperCase()}, {p.firstName}</Link>
                      <div className="text-xs text-ink-soft"><IdText>{p.mrn}</IdText> · DOB {formatCalendarDate(p.dateOfBirth)} · {p.phone}</div>
                    </Td>
                  ))}
                  <Td className="text-ink-soft">{f.reason}</Td>
                  <Td className="whitespace-nowrap text-right">
                    <span className="inline-flex gap-1.5">
                      <ActionButton action={resolveDuplicateAction.bind(null, f.id, "NOT_DUPLICATE")}>Not a duplicate</ActionButton>
                      <ActionButton variant="danger" action={resolveDuplicateAction.bind(null, f.id, "CONFIRMED_DUPLICATE")}>Confirm duplicate</ActionButton>
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
