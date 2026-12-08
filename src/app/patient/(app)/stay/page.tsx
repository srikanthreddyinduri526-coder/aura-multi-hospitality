import { requirePatient } from "@/server/actor";
import { currentStay } from "@/server/services/portal";
import { StayDetail } from "@/components/patient-stay";
import { getLocale } from "@/server/settings";
import { EmptyState } from "@/components/ui";

export const metadata = { title: "My hospital stay" };

export default async function MyStay() {
  const actor = await requirePatient();
  const [stay, loc] = await Promise.all([currentStay(actor), getLocale()]);
  if (!stay) {
    return (
      <>
        <h1 className="mb-4 text-2xl font-semibold">My hospital stay</h1>
        <EmptyState title="You are not currently admitted">Past stays are listed under Visits &amp; stays.</EmptyState>
      </>
    );
  }
  return <StayDetail stay={{ ...stay, invoices: [] }} loc={loc} current />;
}
