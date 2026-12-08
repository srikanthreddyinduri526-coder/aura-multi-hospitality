import { notFound } from "next/navigation";
import { connection } from "next/server";
import { prisma } from "@/server/db";
import { isDevelopment } from "@/server/env";
import { formatDateTime } from "@/lib/format";

export const metadata = { title: "Development outbox" };

/** Development only: shows messages that would be e-mailed (invitations, password resets). */
export default async function DevOutbox() {
  // Never prerender: the outbox holds single-use links and must be read per request.
  await connection();
  if (!isDevelopment) notFound();
  const rows = await prisma.devOutbox.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return (
    <main className="mx-auto max-w-3xl p-6">
      <h1 className="text-xl font-semibold">Development outbox</h1>
      <p className="mb-4 text-sm text-ink-soft">Not available in production. Messages with single-use links appear here instead of being e-mailed.</p>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="rounded-md border border-line bg-white p-3 text-sm">
            <p className="font-medium">{r.subject}</p>
            <p className="text-xs text-muted">To {r.to} · {formatDateTime(r.createdAt)}</p>
            <pre className="mt-2 whitespace-pre-wrap break-all font-mono text-xs">{r.body}</pre>
          </li>
        ))}
        {!rows.length && <li className="text-sm text-muted">No messages yet.</li>}
      </ul>
    </main>
  );
}
