import Link from "next/link";
import { Logo } from "./ui";

export function AuthShell({ title, subtitle, children, tone = "staff", footer }: { title: string; subtitle?: string; children: React.ReactNode; tone?: "staff" | "patient"; footer?: React.ReactNode }) {
  return (
    <main className={tone === "staff" ? "min-h-screen bg-spruce-950 px-4 py-10" : "min-h-screen bg-paper px-4 py-10"}>
      <div className="mx-auto w-full max-w-sm">
        <Link href="/" className={`mb-6 flex items-center gap-2.5 ${tone === "staff" ? "text-white" : "text-ink"}`}>
          <Logo className="size-8" inverted={tone === "staff"} />
          <span className="text-lg font-semibold tracking-tight">Aura Multi Hospitality</span>
        </Link>
        <div className="rounded-md border border-line bg-white p-6 shadow-sm">
          <h1 className="text-lg font-semibold">{title}</h1>
          {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
          <div className="mt-5">{children}</div>
        </div>
        {footer && <div className={`mt-4 text-center text-xs ${tone === "staff" ? "text-spruce-200" : "text-muted"}`}>{footer}</div>}
      </div>
    </main>
  );
}
