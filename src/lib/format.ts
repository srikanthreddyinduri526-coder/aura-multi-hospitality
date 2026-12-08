// Presentation helpers shared by server and client components.

export type HospitalLocale = { currency: string; currencyLocale: string; timezone: string };

export const DEFAULT_LOCALE: HospitalLocale = {
  currency: "INR",
  currencyLocale: "en-IN",
  timezone: "Asia/Kolkata",
};

export function minorDigits(currency: string): number {
  return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
}

export function formatMoney(minor: number, loc: HospitalLocale = DEFAULT_LOCALE): string {
  const digits = minorDigits(loc.currency);
  return new Intl.NumberFormat(loc.currencyLocale, {
    style: "currency",
    currency: loc.currency,
    minimumFractionDigits: digits,
  }).format(minor / 10 ** digits);
}

/** Parse a user-typed decimal amount into integer minor units without float drift. */
export function parseMoneyToMinor(input: string, currency: string): number | null {
  const digits = minorDigits(currency);
  const s = input.trim().replace(/,/g, "");
  const re = digits === 0 ? /^\d+$/ : new RegExp(`^\\d+(\\.\\d{1,${digits}})?$`);
  if (!re.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const n = Number(whole) * 10 ** digits + Number((frac + "0".repeat(digits)).slice(0, digits) || "0");
  return Number.isSafeInteger(n) ? n : null;
}

export function formatDateTime(d: Date | string | null | undefined, loc: HospitalLocale = DEFAULT_LOCALE): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: loc.timezone,
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(d));
}

export function formatDate(d: Date | string | null | undefined, loc: HospitalLocale = DEFAULT_LOCALE): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: loc.timezone,
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(new Date(d));
}

/** Calendar dates stored as @db.Date are UTC midnight — format them in UTC. */
export function formatCalendarDate(d: Date | string | null | undefined): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", day: "2-digit", month: "short", year: "numeric" }).format(
    new Date(d),
  );
}

export function formatTime(d: Date | string | null | undefined, loc: HospitalLocale = DEFAULT_LOCALE): string {
  if (!d) return "—";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: loc.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(new Date(d));
}

export function ageFrom(dob: Date | string, now = new Date()): number {
  const b = new Date(dob);
  let age = now.getUTCFullYear() - b.getUTCFullYear();
  const m = now.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

export function sexShort(sex: string): string {
  return ({ FEMALE: "F", MALE: "M", OTHER: "O", UNKNOWN: "U" } as Record<string, string>)[sex] ?? "U";
}

export function minutesSince(d: Date | string, now = new Date()): number {
  return Math.max(0, Math.round((now.getTime() - new Date(d).getTime()) / 60000));
}

const ACRONYMS = new Set(["UPI", "ICU", "OPD", "IPD", "MRN", "MFA", "OTP"]);

export function humanize(s: string): string {
  return s
    .split("_")
    .map((w, i) => (ACRONYMS.has(w.toUpperCase()) ? w.toUpperCase() : i === 0 ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase()))
    .join(" ");
}

/** The calendar date (YYYY-MM-DD) of an instant in the hospital timezone. */
export function hospitalDateKey(d: Date, timezone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return parts; // en-CA yields YYYY-MM-DD
}

/** Convert a wall-clock "YYYY-MM-DDTHH:mm" in the hospital timezone to a UTC Date. */
export function zonedLocalToUtc(local: string, timezone: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!m) return null;
  const [, y, mo, d, h, mi] = m.map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  // offset of the timezone at that instant
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const offsetAt = (t: number) => {
    const p = Object.fromEntries(fmt.formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - t;
  };
  const off1 = offsetAt(guess);
  const t = guess - off1;
  const off2 = offsetAt(t);
  return new Date(guess - off2);
}

/** Inverse of zonedLocalToUtc, for <input type="datetime-local"> default values. */
export function utcToZonedLocal(d: Date | string, timezone: string): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(d)).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
