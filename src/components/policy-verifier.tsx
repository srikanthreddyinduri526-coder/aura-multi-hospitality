"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, ShieldAlert, ShieldCheck } from "lucide-react";
import { formatMoney, type HospitalLocale } from "@/lib/format";
import type { ActionResult } from "./forms";
import { SelectField, TextField } from "./forms";
import { IdText, Pill, StatusBadge } from "./ui";

type VerificationData = {
  valid: boolean;
  policyNumber: string;
  schemeHint: string;
  reason?: string;
  matchedPatient: { id: string; mrn: string; name: string; abhaNumber: string | null } | null;
  matchedPayer: { id: string; code: string; name: string; annualCapMinor: number | null } | null;
  usedMinor: number;
  remainingCapMinor: number | null;
  claims: { id: string; number: string; status: string; claimedMinor: number; settledMinor: number; payerName: string }[];
};

export function PolicyVerifier({
  verifyAction,
  payers,
  loc,
}: {
  verifyAction: (fd: FormData) => Promise<ActionResult>;
  payers: { value: string; label: string }[];
  loc: HospitalLocale;
}) {
  const [pending, startTransition] = useTransition();
  const [result, setResult] = useState<VerificationData | null>(null);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    setError(null);
    startTransition(async () => {
      try {
        const res = await verifyAction(fd);
        if (!res.ok) {
          setError(res.error);
          setResult(null);
        } else {
          setResult((res.data as VerificationData) ?? null);
        }
      } catch {
        setError("Unable to verify policy right now.");
      }
    });
  }

  function applyToClaimForm(data: VerificationData) {
    const policyInput = document.querySelector('input[name="policyNumber"][data-claim-input]') as HTMLInputElement | null;
    if (policyInput) {
      policyInput.value = data.policyNumber;
      policyInput.dispatchEvent(new Event("input", { bubbles: true }));
      policyInput.focus();
    }
    if (data.matchedPatient) {
      const patSelect = document.querySelector('form[aria-label="File pre-auth claim"] select[name="patientId"]') as HTMLSelectElement | null;
      if (patSelect) patSelect.value = data.matchedPatient.id;
    }
    if (data.matchedPayer) {
      const payerSelect = document.querySelector('form[aria-label="File pre-auth claim"] select[name="payerId"]') as HTMLSelectElement | null;
      if (payerSelect) payerSelect.value = data.matchedPayer.id;
    }
  }

  return (
    <div className="space-y-3">
      <form onSubmit={onSubmit} className="grid gap-3 sm:grid-cols-3">
        <TextField
          name="policyNumber"
          label="Policy / PM-JAY / ABHA ID"
          placeholder="e.g. P/161114/01/2026/004821 or STAR-HYD-992104"
          required
          wrapperClassName="sm:col-span-2"
        />
        <SelectField name="payerId" label="Payer (optional)" options={payers} placeholder="Auto-detect" />
        <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
          <button
            type="submit"
            disabled={pending}
            className="inline-flex items-center gap-1.5 rounded-md bg-spruce-700 px-3 py-1.5 text-sm font-medium text-white hover:bg-spruce-800 disabled:opacity-60"
          >
            <ShieldCheck className="size-4" aria-hidden />
            {pending ? "Checking…" : "Check policy number"}
          </button>
          <span className="text-xs text-muted">
            Validates real TPA / PM-JAY / CGHS policy syntax, detects insurer, and checks hospital claims &amp; benefit cap.
          </span>
        </div>
      </form>

      {error && (
        <div role="alert" className="rounded-md border border-brick-200 bg-brick-50 px-3 py-2 text-sm text-brick-800">
          {error}
        </div>
      )}

      {result && (
        <div
          className={`rounded-md border p-3 text-sm ${
            result.valid ? "border-spruce-200 bg-spruce-50/50" : "border-brick-200 bg-brick-50/70"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {result.valid ? (
                <CheckCircle2 className="size-4 text-spruce-700" aria-hidden />
              ) : (
                <ShieldAlert className="size-4 text-brick-700" aria-hidden />
              )}
              <IdText>{result.policyNumber}</IdText>
              <Pill tone={result.valid ? "success" : "critical"}>{result.valid ? "Verified policy format" : "Invalid policy"}</Pill>
              <span className="text-xs text-ink-soft">{result.schemeHint}</span>
            </div>
            {result.valid && (
              <button
                type="button"
                onClick={() => applyToClaimForm(result)}
                className="text-xs font-semibold text-spruce-700 hover:underline"
              >
                Use in new claim →
              </button>
            )}
          </div>

          {!result.valid && result.reason && <p className="mt-1.5 text-xs text-brick-800">{result.reason}</p>}

          {result.valid && (
            <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-4">
              <div>
                <dt className="text-muted">Linked patient</dt>
                <dd className="font-medium text-ink">
                  {result.matchedPatient ? `${result.matchedPatient.name} (${result.matchedPatient.mrn})` : "Not yet linked in hospital"}
                </dd>
              </div>
              <div>
                <dt className="text-muted">Payer / Scheme</dt>
                <dd className="font-medium text-ink">{result.matchedPayer?.name ?? result.schemeHint}</dd>
              </div>
              <div>
                <dt className="text-muted">Hospital utilized</dt>
                <dd className="font-medium tabular-nums text-ink">{formatMoney(result.usedMinor, loc)}</dd>
              </div>
              <div>
                <dt className="text-muted">Remaining cap</dt>
                <dd className="font-medium tabular-nums text-spruce-700">
                  {result.remainingCapMinor !== null ? formatMoney(result.remainingCapMinor, loc) : "As per policy schedule"}
                </dd>
              </div>
            </dl>
          )}

          {result.claims.length > 0 && (
            <ul className="mt-2.5 space-y-1 border-t border-line pt-2 text-xs">
              {result.claims.map((c) => (
                <li key={c.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span>
                    <IdText>{c.number}</IdText> · {c.payerName} · Claimed {formatMoney(c.claimedMinor, loc)}
                  </span>
                  <StatusBadge status={c.status} kind="claim" />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
