import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthShell } from "@/components/auth-shell";
import { SignInForm } from "@/components/sign-in-form";
import { Notice } from "@/components/ui";
import { patientSignInAction } from "@/app/actions/auth";
import { currentPatient } from "@/server/actor";
import type { SP } from "@/server/page";

export const metadata: Metadata = { title: "Patient sign in" };

export default async function PatientSignIn({ searchParams }: { searchParams: SP }) {
  if (await currentPatient()) redirect("/patient");
  const sp = await searchParams;
  return (
    <AuthShell
      tone="patient"
      title="Patient sign in"
      subtitle="See your appointments, hospital stay, documents and bills."
      footer="No account yet? Ask reception for a portal invitation — we verify your identity first."
    >
      {sp.activated && (
        <div className="mb-4">
          <Notice tone="success">Your account is ready. Sign in below.</Notice>
        </div>
      )}
      <SignInForm portal="patient" signIn={patientSignInAction} />
    </AuthShell>
  );
}
