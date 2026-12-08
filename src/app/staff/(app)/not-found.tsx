import { LinkButton } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-md border border-line bg-white p-6 text-center">
      <h1 className="text-lg font-semibold">Record not found</h1>
      <p className="mt-1 text-sm text-ink-soft">It may not exist, or it is outside your access.</p>
      <div className="mt-4"><LinkButton href="/staff">Back to dashboard</LinkButton></div>
    </div>
  );
}
