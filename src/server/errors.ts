export type FieldErrors = Record<string, string[]>;

export type DomainErrorCode =
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION"
  | "CONFLICT"
  | "STATE"
  | "RATE_LIMITED"
  | "UNAUTHENTICATED";

/** An expected, user-presentable failure. Messages must not leak other patients' data. */
export class DomainError extends Error {
  constructor(
    public code: DomainErrorCode,
    message: string,
    public fieldErrors?: FieldErrors,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export const forbiddenError = () =>
  new DomainError("FORBIDDEN", "You do not have permission to perform this action.");
export const notFoundError = (what = "Record") => new DomainError("NOT_FOUND", `${what} not found.`);
export const stateError = (message: string) => new DomainError("STATE", message);
export const conflictError = (message: string) => new DomainError("CONFLICT", message);
export const validationError = (message: string, fieldErrors?: FieldErrors) =>
  new DomainError("VALIDATION", message, fieldErrors);

/** Postgres / Prisma error helpers. */
export function pgCode(err: unknown): string | undefined {
  const e = err as { code?: string; meta?: { code?: string; driverAdapterError?: { cause?: { originalCode?: string; code?: string } } }; cause?: { code?: string } };
  return (
    e?.meta?.driverAdapterError?.cause?.originalCode ??
    e?.meta?.code ??
    e?.cause?.code ??
    e?.code
  );
}

export function isUniqueViolation(err: unknown): boolean {
  const code = pgCode(err);
  return code === "P2002" || code === "23505";
}

export function isExclusionViolation(err: unknown): boolean {
  const s = String((err as Error)?.message ?? "");
  return pgCode(err) === "23P01" || s.includes("23P01") || s.includes("appointment_no_clinician_overlap");
}

export function isCheckViolation(err: unknown): boolean {
  const s = String((err as Error)?.message ?? "");
  return pgCode(err) === "23514" || s.includes("23514") || s.includes("violates check constraint");
}

export function constraintName(err: unknown): string {
  const s = JSON.stringify((err as { meta?: unknown })?.meta ?? {}) + String((err as Error)?.message ?? "");
  const known = [
    "appointment_no_clinician_overlap",
    "admission_one_active_per_patient",
    "bed_assignment_one_open_per_bed",
    "bed_assignment_one_open_per_admission",
    "stock_batch_non_negative",
    "prescription_item_quantities",
    "invoice_paid_within_total",
  ];
  return known.find((k) => s.includes(k)) ?? "";
}
