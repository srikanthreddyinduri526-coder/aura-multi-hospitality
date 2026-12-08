import {
  Activity,
  BadgeCheck,
  Ban,
  BedDouble,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  CheckCircle2,
  CircleDashed,
  CircleDot,
  Clock,
  FileCheck2,
  FileClock,
  FileX2,
  FlaskConical,
  Hourglass,
  LogOut,
  MessageSquareReply,
  Pill as PillIcon,
  ShieldAlert,
  Siren,
  TestTube,
  TrendingDown,
  TrendingUp,
  TriangleAlert,
  UserCheck,
  Wallet,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type Tone = "neutral" | "info" | "progress" | "attention" | "success" | "critical" | "muted";
type Info = { label: string; tone: Tone; icon: LucideIcon };

const MAP: Record<string, Info> = {
  // appointments
  "appt:REQUESTED": { label: "Requested", tone: "attention", icon: CalendarClock },
  "appt:PROPOSED": { label: "New time proposed", tone: "info", icon: MessageSquareReply },
  "appt:CONFIRMED": { label: "Confirmed", tone: "success", icon: CalendarCheck },
  "appt:CHECKED_IN": { label: "Checked in", tone: "progress", icon: UserCheck },
  "appt:COMPLETED": { label: "Completed", tone: "muted", icon: CheckCircle2 },
  "appt:CANCELLED": { label: "Cancelled", tone: "neutral", icon: CalendarX },
  "appt:DECLINED": { label: "Declined", tone: "critical", icon: Ban },
  "appt:NO_SHOW": { label: "No show", tone: "neutral", icon: Ban },
  // visits
  "visit:WAITING": { label: "Waiting", tone: "attention", icon: Hourglass },
  "visit:IN_CONSULTATION": { label: "In consultation", tone: "progress", icon: Activity },
  "visit:COMPLETED": { label: "Completed", tone: "muted", icon: CheckCircle2 },
  "visit:CANCELLED": { label: "Cancelled", tone: "neutral", icon: Ban },
  // admissions / beds
  "adm:ACTIVE": { label: "Admitted", tone: "progress", icon: BedDouble },
  "adm:DISCHARGED": { label: "Discharged", tone: "muted", icon: LogOut },
  "bed:AVAILABLE": { label: "Available", tone: "success", icon: CircleDashed },
  "bed:OCCUPIED": { label: "Occupied", tone: "progress", icon: BedDouble },
  "bed:OUT_OF_SERVICE": { label: "Out of service", tone: "neutral", icon: Wrench },
  // lab
  "lab:ORDERED": { label: "Awaiting collection", tone: "attention", icon: Clock },
  "lab:COLLECTED": { label: "Sample collected", tone: "info", icon: TestTube },
  "lab:IN_PROGRESS": { label: "In progress", tone: "progress", icon: FlaskConical },
  "lab:AWAITING_REVIEW": { label: "Awaiting review", tone: "attention", icon: ShieldAlert },
  "lab:RELEASED": { label: "Released", tone: "success", icon: BadgeCheck },
  "lab:CANCELLED": { label: "Cancelled", tone: "neutral", icon: Ban },
  // results
  "flag:NORMAL": { label: "Normal", tone: "success", icon: CircleDot },
  "flag:LOW": { label: "Low", tone: "attention", icon: TrendingDown },
  "flag:HIGH": { label: "High", tone: "attention", icon: TrendingUp },
  "flag:ABNORMAL": { label: "Abnormal", tone: "attention", icon: TriangleAlert },
  "flag:CRITICAL": { label: "Critical", tone: "critical", icon: Siren },
  // prescriptions
  "rx:ACTIVE": { label: "To dispense", tone: "attention", icon: PillIcon },
  "rx:PARTIALLY_DISPENSED": { label: "Partly dispensed", tone: "info", icon: CircleDashed },
  "rx:DISPENSED": { label: "Dispensed", tone: "success", icon: CheckCircle2 },
  "rx:CANCELLED": { label: "Cancelled", tone: "neutral", icon: Ban },
  // notes & documents
  "note:DRAFT": { label: "Draft", tone: "attention", icon: FileClock },
  "note:FINAL": { label: "Final", tone: "success", icon: FileCheck2 },
  "doc:DRAFT": { label: "Not shared", tone: "attention", icon: FileClock },
  "doc:PUBLISHED": { label: "Shared with patient", tone: "success", icon: FileCheck2 },
  "doc:WITHDRAWN": { label: "Withdrawn", tone: "neutral", icon: FileX2 },
  // billing
  "charge:PENDING": { label: "Pending", tone: "attention", icon: Clock },
  "charge:INVOICED": { label: "Invoiced", tone: "info", icon: FileCheck2 },
  "charge:VOID": { label: "Void", tone: "neutral", icon: Ban },
  "inv:ISSUED": { label: "Unpaid", tone: "attention", icon: Wallet },
  "inv:PARTIALLY_PAID": { label: "Part paid", tone: "info", icon: CircleDashed },
  "inv:PAID": { label: "Paid", tone: "success", icon: BadgeCheck },
  "inv:VOID": { label: "Void", tone: "neutral", icon: Ban },
  // priority
  "prio:ROUTINE": { label: "Routine", tone: "muted", icon: CircleDot },
  "prio:URGENT": { label: "Urgent", tone: "attention", icon: TriangleAlert },
  "prio:EMERGENCY": { label: "Emergency", tone: "critical", icon: Siren },
  // accounts
  "acct:ACTIVE": { label: "Active", tone: "success", icon: CheckCircle2 },
  "acct:DISABLED": { label: "Disabled", tone: "critical", icon: Ban },
  "audit:SUCCESS": { label: "Success", tone: "success", icon: CheckCircle2 },
  "audit:DENIED": { label: "Denied", tone: "critical", icon: ShieldAlert },
  "audit:FAILURE": { label: "Failed", tone: "attention", icon: TriangleAlert },
  // surgery / OT
  "surg:SCHEDULED": { label: "Scheduled", tone: "info", icon: CalendarClock },
  "surg:PRE_OP": { label: "Pre-op", tone: "attention", icon: Clock },
  "surg:IN_SURGERY": { label: "In surgery", tone: "progress", icon: Activity },
  "surg:RECOVERY": { label: "Recovery", tone: "info", icon: Hourglass },
  "surg:COMPLETED": { label: "Completed", tone: "success", icon: CheckCircle2 },
  "surg:CANCELLED": { label: "Cancelled", tone: "neutral", icon: Ban },
  // radiology
  "rad:ORDERED": { label: "Ordered", tone: "attention", icon: Clock },
  "rad:SCHEDULED": { label: "Scheduled", tone: "info", icon: CalendarClock },
  "rad:IMAGING_DONE": { label: "Scan done", tone: "progress", icon: Activity },
  "rad:REPORTED": { label: "Reported", tone: "attention", icon: FileClock },
  "rad:VERIFIED": { label: "Verified", tone: "success", icon: BadgeCheck },
  "rad:CANCELLED": { label: "Cancelled", tone: "neutral", icon: Ban },
  // insurance claims
  "claim:PRE_AUTH_REQUESTED": { label: "Pre-auth requested", tone: "attention", icon: Clock },
  "claim:PRE_AUTH_APPROVED": { label: "Pre-auth approved", tone: "info", icon: CheckCircle2 },
  "claim:CLAIM_SUBMITTED": { label: "Claim submitted", tone: "progress", icon: FileClock },
  "claim:UNDER_QUERY": { label: "Under query", tone: "critical", icon: TriangleAlert },
  "claim:SETTLED": { label: "Settled", tone: "success", icon: BadgeCheck },
  "claim:REJECTED": { label: "Rejected", tone: "critical", icon: Ban },
  // procurement PO
  "po:DRAFT": { label: "Draft", tone: "neutral", icon: FileClock },
  "po:SUBMITTED": { label: "Submitted", tone: "attention", icon: Clock },
  "po:APPROVED": { label: "Approved", tone: "info", icon: CheckCircle2 },
  "po:ORDERED": { label: "Ordered", tone: "progress", icon: Activity },
  "po:RECEIVED": { label: "Received", tone: "success", icon: BadgeCheck },
  "po:CANCELLED": { label: "Cancelled", tone: "neutral", icon: Ban },
  // demo requests & governance
  "demo:NEW": { label: "New", tone: "attention", icon: Clock },
  "demo:CONTACTED": { label: "Contacted", tone: "info", icon: MessageSquareReply },
  "demo:APPROVED": { label: "Approved", tone: "success", icon: BadgeCheck },
  "demo:REJECTED": { label: "Rejected", tone: "critical", icon: Ban },
  // treasury & payroll
  "treasury:ACTIVE": { label: "Active", tone: "success", icon: CheckCircle2 },
  "treasury:MATURED": { label: "Matured", tone: "info", icon: BadgeCheck },
  "treasury:REDEEMED": { label: "Redeemed", tone: "muted", icon: Wallet },
  "payroll:DRAFT": { label: "Draft", tone: "attention", icon: FileClock },
  "payroll:APPROVED": { label: "Approved", tone: "info", icon: CheckCircle2 },
  "payroll:PAID": { label: "Paid", tone: "success", icon: BadgeCheck },
  // attendance
  "att:PRESENT": { label: "Present", tone: "success", icon: CheckCircle2 },
  "att:HALF_DAY": { label: "Half day", tone: "attention", icon: Clock },
  "att:ON_LEAVE": { label: "On leave", tone: "info", icon: CalendarClock },
  "att:ABSENT": { label: "Absent", tone: "critical", icon: Ban },
};

export function statusInfo(status: string, kind?: string): Info {
  if (kind && MAP[`${kind}:${status}`]) return MAP[`${kind}:${status}`];
  const found = Object.entries(MAP).find(([k]) => k.endsWith(":" + status));
  return found?.[1] ?? { label: status.replaceAll("_", " ").toLowerCase(), tone: "neutral", icon: CircleDot };
}
