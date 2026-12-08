import { requireStaff } from "@/server/actor";
import { getDocumentForStaff } from "@/server/services/documents";
import { getLocale, getSettings } from "@/server/settings";
import { load } from "@/server/page";
import { formatDateTime } from "@/lib/format";
import { Card, Notice, PageHeader, StatusBadge } from "@/components/ui";
import { ActionButton, PrintButton } from "@/components/forms";
import { ReasonForm } from "@/components/staff-forms";
import { DocumentView } from "@/components/document-view";
import { publishDocumentAction, retryScanAction, withdrawDocumentAction } from "../../../actions/clinical";

export const metadata = { title: "Document" };

export default async function StaffDocument({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requireStaff("chart.view");
  const { id } = await params;
  const { doc, names } = await load(() => getDocumentForStaff(actor, id));
  const [loc, hospital] = await Promise.all([getLocale(), getSettings()]);
  const canPublish = actor.perms.has("document.publish");
  const fileReleased = !!doc.fileKey && doc.scanStatus === "CLEAN";
  const scanBlocked = !!doc.fileKey && doc.scanStatus !== "CLEAN";
  const ctx = doc.visitId ? `visit:${doc.visitId}` : doc.admissionId ? `adm:${doc.admissionId}` : "";
  return (
    <>
      <PageHeader
        back={{ href: `/staff/chart/${doc.patientId}?tab=documents${ctx ? `&ctx=${ctx}` : ""}`, label: "Chart" }}
        eyebrow={`${doc.patient.mrn} · ${doc.patient.lastName.toUpperCase()}, ${doc.patient.firstName}`}
        title={doc.title}
        actions={
          <>
            <StatusBadge status={doc.status} kind="doc" />
            {doc.status === "DRAFT" && canPublish && !scanBlocked && (
              <ActionButton action={publishDocumentAction.bind(null, doc.id)} variant="primary" size="md" confirmMessage="Publish this document? The patient will be able to see and download it.">
                Publish to patient
              </ActionButton>
            )}
            <PrintButton />
          </>
        }
      />
      <div className="no-print mb-4 space-y-3">
        {doc.status === "DRAFT" && <Notice tone="attention" title="Not yet visible to the patient">Check the wording below, then publish. Clinical shorthand should be rewritten in plain language.</Notice>}
        {doc.status === "PUBLISHED" && <Notice tone="success">Shared with the patient on {formatDateTime(doc.publishedAt, loc)}.</Notice>}
        {doc.status === "WITHDRAWN" && <Notice tone="critical" title="Withdrawn">{doc.withdrawReason} — {formatDateTime(doc.withdrawnAt, loc)}</Notice>}
        {doc.scanStatus === "PENDING" && (
          <Notice tone="attention" title="Attachment in quarantine">
            The file is waiting for the malware scan{doc.scanAttempts > 0 ? ` (attempt ${doc.scanAttempts} failed: ${doc.scanError ?? "scanner unavailable"}; retrying automatically)` : ""}. It cannot be downloaded or published until it scans clean.
          </Notice>
        )}
        {doc.scanStatus === "FAILED" && (
          <Notice tone="critical" title="Malware scan could not be completed">
            The scanner was unavailable after {doc.scanAttempts} attempts ({doc.scanError ?? "unknown error"}). The file stays quarantined until a scan succeeds.
          </Notice>
        )}
        {doc.scanStatus === "INFECTED" && (
          <Notice tone="critical" title="Malware detected — file quarantined">
            The scanner reported {doc.scanSignature ?? "a threat"}. The file will never be served. Discard this draft and ask for a clean copy.
          </Notice>
        )}
        {canPublish && (doc.scanStatus === "FAILED" || (doc.scanStatus === "PENDING" && doc.scanAttempts > 0)) && (
          <ActionButton action={retryScanAction.bind(null, doc.id)} variant="secondary" size="md">
            Retry scan now
          </ActionButton>
        )}
      </div>
      <DocumentView doc={doc} names={names} hospital={hospital} loc={loc} fileHref={fileReleased ? `/api/documents/${doc.id}/file` : undefined} />
      {canPublish && doc.status !== "WITHDRAWN" && (
        <div className="no-print mx-auto mt-4 max-w-3xl">
          <Card title={doc.status === "PUBLISHED" ? "Withdraw from patient portal" : "Discard draft"}>
            <ReasonForm action={withdrawDocumentAction.bind(null, doc.id)} submit={doc.status === "PUBLISHED" ? "Withdraw" : "Discard"} confirmMessage="Withdraw this document?" />
          </Card>
        </div>
      )}
    </>
  );
}
