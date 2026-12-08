import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { isUniqueViolation, notFoundError, validationError } from "../errors";
import { getLocale } from "../settings";
import { parseMoneyToMinor, hospitalDateKey, zonedLocalToUtc } from "@/lib/format";

const code = z.string().trim().min(2).max(20).regex(/^[A-Z0-9-]+$/, "Use capitals, digits and dashes");
const bool = z.union([z.boolean(), z.literal("on"), z.literal("true"), z.literal(""), z.literal("false")]).optional().transform((v) => v === true || v === "on" || v === "true");

/** Read-only hospital network, tariff schedules, and live operational KPIs for branch supervision. */
export async function networkOverview(actor: StaffActor) {
  await authorize(actor, ["branch.view", "branch.manage", "tariff.manage"]);
  const { timezone } = await getLocale();
  const todayKey = hospitalDateKey(new Date(), timezone);
  const dayStart = zonedLocalToUtc(`${todayKey}T00:00`, timezone)!;
  const dayEnd = new Date(dayStart.getTime() + 86400_000);

  const [branches, tariffPlans, services, activeAdmissions, openVisits, occupiedBeds, totalBeds, paymentsToday, outstandingAgg] =
    await Promise.all([
      prisma.hospitalBranch.findMany({ orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }),
      prisma.tariffPlan.findMany({
        orderBy: { name: "asc" },
        include: { rates: { include: { serviceItem: { select: { id: true, code: true, name: true, priceMinor: true } } }, orderBy: { serviceItem: { name: "asc" } } } },
      }),
      prisma.serviceItem.findMany({ where: { active: true }, orderBy: { name: "asc" } }),
      prisma.admission.count({ where: { status: "ACTIVE" } }),
      prisma.visit.count({ where: { status: { in: ["WAITING", "IN_CONSULTATION"] } } }),
      prisma.bedAssignment.count({ where: { endedAt: null } }),
      prisma.bed.count({ where: { outOfService: false, room: { ward: { active: true } } } }),
      prisma.payment.aggregate({ where: { receivedAt: { gte: dayStart, lt: dayEnd }, reversedAt: null }, _sum: { amountMinor: true } }),
      prisma.invoice.aggregate({ where: { status: { in: ["ISSUED", "PARTIALLY_PAID"] } }, _sum: { totalMinor: true, paidMinor: true } }),
    ]);

  return {
    branches,
    tariffPlans,
    services,
    ops: {
      activeAdmissions,
      openVisits,
      occupiedBeds,
      totalBeds,
      paymentsTodayMinor: paymentsToday._sum.amountMinor ?? 0,
      outstandingMinor: (outstandingAgg._sum.totalMinor ?? 0) - (outstandingAgg._sum.paidMinor ?? 0),
    },
  };
}

export const branchInput = z.object({
  code,
  name: z.string().trim().min(2).max(120),
  city: z.string().trim().min(2).max(80),
  state: z.string().trim().min(2).max(80),
  phone: z.string().trim().max(24).optional(),
  hfrId: z.string().trim().max(40).optional(),
  bedCapacity: z.coerce.number().int().min(1).max(5000),
  isPrimary: bool,
  active: bool,
});

/** Creates or updates a hospital branch in the network. */
export async function saveBranch(actor: StaffActor, id: string | null, raw: unknown) {
  await authorize(actor, "branch.manage");
  const input = branchInput.parse(raw);
  try {
    const b = id
      ? await prisma.hospitalBranch.update({ where: { id }, data: { ...input, phone: input.phone || null, hfrId: input.hfrId || null } })
      : await prisma.hospitalBranch.create({ data: { ...input, phone: input.phone || null, hfrId: input.hfrId || null } });
    await audit({ actor: asAuditActor(actor), action: id ? "network.branch_update" : "network.branch_create", entityType: "HospitalBranch", entityId: b.id });
    return b;
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("That branch code is already in use.", { code: ["Already in use"] });
    throw err;
  }
}

export const tariffPlanInput = z.object({
  code,
  name: z.string().trim().min(2).max(120),
  payerType: z.enum(["CASH", "TPA", "PMJAY", "CGHS", "CORPORATE"]),
  discountPercent: z.coerce.number().int().min(0).max(100),
  markupPercent: z.coerce.number().int().min(0).max(200),
  notes: z.string().trim().max(300).optional(),
  active: bool,
});

/** Creates or updates a pricing/tariff plan (Cash, TPA, PM-JAY, CGHS, Corporate). */
export async function saveTariffPlan(actor: StaffActor, id: string | null, raw: unknown) {
  await authorize(actor, "tariff.manage");
  const input = tariffPlanInput.parse(raw);
  try {
    const p = id
      ? await prisma.tariffPlan.update({ where: { id }, data: { ...input, notes: input.notes || null } })
      : await prisma.tariffPlan.create({ data: { ...input, notes: input.notes || null } });
    await audit({ actor: asAuditActor(actor), action: id ? "network.tariff_update" : "network.tariff_create", entityType: "TariffPlan", entityId: p.id });
    return p;
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("That tariff code is already in use.", { code: ["Already in use"] });
    throw err;
  }
}

export const tariffRateInput = z.object({
  planId: z.string().min(1),
  serviceItemId: z.string().min(1),
  rate: z.string().trim().min(1, "Enter rate"),
});

/** Sets an explicit service price override on a tariff plan. */
export async function setTariffRate(actor: StaffActor, raw: unknown) {
  await authorize(actor, "tariff.manage");
  const input = tariffRateInput.parse(raw);
  const { currency } = await getLocale();
  const rateMinor = parseMoneyToMinor(input.rate, currency);
  if (rateMinor === null) throw validationError("Enter a valid rate.", { rate: ["Invalid amount"] });
  const [plan, item] = await Promise.all([
    prisma.tariffPlan.findUnique({ where: { id: input.planId } }),
    prisma.serviceItem.findUnique({ where: { id: input.serviceItemId } }),
  ]);
  if (!plan) throw notFoundError("Tariff plan");
  if (!item) throw notFoundError("Service item");
  const r = await prisma.tariffRate.upsert({
    where: { planId_serviceItemId: { planId: input.planId, serviceItemId: input.serviceItemId } },
    create: { planId: input.planId, serviceItemId: input.serviceItemId, rateMinor },
    update: { rateMinor },
  });
  await audit({ actor: asAuditActor(actor), action: "network.tariff_rate", entityType: "TariffRate", entityId: r.id, details: { plan: plan.code, service: item.code, rateMinor } });
  return r;
}
