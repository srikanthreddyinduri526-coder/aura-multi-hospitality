import { requireStaff } from "@/server/actor";
import { getReceipt } from "@/server/services/billing";
import { getLocale, getSettings } from "@/server/settings";
import { load } from "@/server/page";
import { Notice, PageHeader } from "@/components/ui";
import { PrintButton } from "@/components/forms";
import { ReceiptView } from "@/components/billing-view";

export const metadata = { title: "Receipt" };

export default async function ReceiptPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const actor = await requireStaff("billing.view");
  const { id } = await params;
  const recorded = (await searchParams).recorded === "1";
  const { p, receivedBy } = await load(() => getReceipt(actor, id));
  const [loc, hospital] = await Promise.all([getLocale(), getSettings()]);
  return (
    <>
      <PageHeader back={{ href: `/staff/billing/invoices/${p.invoiceId}`, label: "Invoice" }} eyebrow={p.receiptNumber} title="Payment receipt" actions={<PrintButton label="Print receipt" />} />
      {recorded && (
        <div className="no-print mb-4">
          <Notice tone="success" title="Payment recorded">
            Receipt {p.receiptNumber} is ready to print. Use the Invoice link above to return to the balance.
          </Notice>
        </div>
      )}
      <ReceiptView p={p} receivedBy={receivedBy} hospital={hospital} loc={loc} />
    </>
  );
}
