import "server-only";
import type { Tx } from "./db";

type Seq =
  | "mrn_seq"
  | "visit_seq"
  | "admission_seq"
  | "lab_order_seq"
  | "prescription_seq"
  | "invoice_seq"
  | "receipt_seq"
  | "surgery_seq"
  | "radiology_seq"
  | "po_seq"
  | "claim_seq"
  | "journal_seq"
  | "treasury_seq";

const FORMAT: Record<Seq, (n: bigint, year: number) => string> = {
  mrn_seq: (n) => `MRN-${n.toString()}`,
  visit_seq: (n, y) => `OP-${y}-${n.toString().padStart(5, "0")}`,
  admission_seq: (n, y) => `IP-${y}-${n.toString().padStart(5, "0")}`,
  lab_order_seq: (n, y) => `LAB-${y}-${n.toString().padStart(5, "0")}`,
  prescription_seq: (n, y) => `RX-${y}-${n.toString().padStart(5, "0")}`,
  invoice_seq: (n, y) => `INV-${y}-${n.toString().padStart(6, "0")}`,
  receipt_seq: (n, y) => `RCT-${y}-${n.toString().padStart(6, "0")}`,
  surgery_seq: (n, y) => `OT-${y}-${n.toString().padStart(5, "0")}`,
  radiology_seq: (n, y) => `RAD-${y}-${n.toString().padStart(5, "0")}`,
  po_seq: (n, y) => `PO-${y}-${n.toString().padStart(5, "0")}`,
  claim_seq: (n, y) => `CLM-${y}-${n.toString().padStart(5, "0")}`,
  journal_seq: (n, y) => `JRN-${y}-${n.toString().padStart(5, "0")}`,
  treasury_seq: (n, y) => `TRS-${y}-${n.toString().padStart(5, "0")}`,
};

/** Server-generated, gap-tolerant, unique identifiers backed by Postgres sequences. */
export async function nextNumber(db: Tx, seq: Seq): Promise<string> {
  if (!Object.hasOwn(FORMAT, seq)) throw new Error("Unknown sequence");
  // The sequence name is a bound parameter, never spliced into the SQL text.
  const rows = await db.$queryRaw<{ n: bigint }[]>`SELECT nextval(${seq}::regclass) AS n`;
  return FORMAT[seq](BigInt(rows[0].n), new Date().getFullYear());
}
