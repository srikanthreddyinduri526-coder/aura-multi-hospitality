import Link from "next/link";
import { redirect } from "next/navigation";
import { LogOut, Search, UserCircle2 } from "lucide-react";
import { headers } from "next/headers";
import { currentStaffSession, idleRemainingMs, safeStaffPath } from "@/server/actor";
import { IdleGuard } from "@/components/idle-guard";
import { getSettings } from "@/server/settings";
import { navFor } from "@/components/staff-nav";
import { StaffSidebar } from "@/components/staff-sidebar";
import { VoiceCommandControl } from "@/components/voice-command";
import { signOutAction } from "@/app/actions/auth";
import { ROLE_LABELS } from "@/lib/permissions";
import { isDevelopment, staffIdleTimeoutMs } from "@/server/env";

export default async function StaffAppLayout({ children }: { children: React.ReactNode }) {
  const state = await currentStaffSession();
  if (!state) redirect("/staff/sign-in");
  if (state.locked) {
    const here = safeStaffPath((await headers()).get("x-tessera-path"));
    redirect(`/staff/locked?next=${encodeURIComponent(here)}`);
  }
  const actor = state.actor;
  const remainingMs = idleRemainingMs(state.lastActivityAt);
  const warnBeforeMs = Math.min(2 * 60_000, Math.floor(staffIdleTimeoutMs() / 2));
  const settings = await getSettings();
  const canSearch = actor.perms.has("patient.search") || actor.perms.has("chart.view");
  return (
    <div className="flex min-h-screen">
      <IdleGuard initialRemainingMs={remainingMs} warnBeforeMs={warnBeforeMs} />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[60] focus:rounded focus:bg-white focus:px-3 focus:py-2">
        Skip to content
      </a>
      <StaffSidebar groups={navFor(actor.perms)} hospital={settings.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="no-print sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-white/95 pl-14 pr-4 backdrop-blur lg:pl-5">
          {canSearch ? (
            <form action="/staff/patients" method="get" role="search" className="flex max-w-md flex-1 items-center">
              <label htmlFor="global-search" className="sr-only">
                Find patient by MRN, name or phone
              </label>
              <div className="relative w-full">
                <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted" aria-hidden />
                <input
                  id="global-search"
                  name="q"
                  placeholder="Find patient — MRN, name or phone"
                  className="h-9 w-full rounded-md border border-line-strong bg-paper pl-8 pr-3 text-sm"
                  autoComplete="off"
                />
              </div>
            </form>
          ) : (
            <div className="flex-1" />
          )}
          {isDevelopment && (
            <span className="hidden rounded-sm border border-saffron-200 bg-saffron-50 px-1.5 py-0.5 text-[0.7rem] font-semibold uppercase tracking-wide text-saffron-800 sm:inline">
              Demo data
            </span>
          )}
          <div className="ml-auto flex items-center gap-3">
            {actor.perms.has("voice.command") && <VoiceCommandControl perms={[...actor.perms]} />}
            <Link href="/staff/account/security" className="flex items-center gap-2 rounded-md px-1.5 py-1 hover:bg-stone-50">
              <UserCircle2 className="size-6 text-spruce-700" aria-hidden />
              <span className="hidden text-left leading-tight md:block">
                <span className="block text-sm font-medium text-ink">{actor.name}</span>
                <span className="block text-[0.7rem] text-muted">{actor.roles.map((r) => ROLE_LABELS[r]).join(" · ")}</span>
              </span>
            </Link>
            <form action={signOutAction}>
              <input type="hidden" name="portal" value="staff" />
              <button type="submit" className="flex items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-ink-soft hover:bg-stone-50" aria-label="Sign out">
                <LogOut className="size-4" aria-hidden />
                <span className="hidden sm:inline">Sign out</span>
              </button>
            </form>
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 lg:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
