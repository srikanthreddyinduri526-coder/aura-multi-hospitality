import { ShieldAlert } from "lucide-react";
import { LinkButton } from "@/components/ui";

export default function Forbidden() {
  return (
    <div className="mx-auto mt-16 max-w-md rounded-md border border-line bg-white p-6 text-center">
      <ShieldAlert className="mx-auto size-8 text-brick-600" aria-hidden />
      <h1 className="mt-2 text-lg font-semibold">Not available for your role</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Your account does not have permission to open this page. The attempt has been recorded. If you need access, ask a hospital administrator.
      </p>
      <div className="mt-4">
        <LinkButton href="/staff">Back to dashboard</LinkButton>
      </div>
    </div>
  );
}
