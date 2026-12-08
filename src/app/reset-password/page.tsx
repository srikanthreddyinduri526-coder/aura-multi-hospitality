import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ResetForm } from "@/components/simple-forms";
import { Notice } from "@/components/ui";
import { resetPasswordAction } from "@/app/actions/auth";
import type { SP } from "@/server/page";

export const metadata = { title: "Choose a new password" };

export default async function ResetPassword({ searchParams }: { searchParams: SP }) {
  const token = (await searchParams).token;
  return (
    <AuthShell tone="patient" title="Choose a new password" footer={<Link href="/" className="underline">Back to start</Link>}>
      {typeof token === "string" && token ? <ResetForm action={resetPasswordAction} token={token} /> : <Notice tone="critical">This reset link is incomplete. Request a new one.</Notice>}
    </AuthShell>
  );
}
