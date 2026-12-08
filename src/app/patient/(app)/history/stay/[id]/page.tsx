import Link from "next/link";
import { requirePatient } from "@/server/actor";
import { myStay } from "@/server/services/portal";
import { getLocale } from "@/server/settings";
import { load } from "@/server/page";
import { StayDetail } from "@/components/patient-stay";

export const metadata = { title: "Hospital stay" };

export default async function StayPage({ params }: { params: Promise<{ id: string }> }) {
  const actor = await requirePatient();
  const { id } = await params;
  const [stay, loc] = await Promise.all([load(() => myStay(actor, id), "/patient/sign-in"), getLocale()]);
  return (
    <>
      <Link href="/patient/history" className="mb-2 inline-block text-sm text-spruce-700 hover:underline">← Visits and stays</Link>
      <StayDetail stay={stay} loc={loc} current={stay.status === "ACTIVE"} />
    </>
  );
}
