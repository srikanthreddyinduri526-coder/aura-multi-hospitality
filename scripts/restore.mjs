#!/usr/bin/env node
// Restores a backup made by scripts/backup.mjs into a NEW, EMPTY database and
// file folder, then verifies it against the backup manifest.
//
//   RESTORE_DATABASE_URL=postgresql://user:pass@host:5432/hims_restore \
//     npm run restore -- backups/<timestamp> [--files-dir ./storage/restored] [--revoke-sessions]
//
// It never overwrites the live database: the target must differ from DATABASE_URL
// and must contain no tables. To recover production, restore into a new database,
// check it, then point DATABASE_URL (and STORAGE_DIR) at it — see docs/BACKUP.md.
import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import os from "node:os";
import { existsSync } from "node:fs";
import path from "node:path";
import pg from "pg";
import { backupKey, cleanUrl, dbName, decryptFile, keyId, libpqEnv, listFiles, loadEnv, pgTool, rowCounts, sha256File } from "./backup-lib.mjs";

loadEnv();
const args = process.argv.slice(2);
const backupDir = args.find((a) => !a.startsWith("--") && args[args.indexOf(a) - 1] !== "--files-dir");
const filesDirArg = args.includes("--files-dir") ? args[args.indexOf("--files-dir") + 1] : undefined;
const revokeSessions = args.includes("--revoke-sessions");
const target = process.env.RESTORE_DATABASE_URL;

let targetTouched = false;
function fail(msg) {
  console.error(`Restore stopped: ${msg}`);
  if (targetTouched) console.error("The target database and files folder are incomplete: drop them before trying again.");
  process.exit(1);
}

if (!backupDir || !existsSync(path.join(backupDir, "manifest.json"))) fail("give the backup folder (it must contain manifest.json).");
if (!target) fail("set RESTORE_DATABASE_URL to the database to restore into.");
const live = process.env.DATABASE_URL;
if (live) {
  const a = new URL(cleanUrl(live));
  const b = new URL(cleanUrl(target));
  if (a.hostname === b.hostname && (a.port || "5432") === (b.port || "5432") && dbName(live) === dbName(target)) {
    fail("RESTORE_DATABASE_URL points at the live database. Restore into a new database instead.");
  }
}

const manifest = JSON.parse(await readFile(path.join(backupDir, "manifest.json"), "utf8"));

// 1. Integrity of the backup itself.
const dumpFile = path.join(backupDir, manifest.dump.file);
if ((await sha256File(dumpFile)) !== manifest.dump.sha256) fail("database.dump does not match its checksum; the backup is damaged or was altered.");
for (const f of manifest.files) {
  if ((await sha256File(path.join(backupDir, "files", f.path))) !== f.sha256) fail(`document ${f.path} does not match its checksum.`);
}
console.log(`Checksums OK (dump + ${manifest.files.length} document file(s)).`);

// 1b. Encrypted backups need the key they were made with.
let key = null;
if (manifest.encryption) {
  try {
    key = backupKey();
  } catch (e) {
    fail(e.message);
  }
  if (!key) fail("this backup is encrypted: set BACKUP_ENCRYPTION_KEY to the key it was made with.");
  if (keyId(key) !== manifest.encryption.keyId) fail(`BACKUP_ENCRYPTION_KEY is not the key this backup was made with (expected key id ${manifest.encryption.keyId}).`);
}

// 2. Target database must exist and be empty.
const env = libpqEnv(cleanUrl(target));
let probe = new pg.Client({ connectionString: cleanUrl(target) });
try {
  await probe.connect();
} catch {
  const created = spawnSync(pgTool("createdb"), [dbName(target)], { env: { ...env, PGDATABASE: "postgres" }, stdio: "inherit" });
  if (created.status !== 0) fail(`could not connect to or create database "${dbName(target)}".`);
  console.log(`Created empty database "${dbName(target)}".`);
  probe = new pg.Client({ connectionString: cleanUrl(target) }); // a pg client cannot reconnect after a failed attempt
  await probe.connect();
}
const tables = await probe.query("select count(*)::int as n from information_schema.tables where table_schema = 'public'");
await probe.end();
if (tables.rows[0].n > 0) fail(`database "${dbName(target)}" is not empty. Use a new, empty database.`);

// 3. Restore atomically: any error rolls the whole restore back. An encrypted
// dump is decrypted (and authenticated) into a private temporary folder that is
// removed afterwards.
let plainDump = dumpFile;
let tmp = null;
if (key) {
  tmp = await mkdtemp(path.join(os.tmpdir(), "tessera-restore-"));
  plainDump = path.join(tmp, "database.dump");
  try {
    await decryptFile(dumpFile, plainDump, key);
  } catch (e) {
    await rm(tmp, { recursive: true, force: true });
    fail(e.message);
  }
  if ((await sha256File(plainDump)) !== manifest.dump.plainSha256) {
    await rm(tmp, { recursive: true, force: true });
    fail("the decrypted database dump does not match its checksum.");
  }
}
const restored = spawnSync(pgTool("pg_restore"), ["--no-owner", "--no-privileges", "--exit-on-error", "--single-transaction", "--dbname", dbName(target), plainDump], {
  env,
  stdio: ["ignore", "inherit", "inherit"],
});
if (tmp) await rm(tmp, { recursive: true, force: true });
if (restored.status !== 0) fail("pg_restore reported an error; the target database was left empty.");
targetTouched = true;

// 4. Documents.
if (manifest.files.length) {
  const filesDir = path.resolve(filesDirArg ?? `${process.env.STORAGE_DIR ?? "./storage/private"}-restored`);
  if (existsSync(filesDir) && (await readdir(filesDir)).length > 0) fail(`files folder ${filesDir} is not empty.`);
  if (key) {
    for (const f of manifest.files) {
      const plainRel = f.path.replace(/\.enc$/, "");
      const dst = path.join(filesDir, ...plainRel.split("/"));
      await mkdir(path.dirname(dst), { recursive: true });
      try {
        await decryptFile(path.join(backupDir, "files", f.path), dst, key);
      } catch (e) {
        fail(e.message);
      }
      if ((await sha256File(dst)) !== f.plainSha256) fail(`restored document ${plainRel} does not match its checksum.`);
    }
  } else {
    await cp(path.join(backupDir, "files"), filesDir, { recursive: true });
    for (const f of manifest.files) {
      if ((await sha256File(path.join(filesDir, f.path))) !== f.sha256) fail(`restored document ${f.path} does not match its checksum.`);
    }
  }
  const copied = await listFiles(filesDir);
  console.log(`Documents restored to ${filesDir} (${copied.length} file(s), checksums verified).`);
}

// 5. Verify contents against the manifest.
const after = await rowCounts(target);
const mismatches = Object.entries(manifest.rowCounts).filter(([t, n]) => after.counts[t] < n);
if (mismatches.length) fail(`row counts lower than at backup time: ${mismatches.map(([t, n]) => `${t} ${after.counts[t]}/${n}`).join(", ")}`);
if (manifest.lastAuditId && BigInt(after.lastAuditId ?? 0) < BigInt(manifest.lastAuditId)) fail("audit trail is shorter than at backup time.");
console.log("Row counts verified:");
for (const [t, n] of Object.entries(after.counts)) console.log(`  ${t.padEnd(16)} ${n} (backup: ${manifest.rowCounts[t]})`);

// 6. Optional: sessions in a restored copy belong to the past; sign everyone out.
if (revokeSessions) {
  const c = new pg.Client({ connectionString: cleanUrl(target) });
  await c.connect();
  const r = await c.query('delete from "session"');
  await c.end();
  console.log(`Revoked ${r.rowCount} session(s) in the restored database.`);
}

console.log(`Restore of ${manifest.createdAt} into "${dbName(target)}" completed and verified.`);
