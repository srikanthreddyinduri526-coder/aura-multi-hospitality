import { randomUUID } from "node:crypto";
import { prisma } from "@/server/db";
import { loadPatientActor, loadStaffActor, type PatientActor, type StaffActor } from "@/server/actor";
import { DomainError } from "@/server/errors";
import { utcToZonedLocal } from "@/lib/format";

export { prisma };

/** Loads a seeded staff member as the services see them, optionally with a fresh step-up. */
export async function staff(email: string, opts: { steppedUp?: boolean } = {}): Promise<StaffActor> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const a = await loadStaffActor(user.id, { id: `test-${randomUUID()}`, stepUpAt: opts.steppedUp ? new Date() : null });
  if (!a) throw new Error(`No active staff actor for ${email}`);
  return a;
}

export async function patientActor(email: string): Promise<PatientActor> {
  const user = await prisma.user.findUniqueOrThrow({ where: { email } });
  const a = await loadPatientActor(user.id, { id: `test-${randomUUID()}` });
  if (!a) throw new Error(`No active patient actor for ${email}`);
  return a;
}

export const key = () => randomUUID();

/** A "YYYY-MM-DDTHH:mm" hospital-local time `days` ahead at `hour:minute`. */
export function localSlot(days: number, hour: number, minute = 0): string {
  const d = new Date(Date.now() + days * 86400_000);
  const local = utcToZonedLocal(d, "Asia/Kolkata").slice(0, 10);
  return `${local}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

/** Asserts that a promise rejects with a DomainError of the given code. */
export async function expectDomainError(p: Promise<unknown>, code: DomainError["code"]): Promise<DomainError> {
  try {
    await p;
  } catch (err) {
    if (err instanceof DomainError && err.code === code) return err;
    throw new Error(`Expected DomainError ${code}, got ${err instanceof Error ? `${err.constructor.name}: ${err.message}` : String(err)}`);
  }
  throw new Error(`Expected DomainError ${code}, but the call succeeded`);
}

let n = 0;
/** Unique synthetic patient demographics. */
export function newPatientInput(over: Record<string, string> = {}) {
  n += 1;
  const tag = randomUUID().slice(0, 6);
  return {
    firstName: `Test${tag}`,
    lastName: `Patient${n}`,
    dateOfBirth: `${1950 + Math.floor(Math.random() * 50)}-0${1 + Math.floor(Math.random() * 9)}-1${Math.floor(Math.random() * 9)}`,
    sex: "FEMALE",
    phone: `+91 90000 ${String(10000 + Math.floor(Math.random() * 89999))}`,
    idempotencyKey: key(),
    ...over,
  };
}
