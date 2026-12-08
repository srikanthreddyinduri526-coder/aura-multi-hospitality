import Link from "next/link";
import { requirePatient } from "@/server/actor";
import { getReceipt } from "@/server/services/billing";
import { getLocale, getSettings } from "@/server/settings";
import { load } from "@/server/page";
import { PrintButton } from "@/components/forms";
import { ReceiptView } from "@/components/billing-view";

export const metadata = { title: "Receipt" };

export default async function PatientReceipt({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePatient();
  const { id } = await params;
  const { p, receivedBy } = await load(() => getReceipt(actor, id), "/patient/sign-in");
  const [loc, hospital] = await Promise.all([getLocale(), getSettings()]);
  return (
    <>
      <div className="no-print mb-4 flex items-center justify-between">
        <Link href="/patient/bills" className="text-sm text-spruce-700 hover:underline">← Bills</Link>
        <PrintButton label="Print receipt" />
      </div>
      <ReceiptView p={p} receivedBy={receivedBy} hospital={hospital} loc={loc} />
    </>
  );
}
