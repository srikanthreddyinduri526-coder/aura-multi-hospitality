"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Clock } from "lucide-react";
import { keepAliveAction, signOutAction } from "@/app/actions/auth";
import { buttonClass } from "./ui";

/** Minimum gap between keep-alive requests caused by ordinary typing and clicking. */
const PING_INTERVAL_MS = 60_000;

type Status = { state: "active" | "locked" | "signed-out"; remainingMs: number };

/**
 * Client half of the staff idle-session expiry. The server decides when a session
 * is locked; this component only warns ahead of time and moves the screen to the
 * lock page when the server reports the session locked.
 *
 * - Activity is reported only after real keyboard or pointer input (at most once a
 *   minute) or the "Stay signed in" button. Timers never report activity.
 * - Before warning or locking it asks the read-only status endpoint, so activity
 *   in another tab or a submitted form is taken into account.
 */
export function IdleGuard({ initialRemainingMs, warnBeforeMs }: { initialRemainingMs: number; warnBeforeMs: number }) {
  const deadline = useRef(Number.POSITIVE_INFINITY);
  const lastPing = useRef(0);
  const checking = useRef(false);
  const [warning, setWarning] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const stayButton = useRef<HTMLButtonElement>(null);

  const leave = useCallback((state: Status["state"]) => {
    const here = window.location.pathname + window.location.search;
    window.location.assign(state === "locked" ? `/staff/locked?next=${encodeURIComponent(here)}` : "/staff/sign-in");
  }, []);

  const apply = useCallback(
    (s: Status) => {
      if (s.state !== "active") return leave(s.state);
      deadline.current = Date.now() + s.remainingMs;
      if (s.remainingMs > warnBeforeMs) setWarning(false);
    },
    [leave, warnBeforeMs],
  );

  const ping = useCallback(async () => {
    lastPing.current = Date.now();
    try {
      const res = await keepAliveAction();
      if (res.ok) apply({ state: "active", remainingMs: (res.data as { remainingMs: number }).remainingMs });
      else apply(await fetchStatus());
    } catch {
      /* network trouble: the server still enforces the limit */
    }
  }, [apply]);

  // The server's remaining time, anchored to this browser's clock on mount.
  useEffect(() => {
    deadline.current = Date.now() + initialRemainingMs;
  }, [initialRemainingMs]);

  // Real user input counts as activity, throttled.
  useEffect(() => {
    const onInput = (e: Event) => {
      if (!e.isTrusted) return;
      if (Date.now() - lastPing.current < PING_INTERVAL_MS) return;
      if (deadline.current <= Date.now()) return; // already expired: the server decides
      void ping();
    };
    window.addEventListener("pointerdown", onInput, { capture: true, passive: true });
    window.addEventListener("keydown", onInput, { capture: true, passive: true });
    return () => {
      window.removeEventListener("pointerdown", onInput, { capture: true });
      window.removeEventListener("keydown", onInput, { capture: true });
    };
  }, [ping]);

  // Local countdown; the network is used only near the warning and lock points.
  useEffect(() => {
    const tick = async () => {
      const remaining = deadline.current - Date.now();
      setSecondsLeft(Math.max(0, Math.ceil(remaining / 1000)));
      if (remaining > warnBeforeMs || checking.current) return;
      checking.current = true;
      try {
        const status = await fetchStatus();
        apply(status);
        if (status.state === "active" && status.remainingMs <= warnBeforeMs) setWarning(true);
      } catch {
        if (remaining <= 0) leave("locked");
      } finally {
        // Re-check at most every 10 s while inside the warning window.
        setTimeout(() => (checking.current = false), 10_000);
      }
    };
    const id = window.setInterval(tick, 1000);
    const onVisible = () => document.visibilityState === "visible" && void tick();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [apply, leave, warnBeforeMs]);

  useEffect(() => {
    if (warning) stayButton.current?.focus();
  }, [warning]);

  if (!warning) return null;
  const mm = Math.floor(secondsLeft / 60);
  const ss = String(secondsLeft % 60).padStart(2, "0");
  return (
    <div className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-ink/40 px-4">
      <div role="alertdialog" aria-modal="true" aria-labelledby="idle-title" aria-describedby="idle-desc" className="w-full max-w-sm rounded-md border border-line bg-white p-5 shadow-lg">
        <h2 id="idle-title" className="flex items-center gap-2 text-base font-semibold">
          <Clock className="size-5 text-saffron-700" aria-hidden /> Still there?
        </h2>
        <p id="idle-desc" className="mt-2 text-sm text-ink-soft">
          For patient privacy this session locks after a period of inactivity. It will lock in{" "}
          <strong className="tabular-nums text-ink" aria-live="polite">
            {mm}:{ss}
          </strong>
          . Unsaved entries on this page will be lost.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button ref={stayButton} type="button" className={buttonClass("primary", "md")} onClick={() => void ping()}>
            Stay signed in
          </button>
          <form action={signOutAction}>
            <input type="hidden" name="portal" value="staff" />
            <button type="submit" className={buttonClass("secondary", "md")}>
              Sign out now
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}

async function fetchStatus(): Promise<Status> {
  const res = await fetch("/api/session/idle", { cache: "no-store", credentials: "same-origin" });
  if (!res.ok) throw new Error("status unavailable");
  return (await res.json()) as Status;
}
