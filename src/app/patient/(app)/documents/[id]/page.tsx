import Link from "next/link";
import { requirePatient } from "@/server/actor";
import { getDocumentForPatient } from "@/server/services/documents";
import { getLocale, getSettings } from "@/server/settings";
import { load } from "@/server/page";
import { PrintButton } from "@/components/forms";
import { DocumentView } from "@/components/document-view";

export const metadata = { title: "Document" };

export default async function PatientDocument({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePatient();
  const { id } = await params;
  const { doc, names } = await load(() => getDocumentForPatient(actor, id), "/patient/sign-in");
  const [loc, hospital] = await Promise.all([getLocale(), getSettings()]);
  const fileHref = doc.fileKey && doc.scanStatus === "CLEAN" ? `/api/documents/${doc.id}/file` : undefined;
  return (
    <>
      <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
        <Link href="/patient/documents" className="text-sm text-spruce-700 hover:underline">← Documents</Link>
        <div className="flex gap-2">
          {fileHref && <a href={fileHref} className="rounded-md border border-line-strong bg-white px-3 py-1.5 text-sm font-medium hover:bg-stone-50">Download attachment</a>}
          <PrintButton label="Print or save as PDF" />
        </div>
      </div>
      <DocumentView doc={doc} names={names} hospital={hospital} loc={loc} fileHref={fileHref} />
    </>
  );
}
