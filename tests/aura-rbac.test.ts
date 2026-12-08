import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { permissionsFor, ROLE_LABELS, ROLE_PERMISSIONS, ROLES } from "@/lib/permissions";
import { navFor, STAFF_NAV } from "@/components/staff-nav";
import { parseVoiceCommand, voiceShortcutsFor } from "@/lib/voice-commands";
import { TABLE_GRANTS } from "../scripts/db-grants.mjs";

describe("AURA RBAC, navigation, and grant matrix", () => {
  it("defines labels, permissions, and sidebar navigation for all 20 staff roles", () => {
    expect(ROLES.length).toBe(20);
    for (const role of ROLES) {
      expect(ROLE_LABELS[role]).toBeTruthy();
      const perms = permissionsFor([role]);
      expect(perms.size).toBeGreaterThan(0);
      const nav = navFor(perms);
      expect(nav.length).toBeGreaterThan(1);
    }
  });

  it("keeps clinical chart access isolated from administrative, financial, and diagnostic tech roles", () => {
    const nonClinical = [
      "SUPER_ADMIN",
      "ADMIN",
      "BRANCH_MANAGER",
      "LAB_STAFF",
      "RADIOLOGY_TECH",
      "PHARMACIST",
      "INVENTORY_MANAGER",
      "FINANCE_MANAGER",
      "CASHIER",
      "INVESTMENT_MANAGER",
      "INSURANCE_COORDINATOR",
      "HR_MANAGER",
      "PROCUREMENT_OFFICER",
    ] as const;
    for (const r of nonClinical) {
      expect(ROLE_PERMISSIONS[r]).not.toContain("chart.view");
    }
  });

  it("keeps branch manager strictly read-only", () => {
    const p = permissionsFor(["BRANCH_MANAGER"]);
    expect(p.has("branch.view")).toBe(true);
    expect(p.has("bed.view")).toBe(true);
    expect(p.has("billing.view")).toBe(true);
    expect(p.has("branch.manage")).toBe(false);
    expect(p.has("tariff.manage")).toBe(false);
    expect(p.has("admin.config")).toBe(false);
    expect(p.has("billing.payment")).toBe(false);
  });

  it("every staff navigation href resolves to a real page under src/app/staff", () => {
    const appDir = path.resolve(import.meta.dirname, "../src/app/staff/(app)");
    for (const group of STAFF_NAV) {
      for (const item of group.items) {
        const rel = item.href.replace(/^\/staff\/?/, "");
        const pagePath = rel ? path.join(appDir, rel, "page.tsx") : path.join(appDir, "page.tsx");
        expect(fs.existsSync(pagePath), `Missing page for ${item.href}: ${pagePath}`).toBe(true);
      }
    }
  });

  it("TABLE_GRANTS covers every Prisma model and enforces append-only on ledgers", () => {
    const schema = fs.readFileSync(path.resolve(import.meta.dirname, "../prisma/schema.prisma"), "utf8");
    const models = [...schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)].map((m) => {
      const mapMatch = m[2].match(/@@map\("([^"]+)"\)/);
      return mapMatch ? mapMatch[1] : m[1];
    });
    for (const table of models) {
      expect(table in TABLE_GRANTS, `Missing TABLE_GRANTS entry for ${table}`).toBe(true);
    }
    const appendOnly = [
      "AuditEvent",
      "ClinicalNoteVersion",
      "LabResult",
      "StockMovement",
      "InvoiceLine",
      "InventoryMovement",
      "JournalLine",
      "TreasuryTransaction",
    ];
    for (const t of appendOnly) {
      expect(TABLE_GRANTS[t as keyof typeof TABLE_GRANTS]).toBe("SELECT, INSERT");
    }
  });

  it("enforces voice.command eligibility and RBAC command boundaries", () => {
    const doctorPerms = permissionsFor(["DOCTOR"]);
    const nursePerms = permissionsFor(["NURSE"]);
    const financePerms = permissionsFor(["FINANCE_MANAGER"]);
    const cashierPerms = permissionsFor(["CASHIER"]);

    expect(doctorPerms.has("voice.command")).toBe(true);
    expect(financePerms.has("voice.command")).toBe(false);
    expect(parseVoiceCommand("Open worklist", financePerms).type).toBe("DENIED");

    expect(parseVoiceCommand("Find patient Aarav", doctorPerms)).toEqual({
      type: "NAVIGATE",
      href: "/staff/patients?q=Aarav",
      label: 'Search patient "Aarav"',
    });

    expect(parseVoiceCommand("Open surgery", cashierPerms).type).toBe("DENIED");
    expect(parseVoiceCommand("Pending charges", cashierPerms)).toEqual({
      type: "NAVIGATE",
      href: "/staff/billing",
      label: "Pending charges",
    });

    const vitalsAction = parseVoiceCommand("Vitals temp 38.4 pulse 94 bp 120 over 80 spo2 97", nursePerms);
    expect(vitalsAction.type).toBe("FILL_VITALS");
    if (vitalsAction.type === "FILL_VITALS") {
      expect(vitalsAction.vitals).toMatchObject({ temperatureC: "38.4", pulse: "94", systolic: "120", diastolic: "80", spo2: "97" });
    }

    expect(parseVoiceCommand("Dictate: Afebrile and stable.", doctorPerms)).toEqual({
      type: "DICTATE",
      text: "Afebrile and stable.",
    });
    expect(parseVoiceCommand("Dictate: Paid cash.", cashierPerms).type).toBe("DENIED");
    expect(voiceShortcutsFor(doctorPerms).length).toBeGreaterThan(3);
  });
});
