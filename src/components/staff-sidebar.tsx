"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import clsx from "clsx";
import {
  Activity, ArrowLeftRight, BedDouble, Boxes, Briefcase, Building2, CalendarDays, Copy, FileText, FlaskConical,
  Globe, Landmark, LayoutDashboard, LayoutGrid, ListOrdered, Menu, Network, Package, Pill, Receipt, Scan,
  Scissors, ScrollText, Search, ShieldCheck, ShieldPlus, Stethoscope, TrendingUp, Truck, Users, X,
} from "lucide-react";
import type { NavGroup } from "./staff-nav";
import { Logo } from "./ui";

const ICONS = {
  Activity, ArrowLeftRight, BedDouble, Boxes, Briefcase, Building2, CalendarDays, Copy, FileText, FlaskConical,
  Globe, Landmark, LayoutDashboard, LayoutGrid, ListOrdered, Network, Package, Pill, Receipt, Scan,
  Scissors, ScrollText, Search, ShieldCheck, ShieldPlus, Stethoscope, TrendingUp, Truck, Users,
} as const;

function isActive(path: string, href: string) {
  if (href === "/staff") return path === "/staff";
  return path === href || path.startsWith(href + "/");
}

export function StaffSidebar({ groups, hospital }: { groups: NavGroup[]; hospital: string }) {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  // most specific match wins (e.g. /staff/pharmacy/stock over /staff/pharmacy)
  const all = groups.flatMap((g) => g.items.map((i) => i.href)).filter((h) => isActive(path, h));
  const activeHref = all.sort((a, b) => b.length - a.length)[0];

  const nav = (
    <nav aria-label="Staff navigation" className="flex-1 overflow-y-auto px-2 pb-4">
      {groups.map((g, gi) => (
        <div key={gi} className="mt-3">
          {g.label && <p className="px-2 pb-1 text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-spruce-300/80">{g.label}</p>}
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const Icon = ICONS[i.icon as keyof typeof ICONS] ?? LayoutGrid;
              const active = i.href === activeHref;
              return (
                <li key={i.href + i.label}>
                  <Link
                    href={i.href}
                    onClick={() => setOpen(false)}
                    aria-current={active ? "page" : undefined}
                    className={clsx(
                      "flex items-center gap-2.5 rounded-md px-2 py-1.5 text-[0.86rem]",
                      active ? "bg-spruce-700 text-white shadow-[inset_3px_0_0_#e0a526]" : "text-spruce-100/90 hover:bg-spruce-800 hover:text-white",
                    )}
                  >
                    <Icon className="size-4 shrink-0" aria-hidden />
                    {i.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );

  const brand = (
    <div className="flex items-center gap-2.5 px-4 py-4">
      <Logo className="size-7" inverted />
      <div className="leading-tight">
        <p className="text-[0.95rem] font-semibold tracking-tight text-white">Aura</p>
        <p className="max-w-[10rem] truncate text-[0.7rem] text-spruce-200">{hospital}</p>
      </div>
    </div>
  );

  return (
    <>
      <button
        type="button"
        className="no-print fixed left-3 top-2.5 z-40 rounded-md bg-spruce-900 p-2 text-white lg:hidden"
        aria-label="Open navigation"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <Menu className="size-5" />
      </button>
      <aside className="no-print sticky top-0 hidden h-screen w-56 shrink-0 flex-col bg-spruce-950 lg:flex">
        {brand}
        {nav}
      </aside>
      {open && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation">
          <div className="flex h-full w-64 flex-col bg-spruce-950">
            <div className="flex items-center justify-between pr-2">
              {brand}
              <button type="button" onClick={() => setOpen(false)} className="rounded p-1.5 text-white" aria-label="Close navigation">
                <X className="size-5" />
              </button>
            </div>
            {nav}
          </div>
          <button type="button" className="flex-1 bg-black/40" aria-label="Close navigation" onClick={() => setOpen(false)} />
        </div>
      )}
    </>
  );
}
