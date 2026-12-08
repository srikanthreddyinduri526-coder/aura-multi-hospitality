#!/usr/bin/env node
// Creates a point-in-time backup: database dump + private document files + manifest.
//
//   npm run backup                      -> backups/<timestamp>/
//   npm run backup -- --out D:\backups  -> D:\backups\<timestamp>\
//
// The output contains patient data. With BACKUP_ENCRYPTION_KEY set (required
// outside development and test) the dump and every document are encrypted with
// AES-256-GCM. Store backups off the application server (see docs/BACKUP.md).
// Credentials are passed to pg_dump through libpq environment variables, never
// on the command line.
import { spawnSync } from "node:child_process";
import { cp, mkdir, rm, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { backupKey, cleanUrl, dbName, encryptFile, keyId, libpqEnv, listFiles, loadEnv, pgTool, rowCounts, sha256File } from "./backup-lib.mjs";

loadEnv();
const args = process.argv.slice(2);
const outRoot = args.includes("--out") ? args[args.indexOf("--out") + 1] : "backups";
// The runtime role cannot read Prisma's migration history, so dump as the owner.
const url = process.env.BACKUP_DATABASE_URL ?? process.env.MIGRATE_DATABASE_URL ?? process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}
let key;
try {
  key = backupKey();
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
if (!key && process.env.APP_ENV !== "development" && process.env.APP_ENV !== "test") {
  console.error("Refusing to write an unencrypted backup: set BACKUP_ENCRYPTION_KEY (see docs/BACKUP.md).");
  process.exit(1);
}
const storageDir = process.env.STORAGE_DIR ?? "./storage/private";
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const dir = path.resolve(outRoot, stamp);
await mkdir(dir, { recursive: true });

// Row counts first, so the manifest describes what the dump is expected to contain.
// (Writes made between this and the dump can make live counts slightly higher;
// take backups in a quiet period or from a replica for an exact match.)
const before = await rowCounts(url);

const dumpFile = path.join(dir, "database.dump");
const dumped = spawnSync(pgTool("pg_dump"), ["--format=custom", "--no-owner", "--no-privileges", "--file", dumpFile], {
  env: libpqEnv(cleanUrl(url)),
  stdio: ["ignore", "inherit", "inherit"],
});
if (dumped.status !== 0) {
  console.error("pg_dump failed; no backup was written.");
  process.exit(1);
}

const filesDir = path.join(dir, "files");
const files = [];
if (existsSync(storageDir)) {
  await cp(storageDir, filesDir, { recursive: true });
  for (const rel of await listFiles(filesDir)) files.push({ path: rel.split(path.sep).join("/"), sha256: await sha256File(path.join(filesDir, rel)) });
}

let dump = { file: "database.dump", bytes: (await stat(dumpFile)).size, sha256: await sha256File(dumpFile) };
if (key) {
  // Encrypt everything that holds patient data, then remove the plaintext.
  // Checksums: `sha256` is of the encrypted file (checked before decrypting),
  // `plainSha256` of the original (checked after decrypting).
  await encryptFile(dumpFile, `${dumpFile}.enc`, key);
  await rm(dumpFile);
  dump = { file: "database.dump.enc", bytes: (await stat(`${dumpFile}.enc`)).size, sha256: await sha256File(`${dumpFile}.enc`), plainSha256: dump.sha256 };
  for (const f of files) {
    const plain = path.join(filesDir, ...f.path.split("/"));
    await encryptFile(plain, `${plain}.enc`, key);
    await rm(plain);
    f.plainSha256 = f.sha256;
    f.sha256 = await sha256File(`${plain}.enc`);
    f.path = `${f.path}.enc`;
  }
}

const version = spawnSync(pgTool("pg_dump"), ["--version"], { encoding: "utf8" }).stdout.trim();
const manifest = {
  format: 1,
  createdAt: new Date().toISOString(),
  database: dbName(url),
  pgDump: version,
  encryption: key ? { algorithm: "aes-256-gcm", keyId: keyId(key) } : null,
  dump,
  files,
  rowCounts: before.counts,
  lastAuditId: before.lastAuditId,
};
await writeFile(path.join(dir, "manifest.json"), JSON.stringify(manifest, null, 2));

console.log(`Backup written to ${dir}`);
console.log(`  database: ${manifest.dump.bytes} bytes, sha256 ${manifest.dump.sha256.slice(0, 16)}…`);
console.log(`  documents: ${files.length} file(s)`);
console.log(
  key
    ? `  encrypted with AES-256-GCM (key id ${keyId(key)}); keep the key separate from the backups.`
    : "  NOT ENCRYPTED (development): this folder contains patient data.",
);
