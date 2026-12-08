import { describe, expect, it } from "vitest";
import { newPatientInput, patientActor, staff } from "./support/fixtures";
import { enumParam } from "@/server/enum-param";
import { humanize } from "@/lib/format";
import { LabOrderStatus } from "@/generated/prisma/enums";
import * as lab from "@/server/services/lab";
import * as op from "@/server/services/outpatient";
import * as pharmacy from "@/server/services/pharmacy";
import * as billing from "@/server/services/billing";
import * as sec from "@/server/services/security";
import * as portal from "@/server/services/portal";
import { checkPossibleDuplicates } from "@/server/services/patients";

describe("query-string filters", () => {
  it("enumParam accepts only real enum members", () => {
    expect(enumParam(LabOrderStatus, "RELEASED")).toBe("RELEASED");
    expect(enumParam(LabOrderStatus, "released")).toBeUndefined();
    expect(enumParam(LabOrderStatus, "TO_COLLECT")).toBeUndefined();
    expect(enumParam(LabOrderStatus, "")).toBeUndefined();
    expect(enumParam(LabOrderStatus, undefined)).toBeUndefined();
  });

  it("unknown filter values are ignored instead of reaching the database", async () => {
    const labLead = await staff("lab.lead@riverbend.test");
    const open = await lab.labQueue(labLead, {});
    const bogus = await lab.labQueue(labLead, { status: "TO_COLLECT", priority: "NOPE" });
    expect(bogus.total).toBe(open.total);

    const reception = await staff("reception@riverbend.test");
    await expect(op.listAppointments(reception, { status: "BOGUS" })).resolves.toBeDefined();
    await expect(op.listQueue(reception, { status: "BOGUS" })).resolves.toBeDefined();

    const pharmacist = await staff("pharmacy@riverbend.test");
    await expect(pharmacy.prescriptionQueue(pharmacist, { status: "BOGUS" })).resolves.toBeDefined();
    await expect(pharmacy.stockMovements(pharmacist, { type: "BOGUS" })).resolves.toBeDefined();

    const cashier = await staff("cashier@riverbend.test");
    await expect(billing.listInvoices(cashier, { status: "BOGUS" })).resolves.toBeDefined();

    const admin = await staff("admin@riverbend.test", { steppedUp: true });
    await expect(sec.listAuditEvents(admin, { outcome: "BOGUS" })).resolves.toBeDefined();
    await expect(sec.listStaff(admin, { status: "BOGUS", role: "NOPE" })).resolves.toBeDefined();

    const anita = await patientActor("anita.sharma@patient.test");
    const all = await portal.myDocuments(anita);
    expect(await portal.myDocuments(anita, "BOGUS")).toHaveLength(all.length);
  });
});

describe("registration duplicate pre-check", () => {
  it("finds an existing record with the same name and date of birth before anything is saved", async () => {
    const reception = await staff("reception@riverbend.test");
    const anita = await patientActor("anita.sharma@patient.test");
    const { prisma } = await import("./support/fixtures");
    const p = await prisma.patient.findUniqueOrThrow({ where: { id: anita.patientId } });
    const matches = await checkPossibleDuplicates(
      reception,
      newPatientInput({ firstName: p.firstName, lastName: p.lastName, dateOfBirth: p.dateOfBirth.toISOString().slice(0, 10) }),
    );
    expect(matches.map((m) => m.id)).toContain(p.id);
    expect(matches.find((m) => m.id === p.id)?.reason).toContain("same date of birth");
  });

  it("a clearly new person has no matches", async () => {
    const reception = await staff("reception@riverbend.test");
    const matches = await checkPossibleDuplicates(reception, newPatientInput({ firstName: "Zorvath", lastName: "Quillfeather", dateOfBirth: "1950-02-02", phone: "+91 70000 11111" }));
    expect(matches).toHaveLength(0);
  });
});

describe("display helpers", () => {
  it("humanize keeps acronyms upper-case", () => {
    expect(humanize("UPI")).toBe("UPI");
    expect(humanize("BANK_TRANSFER")).toBe("Bank transfer");
    expect(humanize("CASH")).toBe("Cash");
    expect(humanize("ICU_TRANSFER")).toBe("ICU transfer");
  });
});
