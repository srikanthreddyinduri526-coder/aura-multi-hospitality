export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="animate-pulse space-y-3">
      <span className="sr-only">Loading…</span>
      <div className="h-7 w-64 rounded bg-stone-200" />
      <div className="h-4 w-96 rounded bg-stone-200" />
      <div className="mt-6 h-64 rounded-md border border-line bg-white" />
    </div>
  );
}
