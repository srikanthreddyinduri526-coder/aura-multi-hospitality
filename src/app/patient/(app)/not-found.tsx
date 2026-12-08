import { LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-md border border-line bg-white p-6 text-center">
      <h1 className="text-lg font-semibold">We couldn&apos;t find that</h1>
      <p className="mt-1 text-sm text-ink-soft">It may have been removed, or it isn&apos;t available in your portal.</p>
      <div className="mt-4"><LinkButton href="/patient">Back to home</LinkButton></div>
    </div>
  );
}
