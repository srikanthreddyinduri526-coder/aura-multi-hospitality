import { currentPatient, currentStaff, asAuditActor, can } from "@/server/actor";
import { audit } from "@/server/audit";
import { DomainError } from "@/server/errors";
import { staffMfaRequired } from "@/server/env";
import { getDocumentForPatient, getDocumentForStaff, readDocumentFile } from "@/server/services/documents";

/**
 * Serves an uploaded document file from private storage.
 * Staff: chart access in scope. Patients: their own PUBLISHED documents only.
 * Everything else is a 404 so document ids reveal nothing.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notFound = () => new Response("Not found", { status: 404, headers: { "Cache-Control": "no-store" } });
  try {
    const staff = await currentStaff();
    let doc;
    let actor;
    if (staff) {
      if ((staffMfaRequired() && !staff.mfaEnabled) || !can(staff, "chart.view")) return notFound();
      doc = (await getDocumentForStaff(staff, id)).doc;
      actor = staff;
    } else {
      const patient = await currentPatient();
      if (!patient) return new Response("Sign in required", { status: 401, headers: { "Cache-Control": "no-store" } });
      doc = (await getDocumentForPatient(patient, id)).doc;
      actor = patient;
    }
    // Files are served only after a clean malware scan.
    if (!doc.fileKey || !doc.mimeType || doc.scanStatus !== "CLEAN") return notFound();
    const bytes = await readDocumentFile(doc);
    await audit({ actor: asAuditActor(actor), action: "document.download", entityType: "PatientDocument", entityId: doc.id, patientId: doc.patientId });
    const safeName = (doc.fileName ?? "document").replace(/[^\w.\- ]+/g, "_").slice(0, 100);
    return new Response(new Uint8Array(bytes), {
      headers: {
        "Content-Type": doc.mimeType,
        "Content-Length": String(bytes.length),
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  } catch (err) {
    if (err instanceof DomainError) return notFound();
    throw err;
  }
}
