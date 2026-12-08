import { redirect } from "next/navigation";
import { HeartPulse, Stethoscope } from "lucide-react";
import { currentPatient, currentStaff } from "@/server/actor";
import { getSettings } from "@/server/settings";
import { patientSignInAction, staffSignInAction, verifySecondFactorAction } from "@/app/actions/auth";
import { FrontSignIn } from "@/components/front-sign-in";

export default async function Home() {
  if (await currentStaff()) redirect("/staff");
  if (await currentPatient()) redirect("/patient");
  const s = await getSettings();

  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden bg-gradient-to-b from-[#edf5ff] via-[#e2efff] to-[#d6e8ff] px-4 py-10">
      {/* Subtle decorative healthcare watermarks */}
      <Stethoscope
        className="pointer-events-none absolute left-[8%] top-[10%] size-20 -rotate-12 text-[#1d6fd6]/[0.07] sm:size-24"
        aria-hidden
      />
      <HeartPulse
        className="pointer-events-none absolute right-[10%] top-[22%] size-20 rotate-6 text-[#1d6fd6]/[0.07] sm:size-24"
        aria-hidden
      />

      <div className="relative z-10 w-full max-w-[390px] rounded-[24px] border border-white/80 bg-white px-7 py-9 shadow-[0_22px_55px_rgba(18,74,152,0.13)] sm:px-8">
        {/* Centered brand mark & header */}
        <div className="mb-6 text-center">
          <div className="mx-auto mb-2 flex size-12 items-center justify-center" aria-hidden>
            <svg viewBox="0 0 48 48" className="size-11">
              <circle cx="24" cy="11" r="4.5" fill="#0ea5e9" />
              <path
                d="M12 16c3.5 5.5 7.5 8.5 12 8.5s8.5-3 12-8.5"
                fill="none"
                stroke="#1d4ed8"
                strokeWidth="3.8"
                strokeLinecap="round"
              />
              <path
                d="M17 40c2.2-6.5 4.5-10.5 7-13.5 2.5 3 4.8 7 7 13.5"
                fill="none"
                stroke="#0c66c4"
                strokeWidth="3.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <h1 className="text-[1.45rem] font-bold tracking-tight text-[#0c66c4]">{s.name}</h1>
          <p className="mt-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-slate-500">
            Healthcare Management Platform
          </p>
          <div className="mx-auto mt-3.5 h-[3px] w-24 rounded-full bg-gradient-to-r from-[#1e3a8a] via-[#1d63dc] to-[#60a5fa]" />
        </div>

        <FrontSignIn
          staffSignIn={staffSignInAction}
          patientSignIn={patientSignInAction}
          verifyMfa={verifySecondFactorAction}
        />
      </div>

      {(s.addressLine || s.phone) && (
        <footer className="relative z-10 mt-6 text-center text-xs text-slate-500">
          {s.addressLine} {s.phone && <>· {s.phone}</>}
        </footer>
      )}
    </main>
  );
}
