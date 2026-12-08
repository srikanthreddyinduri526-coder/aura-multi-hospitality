-- Prisma stores DateTime values as UTC in "timestamp without time zone" columns.
-- CURRENT_TIMESTAMP follows the database session's TimeZone, so on a server not
-- set to UTC the previous migration wrote local wall-clock time (e.g. +05:30).
-- Use explicit UTC for the idle clock and the scan queue, and correct the rows
-- that migration filled in.
ALTER TABLE "session" ALTER COLUMN "lastActivityAt" SET DEFAULT timezone('UTC', now());
UPDATE "session" SET "lastActivityAt" = timezone('UTC', now()) WHERE "lastActivityAt" > timezone('UTC', now());
UPDATE "PatientDocument" SET "nextScanAt" = timezone('UTC', now())
  WHERE "scanStatus" = 'PENDING' AND "scanAttempts" = 0 AND "nextScanAt" > timezone('UTC', now());
