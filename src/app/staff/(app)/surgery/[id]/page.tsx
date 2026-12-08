import Link from "next/link";
import { requireStaff } from "@/server/actor";
import { getSurgicalCase } from "@/server/services/surgery";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime } from "@/lib/format";
import { Card, DL, IdText, PageHeader, Pill, StatusBadge } from "@/components/ui";
import { ActionForm, CheckboxField, SelectField, SubmitButton, TextAreaField } from "@/components/forms";
import { recordAnesthesiaAction, transitionSurgeryAction } from "../../../actions/operations";

export const metadata = { title: "Surgical case" };

export default async function SurgicalCasePage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff(["surgery.view", "surgery.manage", "anesthesia.manage"]);
  const { id } = await params;
  const [c, loc] = await Promise.all([load(() => getSurgicalCase(actor, id)), getLocale()]);
  const canAnesthesia = actor.perms.has("anesthesia.manage");
  const canSurgery = actor.perms.has("surgery.manage") || actor.perms.has("anesthesia.manage");

  const nextOpts: Record<string, { value: string; label: string }[]> = {
    SCHEDULED: [{ value: "PRE_OP", label: "Move to Pre-op" }, { value: "CANCELLED", label: "Cancel case" }],
    PRE_OP: [{ value: "IN_SURGERY", label: "Start surgery (WHO checklist required)" }, { value: "CANCELLED", label: "Cancel case" }],
    IN_SURGERY: [{ value: "RECOVERY", label: "Move to post-op recovery" }, { value: "COMPLETED", label: "Complete surgery" }],
    RECOVERY: [{ value: "COMPLETED", label: "Complete & discharge from OT" }],
  };
  const transitions = nextOpts[c.status] ?? [];

  return (
    <>
      <PageHeader
        back={{ href: "/staff/surgery", label: "Surgery & OT" }}
        eyebrow={<IdText>{c.number}</IdText>}
        title={c.procedureName}
        subtitle={`${c.patient.lastName.toUpperCase()}, ${c.patient.firstName} (${c.patient.mrn}) · ${c.theatre.name}`}
        actions={
          <>
            <StatusBadge status={c.status} kind="surg" />
            <StatusBadge status={c.priority} kind="prio" />
            {actor.perms.has("chart.view") && (
              <Link href={`/staff/chart/${c.patient.id}`} className="text-sm font-medium text-spruce-700 hover:underline">
                Open patient chart
              </Link>
            )}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Case details" actions={c.whoChecklistDone ? <Pill tone="success">WHO checklist complete</Pill> : <Pill tone="attention">WHO checklist pending</Pill>}>
          <DL
            cols={2}
            items={[
              ["Theatre", `${c.theatre.name} (${c.theatre.code})`],
              ["Specialty", c.specialty],
              ["Lead surgeon", c.leadSurgeon.displayName],
              ["Anesthetist", c.anesthetist?.displayName ?? "Unassigned"],
              ["Scheduled", `${formatDateTime(c.scheduledStart, loc)} – ${formatDateTime(c.scheduledEnd, loc)}`],
              ["Blood group", c.patient.bloodGroup ?? "Unknown"],
              ["ASA Grade", c.asaGrade ?? "Pending evaluation"],
              ["Anesthesia type", c.anesthesiaType ?? "Pending evaluation"],
            ]}
          />
          {c.preOpNotes && (
            <div className="mt-4 border-t border-line pt-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Pre-op notes</p>
              <p className="mt-1 whitespace-pre-wrap">{c.preOpNotes}</p>
            </div>
          )}
          {c.anesthesiaNotes && (
            <div className="mt-3 border-t border-line pt-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Anesthesia record</p>
              <p className="mt-1 whitespace-pre-wrap">{c.anesthesiaNotes}</p>
            </div>
          )}
          {c.operativeNotes && (
            <div className="mt-3 border-t border-line pt-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Operative notes</p>
              <p className="mt-1 whitespace-pre-wrap">{c.operativeNotes}</p>
            </div>
          )}
          {c.postOpOrders && (
            <div className="mt-3 border-t border-line pt-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Post-op orders</p>
              <p className="mt-1 whitespace-pre-wrap">{c.postOpOrders}</p>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          {canAnesthesia && c.status !== "CANCELLED" && (
            <Card title="Pre-anesthesia & critical care evaluation">
              <ActionForm action={recordAnesthesiaAction.bind(null, c.id)} className="space-y-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <SelectField
                    name="asaGrade"
                    label="ASA physical status"
                    defaultValue={c.asaGrade ?? "ASA II"}
                    options={["ASA I", "ASA II", "ASA III", "ASA IV", "ASA V", "ASA IE", "ASA IIE", "ASA IIIE"].map((v) => ({ value: v, label: v }))}
                    required
                  />
                  <SelectField
                    name="anesthesiaType"
                    label="Anesthesia plan"
                    defaultValue={c.anesthesiaType ?? "General Anesthesia"}
                    options={["General Anesthesia", "Spinal Anesthesia", "Epidural", "Regional Block", "MAC / Sedation"].map((v) => ({ value: v, label: v }))}
                    required
                  />
                </div>
                <TextAreaField
                  name="anesthesiaNotes"
                  label="Airway, NPO status & intra-op monitoring notes"
                  rows={3}
                  defaultValue={c.anesthesiaNotes ?? ""}
                  required
                />
                <CheckboxField name="whoChecklistDone" label="WHO Surgical Safety Checklist sign-in verified" defaultChecked={c.whoChecklistDone} />
                <SubmitButton>Save anesthesia record</SubmitButton>
              </ActionForm>
            </Card>
          )}

          {canSurgery && transitions.length > 0 && (
            <Card title="Advance surgical workflow">
              <ActionForm action={transitionSurgeryAction.bind(null, c.id)} className="space-y-3">
                <SelectField name="nextStatus" label="Next stage" options={transitions} required />
                <CheckboxField name="whoChecklistDone" label="Confirm WHO Surgical Safety Checklist complete" defaultChecked={c.whoChecklistDone} />
                <TextAreaField name="operativeNotes" label="Operative notes (for in-surgery / completion)" rows={3} defaultValue={c.operativeNotes ?? ""} />
                <TextAreaField name="postOpOrders" label="Post-op orders" rows={2} defaultValue={c.postOpOrders ?? ""} />
                <TextAreaField name="cancelReason" label="Cancellation reason (if cancelling)" rows={2} />
                <SubmitButton>Update surgical stage</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
