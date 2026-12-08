import Link from "next/link";
import { AuthShell } from "@/components/auth-shell";
import { ForgotForm } from "@/components/simple-forms";
import { requestPasswordResetAction } from "@/app/actions/auth";
import type { SP } from "@/server/page";

export const metadata = { title: "Reset password" };

export default async function ForgotPassword({ searchParams }: { searchParams: SP }) {
  const portal = (await searchParams).portal === "patient" ? "patient" : "staff";
  return (
    <AuthShell tone={portal} title="Reset your password" subtitle="We will send a single-use link to your e-mail address." footer={<Link href={`/${portal}/sign-in`} className="underline">Back to sign in</Link>}>
      <ForgotForm action={requestPasswordResetAction} />
    </AuthShell>
  );
}
