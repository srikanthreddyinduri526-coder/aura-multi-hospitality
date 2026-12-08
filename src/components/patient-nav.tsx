"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

export function PatientNav({ admitted }: { admitted: boolean }) {
  const path = usePathname();
  const items = [
    { href: "/patient", label: "Home" },
    { href: "/patient/appointments", label: "Appointments" },
    ...(admitted ? [{ href: "/patient/stay", label: "My hospital stay" }] : []),
    { href: "/patient/history", label: "Visits & stays" },
    { href: "/patient/documents", label: "Documents" },
    { href: "/patient/bills", label: "Bills" },
    { href: "/patient/profile", label: "Profile" },
  ];
  return (
    <nav aria-label="Patient portal" className="mx-auto flex max-w-5xl gap-1 overflow-x-auto px-2">
      {items.map((i) => {
        const active = i.href === "/patient" ? path === "/patient" : path.startsWith(i.href);
        return (
          <Link
            key={i.href}
            href={i.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-medium",
              active ? "border-spruce-600 text-spruce-800" : "border-transparent text-ink-soft hover:text-ink",
            )}
          >
            {i.label}
          </Link>
        );
      })}
    </nav>
  );
}
