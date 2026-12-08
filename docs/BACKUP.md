# Backup and restore

A complete backup is **the database plus the private document folder (`STORAGE_DIR`)**. One without the other is not usable: document records point to files, and files without records cannot be found.

Both scripts read `.env` when it exists, and otherwise use the environment. The backup connects with `BACKUP_DATABASE_URL`, then `MIGRATE_DATABASE_URL` (the schema owner), then `DATABASE_URL`, whichever is set first. They need the PostgreSQL client tools (`pg_dump`, `pg_restore`, `createdb`) on `PATH`, or set `PG_BIN` to their folder. Credentials are passed to these tools through libpq environment variables, never on the command line.

## Encryption key

Backups are encrypted with AES-256-GCM using `BACKUP_ENCRYPTION_KEY`, which is 32 random bytes encoded as base64:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

- Outside `APP_ENV=development` or `test`, the backup script **refuses to run without a key**. It never writes an unencrypted copy of patient data in production.
- Each file is authenticated, so a modified or truncated file fails to decrypt rather than restoring silently corrupted data.
- The manifest records a key id: the first bytes of a hash of the key, not the key itself. The restore script uses it to reject the wrong key before it touches the target.
- **Keep the key apart from the backups**, for example in the hospital's password vault or a key-management service, with at least two named custodians.
- A backup cannot be restored without its key. If the key is changed, keep the old one for as long as backups made with it are retained.

## Taking a backup

```bash
npm run backup                         # writes backups/<timestamp>/
npm run backup -- --out /secure/path   # writes /secure/path/<timestamp>/
```

Each backup folder contains:

| File | Contents |
|---|---|
| `database.dump.enc` | Encrypted `pg_dump` custom-format dump (schema, data, triggers, constraints) |
| `files/*.enc` | Encrypted copy of every file in `STORAGE_DIR` |
| `manifest.json` | Time, database name, `pg_dump` version, the encryption algorithm and key id, and SHA-256 of every encrypted file and of its plaintext. Also row counts of key tables and the last audit event id. It contains no patient data. |

In development and test without a key, the files are written unencrypted, without the `.enc` suffix. Quarantined uploads (`QUARANTINE_DIR`) are not backed up: they are not yet available to anyone, and they are re-uploaded if lost.

**The folder is encrypted, but it still holds patient data.** After each backup:
- copy it to storage that the application server cannot delete (a different account, or object lock);
- keep at least daily backups for 30 days, plus monthly for the retention period your regulations require.

The row counts are read just before the dump. For an exact snapshot, take backups at a quiet time or from a read replica.

## Restoring

The restore script **never overwrites the live database**. It restores into a new, empty database and checks the result.

```bash
BACKUP_ENCRYPTION_KEY="<the key>" \
RESTORE_DATABASE_URL="postgresql://<user>:<password>@<host>:5432/hims_restore" \
  npm run restore -- backups/<timestamp> --files-dir /srv/hims/storage-restored --revoke-sessions
```

The script works through these steps, stopping at the first failure:
1. Recomputes SHA-256 for the dump and every document file, and stops if any differs from the manifest. For an encrypted backup, it stops if the key id does not match.
2. Refuses if `RESTORE_DATABASE_URL` points at the live `DATABASE_URL`. Creates the target database if it does not exist, and refuses if it already contains tables.
3. Decrypts the dump into a private temporary folder, checks its plaintext checksum, and runs `pg_restore` in a single transaction, so an error leaves the target empty. The decrypted dump is deleted afterwards.
4. Decrypts the documents into `--files-dir` (default `<STORAGE_DIR>-restored`, which must be empty) and re-verifies their plaintext checksums. If a file fails here, the script says that the target database and folder are incomplete and must be dropped before retrying.
5. Compares row counts and the last audit event id with the manifest, and stops if anything is missing.
6. With `--revoke-sessions`, deletes all sessions in the restored copy, so everyone must sign in again.

### Recovering production
1. Put the application in maintenance mode, or stop it.
2. Restore the latest good backup into a new database and files folder, as above.
3. Spot-check the restored copy: sign in, open a recent patient, and open a recent invoice and document.
4. Point `DATABASE_URL` and `STORAGE_DIR` at the restored copy and start the application.
5. Keep the old database untouched until the incident is closed.
6. Record the recovery in the incident log. Anything entered after the backup time must be re-entered from paper records.

## Restore test record

A full restore was run on **2026-12-08** against synthetic data: the test database after the integration test run, plus its 7 uploaded test documents.

| Check | Result |
|---|---|
| Dump and 7 file checksums | OK |
| `pg_restore` into new database `hims_restore_check` | OK |
| Row counts (Patient 54, Visit 18, Admission 12, ClinicalNote 10, LabOrder 12, Prescription 10, Charge 47, Invoice 6, Payment 8, PatientDocument 8, AuditEvent 127, user 19) | All equal to the manifest |
| Restored documents re-verified | 7/7 OK |
| `--revoke-sessions` | 1 session removed |
| Integrity triggers present after restore | 9 triggers, including `audit_event_append_only` and `audit_event_no_truncate` |
| Clinician double-booking exclusion constraint present | `appointment_no_clinician_overlap` |
| `UPDATE` on a restored audit row | Rejected: "AuditEvent rows are append-only" |
| Restore into the non-empty database again | Refused |
| Restore with `RESTORE_DATABASE_URL` equal to the live database | Refused |
| Restore from a backup with one byte appended to the dump | Refused (checksum mismatch) |

The scratch database and files were deleted after the test.

### Encrypted backups (2026-12-08)

Run on synthetic data after encryption was added.

| Check | Result |
|---|---|
| Encrypted backup of the development database | Dump and files written as `.enc` with key id recorded in the manifest |
| Restore with the wrong key | Refused before touching the target (key id mismatch) |
| Restore with the correct key into a new database | OK. All row counts and the last audit event id equal to the manifest. Sessions revoked. |
| Encrypted backup and restore of the test database with 20 document files | OK. All 20 files restored with identical names and identical plaintext (byte comparison). |
| A `.enc` file altered, with its manifest checksum updated to match | Refused: authenticated decryption failed |

The scratch databases and folders were deleted after the test.

**Still required:** repeat the test **in the target environment**, with the production key-handling procedure, before go-live. After that, repeat it at least quarterly and after every major upgrade. Record each run here.
