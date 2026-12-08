import "server-only";
import { forbidden, notFound, redirect } from "next/navigation";
import { DomainError } from "./errors";
import { cleanText } from "./clean-text";

/** Maps expected service failures to the right page response. */
export async function load<T>(fn: () => Promise<T>, signInPath = "/staff/sign-in"): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof DomainError) {
      if (err.code === "NOT_FOUND") notFound();
      if (err.code === "FORBIDDEN") forbidden();
      if (err.code === "UNAUTHENTICATED") redirect(signInPath);
    }
    throw err;
  }
}

export type SP = Promise<Record<string, string | string[] | undefined>>;

export function one(v: string | string[] | undefined): string | undefined {
  const s = Array.isArray(v) ? v[0] : v;
  return s === undefined ? undefined : cleanText(s);
}

export function pageNum(v: string | string[] | undefined): number {
  const n = Number(one(v));
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

/** Current time offset by `ms`. Kept out of components so render code stays pure. */
export function fromNow(ms: number): Date {
  return new Date(Date.now() + ms);
}
