"use client";

import { TriangleAlert } from "lucide-react";

export default function PatientError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="mx-auto mt-16 max-w-md rounded-md border border-brick-200 bg-white p-6 text-center">
      <TriangleAlert className="mx-auto size-8 text-brick-600" aria-hidden />
      <h1 className="mt-2 text-lg font-semibold">This page could not be loaded</h1>
      <p className="mt-1 text-sm text-ink-soft">The record may have been moved, or the server was briefly unavailable. Nothing was changed.</p>
      <button type="button" onClick={reset} className="mt-4 rounded-md border border-line-strong px-3 py-1.5 text-sm">
        Try again
      </button>
    </div>
  );
}
