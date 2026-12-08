import Link from "next/link";
import clsx from "clsx";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Inbox,
  Info,
  type LucideIcon,
} from "lucide-react";
import { statusInfo, type Tone } from "./status";

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <rect x="2" y="2" width="13" height="13" rx="2" fill={inverted ? "#6fb8a5" : "#1f7a68"} />
      <rect x="17" y="2" width="13" height="13" rx="2" fill={inverted ? "#d4ebe4" : "#0e4239"} />
      <rect x="2" y="17" width="13" height="13" rx="2" fill={inverted ? "#d4ebe4" : "#0e4239"} />
      <rect x="17" y="17" width="13" height="13" rx="2" fill="#e0a526" />
      <path d="M21.5 23.5h4M23.5 21.5v4" stroke={inverted ? "#0b2f29" : "#fff"} strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
  back,
  eyebrow,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  eyebrow?: React.ReactNode;
}) {
  return (
    <header className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="no-print mb-1 inline-flex items-center gap-1 text-sm text-spruce-700 hover:underline">
            <ChevronLeft className="size-4" aria-hidden /> {back.label}
          </Link>
        )}
        {eyebrow && <div className="text-xs font-semibold uppercase tracking-wider text-muted">{eyebrow}</div>}
        <h1 className="text-[1.4rem] font-semibold leading-tight tracking-tight text-ink">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-ink-soft">{subtitle}</p>}
      </div>
      {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({
  title,
  actions,
  children,
  className,
  bodyClassName,
  id,
  description,
}: {
  title?: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  id?: string;
  description?: React.ReactNode;
}) {
  return (
    <section id={id} className={clsx("rounded-md border border-line bg-white shadow-[0_1px_0_rgba(20,33,43,0.04)]", className)}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
          <div>
            {title && <h2 className="text-sm font-semibold text-ink">{title}</h2>}
            {description && <p className="text-xs text-muted">{description}</p>}
          </div>
          {actions && <div className="no-print flex flex-wrap items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={clsx("p-4", bodyClassName)}>{children}</div>
    </section>
  );
}

const toneClass: Record<Tone, string> = {
  neutral: "bg-stone-100 text-ink-soft border-line-strong",
  info: "bg-sky-50 text-sky-800 border-sky-200",
  progress: "bg-plum-50 text-plum-600 border-plum-200",
  attention: "bg-saffron-50 text-saffron-800 border-saffron-200",
  success: "bg-spruce-50 text-spruce-800 border-spruce-200",
  critical: "bg-brick-50 text-brick-800 border-brick-200",
  muted: "bg-white text-muted border-line",
};

/** Status label: icon + words, so meaning never depends on colour alone. */
export function StatusBadge({ status, kind, label }: { status: string; kind?: string; label?: string }) {
  const s = statusInfo(status, kind);
  const Icon = s.icon;
  return (
    <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-xs font-medium", toneClass[s.tone])}>
      <Icon className="size-3.5 shrink-0" aria-hidden />
      {label ?? s.label}
    </span>
  );
}

export function Pill({ tone = "neutral", children, icon: Icon }: { tone?: Tone; children: React.ReactNode; icon?: LucideIcon }) {
  return (
    <span className={clsx("inline-flex items-center gap-1 whitespace-nowrap rounded-sm border px-1.5 py-0.5 text-xs font-medium", toneClass[tone])}>
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </span>
  );
}

export const btn = {
  base: "inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60 whitespace-nowrap",
  size: { sm: "h-8 px-2.5", md: "h-9 px-3.5", lg: "h-11 px-5 text-[0.95rem]" },
  variant: {
    primary: "bg-spruce-600 text-white hover:bg-spruce-700 shadow-sm",
    secondary: "border border-line-strong bg-white text-ink hover:bg-stone-50",
    ghost: "text-spruce-700 hover:bg-spruce-50",
    danger: "border border-brick-200 bg-white text-brick-600 hover:bg-brick-50",
  },
};

export function buttonClass(variant: keyof typeof btn.variant = "primary", size: keyof typeof btn.size = "md", extra?: string) {
  return clsx(btn.base, btn.size[size], btn.variant[variant], extra);
}

export function LinkButton({
  href,
  children,
  variant = "secondary",
  size = "md",
  icon: Icon,
  className,
  prefetch,
}: {
  href: string;
  children: React.ReactNode;
  variant?: keyof typeof btn.variant;
  size?: keyof typeof btn.size;
  icon?: LucideIcon;
  className?: string;
  prefetch?: boolean;
}) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)} prefetch={prefetch}>
      {Icon && <Icon className="size-4" aria-hidden />}
      {children}
    </Link>
  );
}

export function EmptyState({ title, children, icon: Icon = Inbox }: { title: string; children?: React.ReactNode; icon?: LucideIcon }) {
  return (
    <div className="flex flex-col items-center justify-center gap-1 px-4 py-10 text-center">
      <Icon className="size-7 text-line-strong" aria-hidden />
      <p className="text-sm font-medium text-ink-soft">{title}</p>
      {children && <div className="text-sm text-muted">{children}</div>}
    </div>
  );
}

export function Notice({ tone = "info", title, children }: { tone?: "info" | "attention" | "critical" | "success"; title?: string; children?: React.ReactNode }) {
  const map = {
    info: "border-sky-200 bg-sky-50 text-sky-800",
    attention: "border-saffron-200 bg-saffron-50 text-saffron-800",
    critical: "border-brick-200 bg-brick-50 text-brick-800",
    success: "border-spruce-200 bg-spruce-50 text-spruce-800",
  };
  return (
    <div className={clsx("flex gap-2 rounded-md border px-3 py-2 text-sm", map[tone])} role={tone === "critical" ? "alert" : undefined}>
      {tone === "success" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden /> : tone === "info" ? <Info className="mt-0.5 size-4 shrink-0" aria-hidden /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />}
      <div>
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
    </div>
  );
}

// ── Tables ────────────────────────────────────────────────────────────────

export function Table({ children, caption, className }: { children: React.ReactNode; caption: string; className?: string }) {
  return (
    <div className={clsx("relative overflow-x-auto", className)}>
      <table className="w-full border-collapse text-left text-[0.84rem]">
        <caption className="sr-only">{caption}</caption>
        {children}
      </table>
    </div>
  );
}

export function Th({ children, className, align }: { children?: React.ReactNode; className?: string; align?: "right" }) {
  return (
    <th scope="col" className={clsx("whitespace-nowrap border-b border-line bg-stone-50/70 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted", align === "right" && "text-right", className)}>
      {children}
    </th>
  );
}

/** Sortable column header: a link that toggles ?sort and exposes aria-sort. */
export function SortTh({
  label,
  sortKey,
  current,
  hrefFor,
}: {
  label: string;
  sortKey: string;
  current?: string;
  hrefFor: (sort: string) => string;
}) {
  const active = current === sortKey;
  return (
    <th
      scope="col"
      aria-sort={active ? "ascending" : "none"}
      className="whitespace-nowrap border-b border-line bg-stone-50/70 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-muted"
    >
      <Link href={hrefFor(sortKey)} className="inline-flex items-center gap-1 hover:text-ink">
        {label}
        {active ? <ArrowUp className="size-3" aria-hidden /> : <ChevronsUpDown className="size-3 opacity-50" aria-hidden />}
      </Link>
    </th>
  );
}

export function Td({ children, className, align, colSpan }: { children?: React.ReactNode; className?: string; align?: "right"; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className={clsx("border-b border-line/70 px-3 py-2 align-top", align === "right" && "text-right tabular-nums", className)}>
      {children}
    </td>
  );
}

export function Pagination({ page, pageSize, total, hrefFor }: { page: number; pageSize: number; total: number; hrefFor: (p: number) => string }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);
  return (
    <nav aria-label="Pagination" className="no-print flex items-center justify-between gap-2 border-t border-line px-3 py-2 text-xs text-muted">
      <span>
        {from}–{to} of {total}
      </span>
      <span className="flex items-center gap-1">
        {page > 1 ? (
          <Link className={buttonClass("secondary", "sm")} href={hrefFor(page - 1)} aria-label="Previous page">
            <ChevronLeft className="size-4" aria-hidden /> Prev
          </Link>
        ) : (
          <span className={buttonClass("secondary", "sm", "pointer-events-none opacity-40")} aria-hidden>
            <ChevronLeft className="size-4" /> Prev
          </span>
        )}
        <span className="px-2">
          Page {page} of {pages}
        </span>
        {page < pages ? (
          <Link className={buttonClass("secondary", "sm")} href={hrefFor(page + 1)} aria-label="Next page">
            Next <ChevronRight className="size-4" aria-hidden />
          </Link>
        ) : (
          <span className={buttonClass("secondary", "sm", "pointer-events-none opacity-40")} aria-hidden>
            Next <ChevronRight className="size-4" />
          </span>
        )}
      </span>
    </nav>
  );
}

/** GET filter bar: keeps state in the URL so lists are linkable and back-button friendly. */
export function FilterBar({ children, action, resetHref }: { children: React.ReactNode; action: string; resetHref?: string }) {
  return (
    <form action={action} method="get" role="search" className="no-print flex flex-wrap items-end gap-2 border-b border-line px-3 py-2.5">
      {children}
      <button type="submit" className={buttonClass("secondary", "sm")}>
        Apply
      </button>
      {resetHref && (
        <Link href={resetHref} className={buttonClass("ghost", "sm")}>
          Reset
        </Link>
      )}
    </form>
  );
}

export function FilterField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-0.5 text-xs font-medium text-muted">
      {label}
      {children}
    </label>
  );
}

export const inputClass =
  "h-9 w-full rounded-md border border-line-strong bg-white px-2.5 text-sm text-ink placeholder:text-muted/70 aria-[invalid=true]:border-brick-600 disabled:bg-stone-100";
export const selectClass = inputClass + " pr-8";
export const textareaClass =
  "w-full rounded-md border border-line-strong bg-white px-2.5 py-2 text-sm text-ink placeholder:text-muted/70 aria-[invalid=true]:border-brick-600";

export function DL({ items, cols = 2 }: { items: [React.ReactNode, React.ReactNode][]; cols?: 1 | 2 | 3 | 4 }) {
  const grid = { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-3", 4: "sm:grid-cols-4" }[cols];
  return (
    <dl className={clsx("grid grid-cols-1 gap-x-6 gap-y-2.5", grid)}>
      {items.map(([k, v], i) => (
        <div key={i} className="min-w-0">
          <dt className="text-xs font-medium text-muted">{k}</dt>
          <dd className="text-sm text-ink">{v ?? "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function IdText({ children }: { children: React.ReactNode }) {
  return <span className="id-mono whitespace-nowrap text-ink-soft">{children}</span>;
}

export function SortIcon({ dir }: { dir: "asc" | "desc" }) {
  return dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />;
}

export function Tabs({ tabs, current, hrefFor }: { tabs: { key: string; label: string; count?: number }[]; current: string; hrefFor: (k: string) => string }) {
  return (
    <nav aria-label="Sections" className="no-print mb-4 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={hrefFor(t.key)}
          aria-current={t.key === current ? "page" : undefined}
          className={clsx(
            "-mb-px whitespace-nowrap border-b-2 px-3 py-2 text-sm font-medium",
            t.key === current ? "border-spruce-600 text-spruce-800" : "border-transparent text-muted hover:text-ink",
          )}
        >
          {t.label}
          {t.count !== undefined && (
            <>
              <span className="sr-only">, </span>
              <span className="ml-1.5 rounded-sm bg-stone-100 px-1 text-xs text-ink-soft">{t.count}</span>
            </>
          )}
        </Link>
      ))}
    </nav>
  );
}

export function qs(base: string, params: Record<string, string | number | undefined | null>) {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.set(k, String(v));
  const s = u.toString();
  return s ? `${base}?${s}` : base;
}
