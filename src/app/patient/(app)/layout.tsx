import Link from "next/link";
import { redirect } from "next/navigation";
import { LogOut } from "lucide-react";
import { currentPatient } from "@/server/actor";
import { prisma } from "@/server/db";
import { getSettings } from "@/server/settings";
import { signOutAction } from "@/app/actions/auth";
import { Logo } from "@/components/ui";
import { PatientNav } from "@/components/patient-nav";

export default async function PatientLayout({ children }: { children: React.ReactNode }) {
  const actor = await currentPatient();
  if (!actor) redirect("/patient/sign-in");
  const [settings, admitted] = await Promise.all([
    getSettings(),
    prisma.admission.count({ where: { patientId: actor.patientId, status: "ACTIVE" } }),
  ]);
  return (
    <div className="min-h-screen bg-paper">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <header className="no-print sticky top-0 z-30 border-b border-line bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center gap-3 px-4">
          <Link href="/patient" className="flex items-center gap-2" aria-label="Patient portal home">
            <Logo className="size-7" />
            <span className="hidden text-sm font-semibold sm:inline">{settings.name}</span>
          </Link>
          <span className="ml-auto truncate text-sm text-ink-soft">{actor.name}</span>
          <form action={signOutAction}>
            <input type="hidden" name="portal" value="patient" />
            <button type="submit" className="flex items-center gap-1 rounded-md px-2 py-1.5 text-sm text-ink-soft hover:bg-stone-100">
              <LogOut className="size-4" aria-hidden /> <span className="hidden sm:inline">Sign out</span>
            </button>
          </form>
        </div>
        <PatientNav admitted={admitted > 0} />
      </header>
      <main id="main" className="mx-auto max-w-5xl px-4 py-6 pb-16">{children}</main>
    </div>
  );
}
