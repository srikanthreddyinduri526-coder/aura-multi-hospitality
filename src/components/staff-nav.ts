import type { Permission } from "@/lib/permissions";

export type NavItem = { href: string; label: string; icon: string; perms: Permission[]; roles?: string[] };
export type NavGroup = { label: string; items: NavItem[] };

// Ordered by how often each role reaches for it during a shift.
export const STAFF_NAV: NavGroup[] = [
  { label: "", items: [{ href: "/staff", label: "Dashboard", icon: "LayoutGrid", perms: [] }] },
  {
    label: "Front desk",
    items: [
      { href: "/staff/patients", label: "Patients", icon: "Users", perms: ["patient.register", "billing.view", "admin.dashboard"] },
      { href: "/staff/appointments", label: "Appointments", icon: "CalendarDays", perms: ["appointment.manage"] },
      { href: "/staff/queue", label: "Outpatient queue", icon: "ListOrdered", perms: ["visit.manage"] },
    ],
  },
  {
    label: "Clinical",
    items: [
      { href: "/staff/worklist", label: "My worklist", icon: "Stethoscope", perms: ["chart.view"] },
      { href: "/staff/patients", label: "Find patient", icon: "Search", perms: ["chart.view"] },
      { href: "/staff/surgery", label: "Surgery & OT", icon: "Scissors", perms: ["surgery.view", "surgery.manage", "anesthesia.manage"] },
      { href: "/staff/clinical-governance", label: "Clinical governance", icon: "Activity", perms: ["clinical.governance", "department.manage"] },
    ],
  },
  {
    label: "Inpatient",
    items: [
      { href: "/staff/inpatients", label: "Inpatients", icon: "BedDouble", perms: ["bed.view"] },
      { href: "/staff/beds", label: "Bed board", icon: "LayoutDashboard", perms: ["bed.view"] },
    ],
  },
  {
    label: "Diagnostics",
    items: [
      { href: "/staff/lab", label: "Lab worklist", icon: "FlaskConical", perms: ["lab.work"] },
      { href: "/staff/radiology", label: "Radiology & imaging", icon: "Scan", perms: ["radiology.work"] },
    ],
  },
  {
    label: "Pharmacy & Supply",
    items: [
      { href: "/staff/pharmacy", label: "Prescriptions", icon: "Pill", perms: ["pharmacy.dispense"] },
      { href: "/staff/pharmacy/stock", label: "Pharmacy stock", icon: "Boxes", perms: ["pharmacy.stock"] },
      { href: "/staff/pharmacy/movements", label: "Stock movements", icon: "ArrowLeftRight", perms: ["pharmacy.stock"] },
      { href: "/staff/inventory", label: "Materials & inventory", icon: "Package", perms: ["inventory.view", "inventory.manage"] },
      { href: "/staff/procurement", label: "Procurement & vendors", icon: "Truck", perms: ["procurement.view", "procurement.manage"] },
    ],
  },
  {
    label: "Finance & Insurance",
    items: [
      { href: "/staff/billing", label: "Pending charges", icon: "Receipt", perms: ["billing.view"] },
      { href: "/staff/billing/invoices", label: "Invoices", icon: "FileText", perms: ["billing.view"] },
      { href: "/staff/insurance", label: "Insurance & PM-JAY", icon: "ShieldPlus", perms: ["insurance.manage"] },
      { href: "/staff/finance", label: "General ledger & P&L", icon: "Landmark", perms: ["finance.view", "finance.manage"] },
      { href: "/staff/treasury", label: "Treasury & yields", icon: "TrendingUp", perms: ["treasury.view", "treasury.manage"] },
    ],
  },
  {
    label: "HR & Operations",
    items: [
      { href: "/staff/hr", label: "HR, roster & payroll", icon: "Briefcase", perms: ["hr.manage", "hr.payroll_view"] },
      { href: "/staff/network", label: "Network & tariffs", icon: "Network", perms: ["branch.view", "branch.manage", "tariff.manage"] },
      { href: "/staff/governance", label: "ABDM & governance", icon: "Globe", perms: ["platform.governance"] },
    ],
  },
  {
    label: "Administration",
    items: [
      { href: "/staff/admin", label: "Hospital setup", icon: "Building2", perms: ["admin.config"] },
      { href: "/staff/patients/duplicates", label: "Duplicate records", icon: "Copy", perms: ["patient.duplicates"] },
      { href: "/staff/security", label: "Security & access", icon: "ShieldCheck", perms: ["security.manage"] },
      { href: "/staff/security/audit", label: "Audit log", icon: "ScrollText", perms: ["audit.view"] },
    ],
  },
];

export function navFor(perms: Set<Permission>): NavGroup[] {
  const seen = new Set<string>();
  return STAFF_NAV.map((g) => ({
    label: g.label,
    items: g.items.filter((i) => {
      const ok = i.perms.length === 0 || i.perms.some((p) => perms.has(p));
      if (!ok || seen.has(i.href)) return false;
      seen.add(i.href);
      return true;
    }),
  })).filter((g) => g.items.length);
}
