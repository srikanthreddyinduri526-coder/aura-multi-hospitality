import { requireStaff } from "@/server/actor";
import { getRadiologyOrder } from "@/server/services/radiology";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { ageFrom, formatDateTime, humanize, sexShort } from "@/lib/format";
import { Card, DL, IdText, PageHeader, Pill, StatusBadge } from "@/components/ui";
import { ActionButton, ActionForm, SubmitButton, TextAreaField, TextField } from "@/components/forms";
import { enterRadiologyReportAction, markImagingDoneAction, scheduleRadiologyAction, verifyRadiologyReportAction } from "../../../actions/operations";

export const metadata = { title: "Radiology order" };

export default async function RadiologyOrderPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("radiology.work");
  const { id } = await params;
  const [{ order, names }, loc] = await Promise.all([load(() => getRadiologyOrder(actor, id)), getLocale()]);
  const canVerify = actor.perms.has("radiology.verify");

  return (
    <>
      <PageHeader
        back={{ href: "/staff/radiology", label: "Radiology worklist" }}
        eyebrow={<IdText>{order.number}</IdText>}
        title={order.modality.name}
        subtitle={`${order.patient.lastName.toUpperCase()}, ${order.patient.firstName} (${order.patient.mrn}) · ${ageFrom(order.patient.dateOfBirth)}y ${sexShort(order.patient.sex)}`}
        actions={
          <>
            <StatusBadge status={order.status} kind="rad" />
            <StatusBadge status={order.priority} kind="prio" />
            {order.contrastRequired && <Pill tone="attention">Contrast study</Pill>}
          </>
        }
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Order & scan timeline">
          <DL
            cols={2}
            items={[
              ["Modality", `${humanize(order.modality.modalityType)} (${order.modality.code})`],
              ["Body region", order.modality.bodyPart],
              ["Encounter", order.admission?.number ?? order.visit?.number ?? "—"],
              ["Ordered by", names[order.orderedById] ?? "—"],
              ["Ordered at", formatDateTime(order.orderedAt, loc)],
              ["Scheduled for", order.scheduledFor ? formatDateTime(order.scheduledFor, loc) : "—"],
              ["Performed by", order.performedById ? names[order.performedById] : "—"],
              ["Verified by", order.verifiedById ? names[order.verifiedById] : "—"],
            ]}
          />
          {order.clinicalInfo && (
            <div className="mt-4 border-t border-line pt-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Clinical indication</p>
              <p className="mt-1">{order.clinicalInfo}</p>
            </div>
          )}
          {order.findings && (
            <div className="mt-4 border-t border-line pt-3 text-sm">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Findings</p>
              <p className="mt-1 whitespace-pre-wrap">{order.findings}</p>
              <p className="mt-3 text-xs font-semibold uppercase tracking-wide text-muted">Impression</p>
              <p className="mt-1 font-medium whitespace-pre-wrap">{order.impression}</p>
            </div>
          )}
        </Card>

        <div className="space-y-4">
          {order.status === "ORDERED" && (
            <Card title="1. Schedule imaging slot">
              <ActionForm action={scheduleRadiologyAction.bind(null, order.id)} className="flex flex-wrap items-end gap-3">
                <TextField name="scheduledFor" type="datetime-local" label="Scheduled date & time" required wrapperClassName="flex-1 min-w-52" />
                <SubmitButton>Schedule scan</SubmitButton>
              </ActionForm>
            </Card>
          )}

          {(order.status === "ORDERED" || order.status === "SCHEDULED") && (
            <Card title="2. Acquire & complete imaging">
              <ActionButton action={markImagingDoneAction.bind(null, order.id)} variant="primary" size="md">
                Mark imaging scan completed
              </ActionButton>
            </Card>
          )}

          {(order.status === "IMAGING_DONE" || order.status === "REPORTED") && (
            <Card title="3. Enter radiology findings & impression">
              <ActionForm action={enterRadiologyReportAction.bind(null, order.id)} className="space-y-3">
                <TextAreaField name="findings" label="Findings" rows={4} defaultValue={order.findings ?? ""} required />
                <TextAreaField name="impression" label="Impression" rows={2} defaultValue={order.impression ?? ""} required />
                <SubmitButton>{order.status === "REPORTED" ? "Update report" : "Save report"}</SubmitButton>
              </ActionForm>
            </Card>
          )}

          {order.status === "REPORTED" && canVerify && (
            <Card title="4. Verify & release report">
              <div className="flex flex-wrap gap-2">
                <ActionButton action={verifyRadiologyReportAction.bind(null, order.id, true)} variant="primary" size="md">
                  Verify & publish to patient portal
                </ActionButton>
                <ActionButton action={verifyRadiologyReportAction.bind(null, order.id, false)} variant="secondary" size="md">
                  Verify (internal chart only)
                </ActionButton>
              </div>
            </Card>
          )}
        </div>
      </div>
    </>
  );
}
