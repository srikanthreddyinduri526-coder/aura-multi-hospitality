import "server-only";
import { z } from "zod";
import { prisma } from "../db";
import { asAuditActor, authorize, type StaffActor } from "../actor";
import { audit } from "../audit";
import { DomainError, isUniqueViolation, notFoundError, stateError, validationError } from "../errors";
import { getLocale } from "../settings";
import { parseMoneyToMinor, hospitalDateKey } from "@/lib/format";

/** Loads employee records, shift roster, attendance logs, and payroll runs. */
export async function hrDashboard(actor: StaffActor) {
  await authorize(actor, ["hr.manage", "hr.payroll_view"]);
  const { timezone } = await getLocale();
  const todayKey = hospitalDateKey(new Date(), timezone);
  const todayDate = new Date(todayKey + "T00:00:00Z");

  const [employees, staffWithoutHr, rosters, attendanceToday, payrollRuns, departments] = await Promise.all([
    prisma.employeeRecord.findMany({
      orderBy: { employeeCode: "asc" },
      include: { staff: { select: { id: true, displayName: true, roles: true, department: { select: { name: true } } } } },
    }),
    prisma.staffProfile.findMany({
      where: { employeeRecord: null },
      orderBy: { displayName: "asc" },
      select: { id: true, displayName: true, title: true },
    }),
    prisma.shiftRoster.findMany({
      orderBy: [{ shiftDate: "desc" }, { shiftType: "asc" }],
      take: 40,
      include: { staff: { select: { displayName: true } }, department: { select: { name: true } } },
    }),
    prisma.attendanceLog.findMany({
      where: { date: todayDate },
      orderBy: { createdAt: "desc" },
      include: { staff: { select: { displayName: true } } },
    }),
    prisma.payrollRun.findMany({
      orderBy: [{ year: "desc" }, { month: "desc" }],
      take: 12,
      include: { slips: { include: { staff: { select: { displayName: true } } } } },
    }),
    prisma.department.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return { todayKey, employees, staffWithoutHr, rosters, attendanceToday, payrollRuns, departments };
}

export const employeeInput = z.object({
  staffId: z.string().min(1),
  employeeCode: z.string().trim().min(2).max(20).regex(/^[A-Z0-9-]+$/),
  designation: z.string().trim().min(2).max(100),
  employmentType: z.enum(["FULL_TIME", "PART_TIME", "CONSULTANT", "CONTRACT"]),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  baseSalary: z.string().trim().min(1),
  allowances: z.string().optional(),
  deductions: z.string().optional(),
});

export async function saveEmployeeRecord(actor: StaffActor, raw: unknown) {
  await authorize(actor, "hr.manage");
  const input = employeeInput.parse(raw);
  const { currency } = await getLocale();
  const baseSalaryMinor = parseMoneyToMinor(input.baseSalary, currency);
  const allowancesMinor = input.allowances?.trim() ? parseMoneyToMinor(input.allowances, currency) : 0;
  const deductionsMinor = input.deductions?.trim() ? parseMoneyToMinor(input.deductions, currency) : 0;
  if (baseSalaryMinor === null || baseSalaryMinor <= 0 || allowancesMinor === null || deductionsMinor === null) {
    throw validationError("Enter valid positive salary amounts.");
  }

  try {
    const rec = await prisma.employeeRecord.create({
      data: {
        staffId: input.staffId,
        employeeCode: input.employeeCode,
        designation: input.designation,
        employmentType: input.employmentType,
        joiningDate: new Date(input.joiningDate + "T00:00:00Z"),
        baseSalaryMinor,
        allowancesMinor,
        deductionsMinor,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "hr.employee_create", entityType: "EmployeeRecord", entityId: rec.id });
    return rec;
  } catch (err) {
    if (isUniqueViolation(err)) throw validationError("Employee code or staff profile already has an HR record.");
    throw err;
  }
}

export const rosterInput = z.object({
  staffId: z.string().min(1),
  departmentId: z.string().optional(),
  shiftDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  shiftType: z.enum(["MORNING", "EVENING", "NIGHT", "ON_CALL"]),
  notes: z.string().trim().max(200).optional(),
});

export async function assignShift(actor: StaffActor, raw: unknown) {
  await authorize(actor, "hr.manage");
  const input = rosterInput.parse(raw);
  try {
    const shift = await prisma.shiftRoster.create({
      data: {
        staffId: input.staffId,
        departmentId: input.departmentId || null,
        shiftDate: new Date(input.shiftDate + "T00:00:00Z"),
        shiftType: input.shiftType,
        notes: input.notes || null,
        createdById: actor.userId,
      },
    });
    await audit({ actor: asAuditActor(actor), action: "hr.shift_assign", entityType: "ShiftRoster", entityId: shift.id });
    return shift;
  } catch (err) {
    if (isUniqueViolation(err)) throw stateError("That shift is already assigned for this staff member on that date.");
    throw err;
  }
}

export const attendanceInput = z.object({
  staffId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  status: z.enum(["PRESENT", "ABSENT", "HALF_DAY", "ON_LEAVE"]),
  checkInNote: z.string().trim().max(200).optional(),
});

export async function markAttendance(actor: StaffActor, raw: unknown) {
  await authorize(actor, "hr.manage");
  const input = attendanceInput.parse(raw);
  const d = new Date(input.date + "T00:00:00Z");
  const log = await prisma.attendanceLog.upsert({
    where: { staffId_date: { staffId: input.staffId, date: d } },
    create: { staffId: input.staffId, date: d, status: input.status, checkInNote: input.checkInNote || null, recordedById: actor.userId },
    update: { status: input.status, checkInNote: input.checkInNote || null, recordedById: actor.userId },
  });
  await audit({ actor: asAuditActor(actor), action: "hr.attendance_mark", entityType: "AttendanceLog", entityId: log.id, details: { status: input.status } });
  return log;
}

export async function generatePayrollRun(actor: StaffActor, year: number, month: number) {
  await authorize(actor, "hr.manage");
  if (month < 1 || month > 12 || year < 2020 || year > 2100) throw validationError("Invalid payroll period.");
  const existing = await prisma.payrollRun.findUnique({ where: { year_month: { year, month } } });
  if (existing) throw stateError(`Payroll for ${year}-${String(month).padStart(2, "0")} has already been generated.`);

  const employees = await prisma.employeeRecord.findMany({ where: { active: true } });
  if (!employees.length) throw stateError("No active employee records found to run payroll.");

  const label = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, 1)));
  return prisma.$transaction(async (tx) => {
    let totalGrossMinor = 0;
    let totalNetMinor = 0;
    const slipsData = employees.map((e) => {
      const gross = e.baseSalaryMinor + e.allowancesMinor;
      const net = Math.max(0, gross - e.deductionsMinor);
      totalGrossMinor += gross;
      totalNetMinor += net;
      return {
        staffId: e.staffId,
        baseMinor: e.baseSalaryMinor,
        allowancesMinor: e.allowancesMinor,
        deductionsMinor: e.deductionsMinor,
        netMinor: net,
        daysPresent: 26,
      };
    });
    const run = await tx.payrollRun.create({
      data: {
        periodLabel: label,
        year,
        month,
        totalGrossMinor,
        totalNetMinor,
        staffCount: slipsData.length,
        generatedById: actor.userId,
        slips: { create: slipsData },
      },
    });
    await audit({ actor: asAuditActor(actor), action: "hr.payroll_generate", entityType: "PayrollRun", entityId: run.id, details: { periodLabel: label, staffCount: slipsData.length } }, tx);
    return run;
  });
}

export async function advancePayrollRun(actor: StaffActor, runId: string, nextStatus: "APPROVED" | "PAID") {
  await authorize(actor, "hr.manage", { entityType: "PayrollRun", entityId: runId });
  await prisma.$transaction(async (tx) => {
    const run = await tx.payrollRun.findUnique({ where: { id: runId } });
    if (!run) throw notFoundError("Payroll run");
    if (nextStatus === "APPROVED" && run.status !== "DRAFT") throw stateError("Only DRAFT payroll runs can be approved.");
    if (nextStatus === "PAID" && run.status !== "APPROVED") throw stateError("Approve the payroll run before marking it paid.");
    if (nextStatus === "APPROVED" && run.generatedById === actor.userId) {
      throw new DomainError("FORBIDDEN", "A different authorized staff member must approve the payroll run you generated.");
    }

    const expectedPrev = nextStatus === "APPROVED" ? "DRAFT" : "APPROVED";
    const updated = await tx.payrollRun.updateMany({
      where: { id: runId, status: expectedPrev },
      data: {
        status: nextStatus,
        approvedById: nextStatus === "APPROVED" ? actor.userId : run.approvedById,
        paidAt: nextStatus === "PAID" ? new Date() : run.paidAt,
      },
    });
    if (updated.count === 0) throw stateError("Payroll run status changed concurrently. Refresh and try again.");
    await audit({ actor: asAuditActor(actor), action: `hr.payroll_${nextStatus.toLowerCase()}`, entityType: "PayrollRun", entityId: runId }, tx);
  });
}
