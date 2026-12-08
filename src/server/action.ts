import "server-only";
import { unstable_rethrow } from "next/navigation";
import { ZodError, type ZodType } from "zod";
import { DomainError, type FieldErrors } from "./errors";
import { cleanText } from "./clean-text";

export type ActionResult<T = unknown> =
  | { ok: true; message?: string; data?: T; redirectTo?: string }
  | { ok: false; error: string; fieldErrors?: FieldErrors; data?: T };

export function zodFieldErrors(err: ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of err.issues) {
    const key = issue.path.join(".") || "_form";
    (out[key] ??= []).push(issue.message);
  }
  return out;
}

/**
 * Runs a mutation and converts expected failures into a result the form can
 * display without losing what the user typed.
 */
export async function runAction<T>(fn: () => Promise<ActionResult<T> | void>): Promise<ActionResult<T>> {
  try {
    const r = await fn();
    return r ?? { ok: true };
  } catch (err) {
    unstable_rethrow(err);
    if (err instanceof DomainError) return { ok: false, error: err.message, fieldErrors: err.fieldErrors };
    if (err instanceof ZodError) {
      return { ok: false, error: "Please correct the highlighted fields.", fieldErrors: zodFieldErrors(err) };
    }
    console.error("[action] unexpected failure:", (err as Error)?.name, (err as Error)?.message?.slice(0, 300));
    return { ok: false, error: "The change could not be saved and nothing was changed. Please try again." };
  }
}

/** FormData → plain object; keys ending in [] collect arrays. */
export function formToObject(fd: FormData): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [k, raw] of fd.entries()) {
    if (typeof raw !== "string") continue;
    const v = cleanText(raw);
    if (k.endsWith("[]")) {
      const key = k.slice(0, -2);
      ((out[key] ??= []) as string[]).push(v);
    } else out[k] = v;
  }
  return out;
}

export function parseForm<T>(schema: ZodType<T>, fd: FormData): T {
  return schema.parse(formToObject(fd));
}
