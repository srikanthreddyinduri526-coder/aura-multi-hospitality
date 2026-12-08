"use client";

import Link from "next/link";
import { useState } from "react";
import { Lock, LogIn, User } from "lucide-react";
import { ActionForm, SubmitButton, TextField, type ActionResult } from "./forms";

export function FrontSignIn({
  staffSignIn,
  patientSignIn,
  verifyMfa,
}: {
  staffSignIn: (fd: FormData) => Promise<ActionResult>;
  patientSignIn: (fd: FormData) => Promise<ActionResult>;
  verifyMfa: (fd: FormData) => Promise<ActionResult>;
}) {
  const [portal, setPortal] = useState<"staff" | "patient">("staff");
  const [step, setStep] = useState<"password" | "mfa">("password");
  const [method, setMethod] = useState<"totp" | "backup">("totp");

  if (step === "mfa") {
    return (
      <ActionForm action={verifyMfa} className="space-y-4" aria-label="Two-step verification">
        <input type="hidden" name="method" value={method} />
        <p className="text-center text-sm text-slate-600">
          {method === "totp" ? "Enter the 6-digit code from your authenticator app." : "Enter one of your single-use backup codes."}
        </p>
        <TextField
          name="code"
          label={method === "totp" ? "Verification code" : "Backup code"}
          inputMode={method === "totp" ? "numeric" : "text"}
          autoComplete="one-time-code"
          autoFocus
          required
        />
        <button
          type="submit"
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1e3a8a] via-[#1d63dc] to-[#0ea5e9] px-4 py-3 text-sm font-semibold tracking-wider text-white shadow-md shadow-sky-600/20 transition hover:brightness-105"
        >
          <LogIn className="size-4" aria-hidden />
          VERIFY
        </button>
        <button
          type="button"
          className="w-full text-center text-xs font-medium text-[#1165c4] hover:underline"
          onClick={() => setMethod(method === "totp" ? "backup" : "totp")}
        >
          {method === "totp" ? "Use a backup code instead" : "Use authenticator app instead"}
        </button>
      </ActionForm>
    );
  }

  return (
    <div>
      {/* Compact Staff / Patient portal selector */}
      <div className="mb-5 grid grid-cols-2 rounded-xl bg-slate-100 p-1 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setPortal("staff")}
          className={`rounded-lg py-1.5 transition ${
            portal === "staff" ? "bg-white text-[#0c66c4] shadow-sm" : "text-slate-500 hover:text-slate-700"
          }`}
        >
          Staff Portal
        </button>
        <button
          type="button"
          onClick={() => setPortal("patient")}
          className={`rounded-lg py-1.5 transition ${
            portal === "patient" ? "bg-white text-[#0c66c4] shadow-sm" : "text-slate-500 hover:text-slate-700"
          }`}
        >
          Patient Portal
        </button>
      </div>

      <ActionForm
        action={async (fd) => {
          const res = portal === "staff" ? await staffSignIn(fd) : await patientSignIn(fd);
          if (portal === "staff" && res.ok && (res.data as { mfa?: boolean } | undefined)?.mfa) {
            setStep("mfa");
          }
          return res;
        }}
        className="space-y-4"
        aria-label={`${portal === "staff" ? "Staff" : "Patient"} sign in`}
        showSuccess={false}
      >
        <div>
          <label htmlFor="front-email" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-600">
            Username
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              id="front-email"
              name="email"
              type="email"
              autoComplete="username"
              placeholder="Enter your username"
              required
              autoFocus
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#1d63dc] focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>
        </div>

        <div>
          <label htmlFor="front-password" className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-600">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
            <input
              id="front-password"
              name="password"
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              required
              className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50/70 pl-10 pr-3.5 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#1d63dc] focus:bg-white focus:outline-none focus:ring-2 focus:ring-sky-500/20"
            />
          </div>
        </div>

        <div className="pt-1">
          <SubmitButton
            size="lg"
            pendingLabel="SIGNING IN…"
            className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border-0 !bg-gradient-to-r !from-[#1e3a8a] !via-[#1d63dc] !to-[#0ea5e9] text-sm font-semibold tracking-wider !text-white shadow-md shadow-sky-600/25 transition hover:brightness-105"
          >
            <LogIn className="size-4" aria-hidden />
            SIGN IN
          </SubmitButton>
        </div>

        <div className="mx-auto my-3 h-[3px] w-16 rounded-full bg-gradient-to-r from-[#1e3a8a] to-[#38bdf8]" />

        <p className="text-center text-xs text-slate-500">
          {portal === "staff" ? (
            <>
              Trouble signing in?{" "}
              <Link href="/forgot-password?portal=staff" className="font-semibold text-[#1165c4] hover:underline">
                Reset Password
              </Link>
            </>
          ) : (
            <>
              Forgot access or need portal link?{" "}
              <Link href="/forgot-password?portal=patient" className="font-semibold text-[#1165c4] hover:underline">
                Reset Password
              </Link>
            </>
          )}
        </p>
      </ActionForm>
    </div>
  );
}
