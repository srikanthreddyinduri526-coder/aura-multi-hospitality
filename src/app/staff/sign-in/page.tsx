import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { SignInForm } from "@/components/sign-in-form";
import { Notice } from "@/components/ui";
import { staffSignInAction, verifySecondFactorAction } from "@/app/actions/auth";
import { currentStaff } from "@/server/actor";
import { isDevelopment } from "@/server/env";
import type { SP } from "@/server/page";

export const metadata: Metadata = { title: "Staff sign in" };

export default async function StaffSignIn({ searchParams }: { searchParams: SP }) {
  if (await currentStaff()) redirect("/staff");
  const sp = await searchParams;
  return (
    <AuthShell
      title="Staff sign in"
      subtitle="Use your hospital account. Two-step verification is required for staff."
      footer={isDevelopment ? "Development build — demo accounts are listed in README.md" : "Authorised personnel only. Access is logged."}
    >
      {sp.activated && (
        <div className="mb-4">
          <Notice tone="success">Your account is active. Sign in to continue.</Notice>
        </div>
      )}
      <SignInForm portal="staff" signIn={staffSignInAction} verify={verifySecondFactorAction} />
    </AuthShell>
  );
}
