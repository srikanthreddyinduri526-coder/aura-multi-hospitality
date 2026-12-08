import Link from "next/link";
import { requirePatient } from "@/server/actor";
import { getInvoiceForPatient } from "@/server/services/billing";
import { getLocale, getSettings } from "@/server/settings";
import { load } from "@/server/page";
import { PrintButton } from "@/components/forms";
import { InvoiceView } from "@/components/billing-view";

export const metadata = { title: "Invoice" };

export default async function PatientInvoice({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePatient();
  const { id } = await params;
  const inv = await load(() => getInvoiceForPatient(actor, id), "/patient/sign-in");
  const [loc, hospital] = await Promise.all([getLocale(), getSettings()]);
  return (
    <>
      <div className="no-print mb-4 flex items-center justify-between">
        <Link href="/patient/bills" className="text-sm text-spruce-700 hover:underline">← Bills</Link>
        <PrintButton label="Print or save as PDF" />
      </div>
      <InvoiceView inv={inv} hospital={hospital} loc={loc} receiptHref={(pid) => `/patient/bills/receipts/${pid}`} />
    </>
  );
}
