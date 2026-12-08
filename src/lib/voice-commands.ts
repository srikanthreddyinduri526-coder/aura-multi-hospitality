import type { Permission } from "./permissions";

export type VoiceVitals = Partial<{
  temperatureC: string;
  pulse: string;
  respiratoryRate: string;
  systolic: string;
  diastolic: string;
  spo2: string;
  weightKg: string;
  painScore: string;
}>;

export type VoiceAction =
  | { type: "NAVIGATE"; href: string; label: string }
  | { type: "DICTATE"; text: string }
  | { type: "FILL_VITALS"; vitals: VoiceVitals; summary: string }
  | { type: "HELP" }
  | { type: "DENIED"; reason: string }
  | { type: "UNKNOWN"; transcript: string };

type RouteRule = {
  keywords: RegExp;
  href: string;
  label: string;
  perms: Permission[];
};

const ROUTE_RULES: RouteRule[] = [
  { keywords: /\b(worklist|my patients)\b/, href: "/staff/worklist", label: "My worklist", perms: ["chart.view"] },
  { keywords: /\b(register|new) patient\b/, href: "/staff/patients/new", label: "Register patient", perms: ["patient.register"] },
  { keywords: /\b(appointments?|bookings?)\b/, href: "/staff/appointments", label: "Appointments", perms: ["appointment.manage"] },
  { keywords: /\b(outpatient queue|queue|walk[- ]?ins?)\b/, href: "/staff/queue", label: "Outpatient queue", perms: ["visit.manage"] },
  { keywords: /\b(inpatients?|admissions?)\b/, href: "/staff/inpatients", label: "Inpatients", perms: ["bed.view"] },
  { keywords: /\b(bed board|beds)\b/, href: "/staff/beds", label: "Bed board", perms: ["bed.view"] },
  { keywords: /\b(surgery|operating theatre|ot schedule|theatre)\b/, href: "/staff/surgery", label: "Surgery & OT", perms: ["surgery.view", "surgery.manage", "anesthesia.manage"] },
  { keywords: /\b(clinical governance|governance)\b/, href: "/staff/clinical-governance", label: "Clinical governance", perms: ["clinical.governance", "department.manage"] },
  { keywords: /\b(urgent labs?|stat labs?)\b/, href: "/staff/lab?priority=URGENT", label: "Urgent lab orders", perms: ["lab.work"] },
  { keywords: /\b(lab|laboratory|lab worklist)\b/, href: "/staff/lab", label: "Lab worklist", perms: ["lab.work"] },
  { keywords: /\b(radiology|imaging|scans?|x-?ray)\b/, href: "/staff/radiology", label: "Radiology & imaging", perms: ["radiology.work"] },
  { keywords: /\b(low stock|stock alert)\b/, href: "/staff/pharmacy/stock?filter=low", label: "Low-stock medicines", perms: ["pharmacy.stock"] },
  { keywords: /\b(pharmacy stock|stock)\b/, href: "/staff/pharmacy/stock", label: "Pharmacy stock", perms: ["pharmacy.stock"] },
  { keywords: /\b(pharmacy|prescriptions?|dispense)\b/, href: "/staff/pharmacy", label: "Prescriptions", perms: ["pharmacy.dispense"] },
  { keywords: /\b(invoices?)\b/, href: "/staff/billing/invoices", label: "Invoices", perms: ["billing.view"] },
  { keywords: /\b(billing|pending charges|cashier|cash desk)\b/, href: "/staff/billing", label: "Pending charges", perms: ["billing.view"] },
  { keywords: /\b(patients?|patient list)\b/, href: "/staff/patients", label: "Patients", perms: ["patient.search", "chart.view"] },
  { keywords: /\b(dashboard|home)\b/, href: "/staff", label: "Dashboard", perms: [] },
];

function hasAny(perms: ReadonlySet<Permission>, needed: Permission[]): boolean {
  return needed.length === 0 || needed.some((p) => perms.has(p));
}

function parseVitalsTranscript(raw: string): VoiceVitals {
  const text = raw.toLowerCase().replace(/\bover\b/g, "/");
  const vitals: VoiceVitals = {};

  const temp = text.match(/\b(?:temp(?:erature)?)\s*(\d{2}(?:\.\d)?)/);
  if (temp) vitals.temperatureC = temp[1];

  const pulse = text.match(/\b(?:pulse|heart rate|hr)\s*(\d{2,3})/);
  if (pulse) vitals.pulse = pulse[1];

  const rr = text.match(/\b(?:rr|respiratory rate|resp)\s*(\d{1,2})/);
  if (rr) vitals.respiratoryRate = rr[1];

  const bp = text.match(/\b(?:bp|blood pressure)\s*(\d{2,3})\s*[/ ]\s*(\d{2,3})/);
  if (bp) {
    vitals.systolic = bp[1];
    vitals.diastolic = bp[2];
  }

  const spo2 = text.match(/\b(?:spo2|oxygen|sat(?:uration)?)\s*(\d{2,3})/);
  if (spo2) vitals.spo2 = spo2[1];

  const weight = text.match(/\b(?:weight|wt)\s*(\d{2,3}(?:\.\d)?)/);
  if (weight) vitals.weightKg = weight[1];

  const pain = text.match(/\b(?:pain(?: score)?)\s*(\d{1,2})/);
  if (pain) vitals.painScore = pain[1];

  return vitals;
}

/** Parses a spoken or typed staff voice command while strictly respecting RBAC permissions. */
export function parseVoiceCommand(rawTranscript: string, perms: ReadonlySet<Permission>): VoiceAction {
  const transcript = rawTranscript.trim();
  if (!transcript) return { type: "UNKNOWN", transcript: "" };
  const lower = transcript.toLowerCase();

  if (!perms.has("voice.command")) {
    return { type: "DENIED", reason: "Voice commands are restricted to clinical, diagnostics, front-desk, and billing staff." };
  }

  if (/^(help|what can i say|commands)\b/.test(lower)) {
    return { type: "HELP" };
  }

  // Dictation into focused note/report field
  const dictateMatch = transcript.match(/^(?:dictate|note|write|append)\s*[:,-]?\s+(.+)$/i);
  if (dictateMatch) {
    const canDictate =
      perms.has("note.write") ||
      perms.has("ward.care") ||
      perms.has("surgery.manage") ||
      perms.has("anesthesia.manage") ||
      perms.has("radiology.work");
    if (!canDictate) {
      return { type: "DENIED", reason: "Your role does not permit clinical or diagnostic dictation." };
    }
    return { type: "DICTATE", text: dictateMatch[1].trim() };
  }

  // Voice vitals fill
  if (/\b(vitals?|temp(?:erature)?|bp|blood pressure|spo2|pulse)\b/.test(lower) && /\d/.test(lower)) {
    if (!perms.has("ward.care")) {
      return { type: "DENIED", reason: "Recording vitals requires ward care or clinical permission." };
    }
    const vitals = parseVitalsTranscript(transcript);
    const parts = Object.entries(vitals).map(([k, v]) => `${k}: ${v}`);
    if (parts.length > 0) {
      return { type: "FILL_VITALS", vitals, summary: parts.join(", ") };
    }
  }

  // Patient search
  const findMatch = transcript.match(/^(?:find|search|open|lookup)\s+patient\s+(.+)$/i);
  if (findMatch) {
    if (!perms.has("patient.search") && !perms.has("chart.view")) {
      return { type: "DENIED", reason: "Your role cannot search patient records." };
    }
    const q = findMatch[1].trim();
    return { type: "NAVIGATE", href: `/staff/patients?q=${encodeURIComponent(q)}`, label: `Search patient "${q}"` };
  }

  // Navigation rules
  for (const rule of ROUTE_RULES) {
    if (rule.keywords.test(lower)) {
      if (!hasAny(perms, rule.perms)) {
        return { type: "DENIED", reason: `Your role does not have access to ${rule.label}.` };
      }
      return { type: "NAVIGATE", href: rule.href, label: rule.label };
    }
  }

  return { type: "UNKNOWN", transcript };
}

export type VoiceShortcut = { command: string; description: string };

/** Returns role-appropriate voice command examples to display in the assistant drawer. */
export function voiceShortcutsFor(perms: ReadonlySet<Permission>): VoiceShortcut[] {
  const list: VoiceShortcut[] = [];
  if (perms.has("chart.view")) list.push({ command: "My worklist", description: "Open clinical worklist" });
  if (perms.has("patient.search") || perms.has("chart.view")) list.push({ command: "Find patient Sharma", description: "Search patient by name or MRN" });
  if (perms.has("patient.register")) list.push({ command: "Register patient", description: "Open new patient intake" });
  if (perms.has("appointment.manage")) list.push({ command: "Appointments", description: "Open appointment desk" });
  if (perms.has("visit.manage")) list.push({ command: "Outpatient queue", description: "Open check-in queue" });
  if (perms.has("bed.view")) list.push({ command: "Bed board", description: "Open live ward & bed map" });
  if (perms.has("surgery.view") || perms.has("surgery.manage") || perms.has("anesthesia.manage")) {
    list.push({ command: "Open surgery", description: "Open OT schedule" });
  }
  if (perms.has("lab.work")) list.push({ command: "Urgent labs", description: "Filter urgent lab queue" });
  if (perms.has("radiology.work")) list.push({ command: "Radiology", description: "Open imaging worklist" });
  if (perms.has("pharmacy.dispense")) list.push({ command: "Prescriptions", description: "Open dispense queue" });
  if (perms.has("billing.view")) list.push({ command: "Pending charges", description: "Open billing desk" });
  if (perms.has("ward.care")) list.push({ command: "Vitals temp 37.8 pulse 84 bp 120/80 spo2 98", description: "Auto-fill vitals form" });
  if (perms.has("note.write") || perms.has("ward.care") || perms.has("radiology.work") || perms.has("anesthesia.manage")) {
    list.push({ command: "Dictate: Patient stable, afebrile.", description: "Insert text into focused note/report" });
  }
  return list;
}
