// Shared helpers for scripts/backup.mjs and scripts/restore.mjs.
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { readdir } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

/** Loads .env when present (Node 24 built-in); real deployments inject env vars instead. */
export function loadEnv() {
  if (existsSync(".env")) process.loadEnvFile(".env");
}

/** Finds a PostgreSQL client tool: PG_BIN, then PATH, then common Windows install folders. */
export function pgTool(name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  if (process.env.PG_BIN) return path.join(process.env.PG_BIN, exe);
  const fromPath = (process.env.PATH ?? "").split(path.delimiter).map((d) => path.join(d, exe)).find((p) => existsSync(p));
  if (fromPath) return fromPath;
  if (process.platform === "win32") {
    for (const v of ["18", "17", "16"]) {
      const p = path.join("C:\\Program Files\\PostgreSQL", v, "bin", exe);
      if (existsSync(p)) return p;
    }
  }
  throw new Error(`${name} not found. Install the PostgreSQL client tools or set PG_BIN.`);
}

/** Splits a postgres URL into libpq environment variables so the password never appears on a command line. */
export function libpqEnv(url) {
  const u = new URL(url);
  return {
    ...process.env,
    PGHOST: u.hostname,
    PGPORT: u.port || "5432",
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
  };
}

export function dbName(url) {
  return decodeURIComponent(new URL(url).pathname.slice(1));
}

/** Strips query parameters that libpq tools do not understand (e.g. Prisma's ?schema=). */
export function cleanUrl(url) {
  const u = new URL(url);
  u.search = "";
  return u.toString();
}

export async function sha256File(file) {
  const h = createHash("sha256");
  await new Promise((resolve, reject) => createReadStream(file).on("data", (d) => h.update(d)).on("end", resolve).on("error", reject));
  return h.digest("hex");
}

export async function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await listFiles(full, base)));
    else if (e.isFile()) out.push(path.relative(base, full));
  }
  return out.sort();
}

/** Tables whose row counts are recorded at backup time and compared after a restore. */
export const VERIFY_TABLES = [
  "Patient",
  "Visit",
  "Admission",
  "ClinicalNote",
  "LabOrder",
  "Prescription",
  "Charge",
  "Invoice",
  "Payment",
  "PatientDocument",
  "AuditEvent",
  "user",
];

export async function rowCounts(url) {
  const client = new pg.Client({ connectionString: cleanUrl(url) });
  await client.connect();
  try {
    const counts = {};
    for (const t of VERIFY_TABLES) {
      const r = await client.query(`select count(*)::int as n from "${t}"`);
      counts[t] = r.rows[0].n;
    }
    const last = await client.query(`select max(id)::text as id from "AuditEvent"`);
    return { counts, lastAuditId: last.rows[0].id };
  } finally {
    await client.end();
  }
}

// ── Backup encryption (AES-256-GCM) ──────────────────────────────────────────
//
// File layout: "TSBK1" | 12-byte IV | ciphertext | 16-byte GCM tag.
// The key is BACKUP_ENCRYPTION_KEY: 32 random bytes, base64-encoded. Keep it in
// the hospital's secret store, separate from the backups themselves.

const MAGIC = Buffer.from("TSBK1");

/** Returns the 32-byte key, or null when none is configured. Throws on a malformed key. */
export function backupKey() {
  const raw = process.env.BACKUP_ENCRYPTION_KEY;
  if (!raw) return null;
  const key = Buffer.from(raw, "base64");
  if (key.length !== 32) throw new Error("BACKUP_ENCRYPTION_KEY must be 32 random bytes, base64-encoded (44 characters).");
  return key;
}

/** Short fingerprint recorded in the manifest so the right key can be found for a restore. */
export function keyId(key) {
  return createHash("sha256").update(key).digest("hex").slice(0, 16);
}

export async function encryptFile(src, dst, key) {
  const { createCipheriv, randomBytes } = await import("node:crypto");
  const { createWriteStream } = await import("node:fs");
  const { pipeline } = await import("node:stream/promises");
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const out = createWriteStream(dst, { flags: "wx" });
  out.write(Buffer.concat([MAGIC, iv]));
  await pipeline(createReadStream(src), cipher, out, { end: false });
  out.end(cipher.getAuthTag());
  await new Promise((resolve, reject) => out.on("finish", resolve).on("error", reject));
}

/** Decrypts and authenticates; a wrong key or altered file throws and leaves no output. */
export async function decryptFile(src, dst, key) {
  const { createDecipheriv } = await import("node:crypto");
  const { createWriteStream } = await import("node:fs");
  const { open, unlink } = await import("node:fs/promises");
  const { pipeline } = await import("node:stream/promises");
  const fh = await open(src, "r");
  let header, tag, size;
  try {
    size = (await fh.stat()).size;
    if (size < MAGIC.length + 12 + 16) throw new Error(`${path.basename(src)} is too short to be an encrypted backup file.`);
    header = Buffer.alloc(MAGIC.length + 12);
    await fh.read(header, 0, header.length, 0);
    tag = Buffer.alloc(16);
    await fh.read(tag, 0, 16, size - 16);
  } finally {
    await fh.close();
  }
  if (!header.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error(`${path.basename(src)} is not an encrypted backup file.`);
  const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(MAGIC.length));
  decipher.setAuthTag(tag);
  try {
    await pipeline(createReadStream(src, { start: header.length, end: size - 17 }), decipher, createWriteStream(dst, { flags: "wx" }));
  } catch (e) {
    await unlink(dst).catch(() => {});
    throw new Error(`${path.basename(src)} could not be decrypted (wrong key, or the file was altered).`, { cause: e });
  }
}
