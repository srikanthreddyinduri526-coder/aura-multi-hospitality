-- Staff idle-session expiry
ALTER TABLE "session" ADD COLUMN "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- Malware scanning of uploaded documents
CREATE TYPE "ScanStatus" AS ENUM ('PENDING', 'CLEAN', 'INFECTED', 'FAILED');

ALTER TABLE "PatientDocument"
  ADD COLUMN "scanStatus" "ScanStatus",
  ADD COLUMN "scanAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "scanError" TEXT,
  ADD COLUMN "scanSignature" TEXT,
  ADD COLUMN "scannedAt" TIMESTAMP(3),
  ADD COLUMN "nextScanAt" TIMESTAMP(3);

CREATE INDEX "PatientDocument_scanStatus_nextScanAt_idx" ON "PatientDocument"("scanStatus", "nextScanAt");

-- Files uploaded before scanning existed were stored without a scan. They are
-- marked PENDING and withheld until `npm run scan:pending` (or a staff retry)
-- scans them where they are.
UPDATE "PatientDocument" SET "scanStatus" = 'PENDING', "nextScanAt" = CURRENT_TIMESTAMP WHERE "fileKey" IS NOT NULL;

-- Only a clean file may be published; a file-less document has no scan state.
ALTER TABLE "PatientDocument" ADD CONSTRAINT "document_scan_state" CHECK (
  ("fileKey" IS NULL AND "scanStatus" IS NULL) OR ("fileKey" IS NOT NULL AND "scanStatus" IS NOT NULL)
);
CREATE OR REPLACE FUNCTION document_publish_requires_clean_scan() RETURNS trigger AS $$
BEGIN
  -- Checked when a document becomes PUBLISHED. Documents published before scanning
  -- existed keep their status but are withheld by the application until clean.
  IF NEW."status" = 'PUBLISHED' AND (TG_OP = 'INSERT' OR OLD."status" IS DISTINCT FROM 'PUBLISHED')
     AND NEW."fileKey" IS NOT NULL AND NEW."scanStatus" IS DISTINCT FROM 'CLEAN' THEN
    RAISE EXCEPTION 'document % cannot be published before its file has scanned clean', NEW."id" USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER document_publish_requires_clean_scan
  BEFORE INSERT OR UPDATE OF "status" ON "PatientDocument"
  FOR EACH ROW EXECUTE FUNCTION document_publish_requires_clean_scan();
