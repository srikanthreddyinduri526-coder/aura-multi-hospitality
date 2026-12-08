import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import clsx from "clsx";
import { requireStaff } from "@/server/actor";
import { dashboardFor } from "@/server/services/dashboard";
import { getLocale, getSettings } from "@/server/settings";
import { formatDate, formatMoney } from "@/lib/format";
import { PageHeader, EmptyState } from "@/components/ui";

export const metadata = { title: "Dashboard" };

export default async function Dashboard() {
  const actor = await requireStaff();
  const [groups, loc, settings] = await Promise.all([dashboardFor(actor), getLocale(), getSettings()]);
  return (
    <>
      <PageHeader eyebrow={formatDate(new Date(), loc)} title={`Good ${greeting(loc.timezone)}, ${actor.name.replace(/^(dr|mr|mrs|ms|prof)\.?\s+/i, "").split(" ")[0]}`} subtitle={`${settings.name} — live counts; select any tile to open the matching list.`} />
      {groups.length === 0 && <EmptyState title="Nothing to show for your role yet" />}
      <div className="space-y-6">
        {groups.map((g) => (
          <section key={g.title} aria-labelledby={`g-${g.title}`}>
            <h2 id={`g-${g.title}`} className="mb-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted">{g.title}</h2>
            <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
              {g.tiles.map((t) => (
                <li key={t.label}>
                  <Link
                    href={t.href}
                    className={clsx(
                      "group flex h-full flex-col justify-between rounded-md border bg-white p-3.5 transition hover:-translate-y-0.5 hover:shadow-sm",
                      t.tone === "critical" ? "border-brick-200" : t.tone === "attention" ? "border-saffron-200" : "border-line",
                    )}
                  >
                    <span className="flex items-start justify-between gap-2 text-[0.8rem] font-medium text-ink-soft">
                      {t.label}
                      <ArrowUpRight className="size-3.5 shrink-0 text-muted transition group-hover:text-spruce-600" aria-hidden />
                    </span>
                    <span className={clsx("mt-2 text-2xl font-semibold tabular-nums tracking-tight", t.tone === "critical" ? "text-brick-600" : t.tone === "attention" ? "text-saffron-800" : "text-ink")}>
                      {t.money ? formatMoney(t.value, loc) : t.value}
                    </span>
                    {t.hint && <span className="mt-0.5 text-xs text-muted">{t.hint}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </>
  );
}

function greeting(tz: string) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date()));
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "evening";
}
