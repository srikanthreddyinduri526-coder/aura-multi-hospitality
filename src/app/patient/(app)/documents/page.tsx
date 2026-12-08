import Link from "next/link";
import { FileText, Paperclip } from "lucide-react";
import { requirePatient } from "@/server/actor";
import { myDocuments } from "@/server/services/portal";
import { getLocale } from "@/server/settings";
import { one, type SP } from "@/server/page";
import { formatDate, humanize } from "@/lib/format";
import { Card, EmptyState, Tabs, qs } from "@/components/ui";

export const metadata = { title: "My documents" };

const TYPES = ["VISIT_SUMMARY", "DISCHARGE_SUMMARY", "LAB_REPORT", "PRESCRIPTION", "MEDICATION_INSTRUCTIONS", "FOLLOW_UP_INSTRUCTIONS", "OTHER"];

export default async function Documents({ searchParams }: { searchParams: SP }) {
  const actor = await requirePatient();
  const sp = await searchParams;
  const type = one(sp.type);
  const [docs, loc] = await Promise.all([myDocuments(actor, type && TYPES.includes(type) ? type : undefined), getLocale()]);
  return (
    <>
      <h1 className="mb-1 text-2xl font-semibold">Documents</h1>
      <p className="mb-4 text-sm text-ink-soft">Summaries, results and instructions your care team has shared with you.</p>
      <Tabs
        current={type ?? "all"}
        hrefFor={(k) => qs("/patient/documents", { type: k === "all" ? undefined : k })}
        tabs={[{ key: "all", label: "All" }, ...TYPES.map((t) => ({ key: t, label: humanize(t) }))]}
      />
      <Card bodyClassName="p-0">
        {docs.length === 0 ? <EmptyState title="No documents here yet" /> : (
          <ul className="divide-y divide-line">
            {docs.map((d) => (
              <li key={d.id}>
                <Link href={`/patient/documents/${d.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-spruce-50/50">
                  <span className="inline-flex items-center gap-2 font-medium text-spruce-800">
                    <FileText className="size-4" aria-hidden />{d.title}{d.fileName && <Paperclip className="size-3.5 text-muted" aria-label="has attachment" />}
                  </span>
                  <span className="text-xs text-muted">{humanize(d.type)} · {d.admission?.number ?? d.visit?.number ?? ""} · {formatDate(d.publishedAt, loc)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
