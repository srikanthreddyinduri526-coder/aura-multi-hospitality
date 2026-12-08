import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { getLocale } from "../settings";
import { parseMoneyToMinor } from "@/lib/format";

const code = z.string().trim().min(2, "Enter a short code").max(16).regex(/^[A-Z0-9-]+$/, "Use capitals, digits and dashes");
const bool = z.union([z.literal("on"), z.literal("true"), z.literal(""), z.literal("false")]).optional().transform((v) => v === "on" || v === "true");

function uniqueGuard(err: unknown, field: string): never {
  if (isUniqueViolation(err)) throw validationError(`That ${field} is already in use.`, { [field]: ["Already in use"] });
  throw err;
}

export async function adminCatalog(actor: StaffActor) {
  await authorize(actor, "admin.config");
  const [departments, services, wards, labTests, medicines, settings] = await Promise.all([
    prisma.department.findMany({ orderBy: { name: "asc" }, include: { consultationItem: true, _count: { select: { staff: true } } } }),
    prisma.serviceItem.findMany({ orderBy: [{ category: "asc" }, { name: "asc" }] }),
    prisma.ward.findMany({
      orderBy: { name: "asc" },
      include: {
        department: { select: { name: true } },
        dailyItem: true,
        rooms: { orderBy: { name: "asc" }, include: { beds: { orderBy: { label: "asc" }, include: { assignments: { where: { endedAt: null }, select: { id: true } } } } } },
      },
    }),
    prisma.labTest.findMany({ orderBy: { name: "asc" }, include: { serviceItem: true } }),
    prisma.medicine.findMany({ orderBy: { name: "asc" } }),
    prisma.hospitalSetting.findUnique({ where: { id: 1 } }),
  ]);
  return { departments, services, wards, labTests, medicines, settings };
}

export const departmentInput = z.object({
  code,
  name: z.string().trim().min(2).max(80),
  kind: z.enum(["CLINICAL", "LABORATORY", "PHARMACY", "NURSING", "ADMINISTRATIVE"]),
  acceptsAppointments: bool,
  consultationItemId: z.string().optional(),
});

export async function saveDepartment(actor: StaffActor, id: string | null, raw: unknown) {
  await authorize(actor, "admin.config");
  const input = departmentInput.parse(raw);
  const data = { ...input, consultationItemId: input.consultationItemId || null };
  try {
    const d = id ? await prisma.department.update({ where: { id }, data }) : await prisma.department.create({ data });
    await audit({ actor: asAuditActor(actor), action: id ? "admin.department_update" : "admin.department_create", entityType: "Department", entityId: d.id });
  } catch (err) {
    uniqueGuard(err, "code");
  }
}

export async function setDepartmentActive(actor: StaffActor, id: string, active: boolean) {
  await authorize(actor, "admin.config");
  await prisma.department.update({ where: { id }, data: { active } });
  await audit({ actor: asAuditActor(actor), action: "admin.department_active", entityType: "Department", entityId: id, details: { active } });
}

export const serviceInput = z.object({
  code,
  name: z.string().trim().min(2).max(120),
  category: z.enum(["CONSULTATION", "LABORATORY", "RADIOLOGY", "PHARMACY", "ROOM", "PROCEDURE", "NURSING", "OTHER"]),
  price: z.string().trim().min(1, "Enter the price"),
  active: bool,
});

export async function saveService(actor: StaffActor, id: string | null, raw: unknown) {
  await authorize(actor, "admin.config");
  const input = serviceInput.parse(raw);
  const { currency } = await getLocale();
  const priceMinor = parseMoneyToMinor(input.price, currency);
  if (priceMinor === null) throw validationError("Enter a valid price.", { price: ["Invalid amount"] });
  const before = id ? await prisma.serviceItem.findUnique({ where: { id } }) : null;
  try {
    const s = id
      ? await prisma.serviceItem.update({ where: { id }, data: { code: input.code, name: input.name, category: input.category, priceMinor, active: input.active } })
      : await prisma.serviceItem.create({ data: { code: input.code, name: input.name, category: input.category, priceMinor, active: true } });
    // Price changes affect future charges only; existing charges keep their captured price.
    await audit({
      actor: asAuditActor(actor),
      action: id ? "admin.service_update" : "admin.service_create",
      entityType: "ServiceItem",
      entityId: s.id,
      details: { priceBefore: before?.priceMinor ?? null, priceAfter: priceMinor },
    });
  } catch (err) {
    uniqueGuard(err, "code");
  }
}

export const wardInput = z.object({
  code,
  name: z.string().trim().min(2).max(80),
  departmentId: z.string().optional(),
  dailyItemId: z.string().optional(),
});

export async function saveWard(actor: StaffActor, id: string | null, raw: unknown) {
  await authorize(actor, "admin.config");
  const input = wardInput.parse(raw);
  const data = { ...input, departmentId: input.departmentId || null, dailyItemId: input.dailyItemId || null };
  try {
    const w = id ? await prisma.ward.update({ where: { id }, data }) : await prisma.ward.create({ data });
    await audit({ actor: asAuditActor(actor), action: id ? "admin.ward_update" : "admin.ward_create", entityType: "Ward", entityId: w.id });
  } catch (err) {
    uniqueGuard(err, "code");
  }
}

export async function addRoom(actor: StaffActor, wardId: string, nameRaw: string) {
  await authorize(actor, "admin.config");
  const name = z.string().trim().min(1, "Enter the room name").max(40).parse(nameRaw);
  try {
    const r = await prisma.room.create({ data: { wardId, name } });
    await audit({ actor: asAuditActor(actor), action: "admin.room_create", entityType: "Room", entityId: r.id });
  } catch (err) {
    uniqueGuard(err, "name");
  }
}

export async function addBeds(actor: StaffActor, roomId: string, labelsRaw: string) {
  await authorize(actor, "admin.config");
  const labels = labelsRaw.split(/[,\s]+/).map((s) => s.trim()).filter(Boolean);
  if (!labels.length || labels.some((l) => l.length > 12)) throw validationError("Enter bed labels separated by commas.", { labels: ["Invalid"] });
  const room = await prisma.room.findUnique({ where: { id: roomId } });
  if (!room) throw notFoundError("Room");
  const res = await prisma.bed.createMany({ data: labels.map((label) => ({ roomId, label })), skipDuplicates: true });
  await audit({ actor: asAuditActor(actor), action: "admin.beds_create", entityType: "Room", entityId: roomId, details: { created: res.count } });
  return res.count;
}

export const settingsInput = z.object({
  name: z.string().trim().min(3).max(120),
  shortName: z.string().trim().min(2).max(40),
  addressLine: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(40).optional(),
  currency: z.string().trim().regex(/^[A-Z]{3}$/, "Use an ISO currency code such as INR or USD"),
  currencyLocale: z.string().trim().min(2).max(20),
  timezone: z.string().trim().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Unknown time zone"),
});

export async function saveSettings(actor: StaffActor, raw: unknown) {
  await authorize(actor, "admin.config");
  const input = settingsInput.parse(raw);
  const before = await prisma.hospitalSetting.findUnique({ where: { id: 1 } });
  if (before && before.currency !== input.currency) {
    const money = await prisma.charge.count();
    if (money > 0) throw stateError("The currency cannot change once charges exist — amounts are stored in that currency's minor units.");
  }
  await prisma.hospitalSetting.upsert({ where: { id: 1 }, create: { id: 1, ...input }, update: input });
  await audit({ actor: asAuditActor(actor), action: "admin.settings_update", entityType: "HospitalSetting", entityId: "1", details: { timezone: input.timezone, currency: input.currency } });
}

export const labTestInput = z.object({
  code,
  name: z.string().trim().min(2).max(120),
  specimen: z.string().trim().min(2).max(40),
  unit: z.string().trim().max(20).optional(),
  refLow: z.union([z.literal(""), z.coerce.number()]).optional(),
  refHigh: z.union([z.literal(""), z.coerce.number()]).optional(),
  refText: z.string().trim().max(80).optional(),
  serviceItemId: z.string().min(1, "Choose the billing item"),
});

export async function saveLabTest(actor: StaffActor, raw: unknown) {
  await authorize(actor, "admin.config");
  const i = labTestInput.parse(raw);
  try {
    const t = await prisma.labTest.create({
      data: {
        code: i.code,
        name: i.name,
        specimen: i.specimen,
        unit: i.unit || null,
        refLow: i.refLow === "" || i.refLow === undefined ? null : i.refLow,
        refHigh: i.refHigh === "" || i.refHigh === undefined ? null : i.refHigh,
        refText: i.refText || null,
        serviceItemId: i.serviceItemId,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "admin.labtest_create", entityType: "LabTest", entityId: t.id });
  } catch (err) {
    uniqueGuard(err, "code");
  }
}

export const medicineInput = z.object({
  code,
  name: z.string().trim().min(2).max(120),
  strength: z.string().trim().min(1).max(40),
  form: z.string().trim().min(2).max(30),
  unit: z.string().trim().min(1).max(20),
  unitPrice: z.string().trim().min(1, "Enter the unit price"),
  reorderLevel: z.coerce.number().int().min(0).max(100000),
});

export async function saveMedicine(actor: StaffActor, raw: unknown) {
  await authorize(actor, ["admin.config", "pharmacy.stock"]);
  const i = medicineInput.parse(raw);
  const { currency } = await getLocale();
  const unitPriceMinor = parseMoneyToMinor(i.unitPrice, currency);
  if (unitPriceMinor === null) throw validationError("Enter a valid price.", { unitPrice: ["Invalid amount"] });
  try {
    const m = await prisma.medicine.create({
      data: { code: i.code, name: i.name, strength: i.strength, form: i.form, unit: i.unit, unitPriceMinor, reorderLevel: i.reorderLevel },
    });
    await audit({ actor: asAuditActor(actor), action: "admin.medicine_create", entityType: "Medicine", entityId: m.id });
  } catch (err) {
    uniqueGuard(err, "code");
  }
}
