-- Integrity rules that the Prisma schema language cannot express.
-- Every rule here protects against concurrent writes or later tampering, so the
-- application can rely on the database instead of check-then-write races.

CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ───────────── Identifier sequences (server-generated record numbers) ─────────────
CREATE SEQUENCE IF NOT EXISTS mrn_seq START 100001;
CREATE SEQUENCE IF NOT EXISTS visit_seq START 1;
CREATE SEQUENCE IF NOT EXISTS admission_seq START 1;
CREATE SEQUENCE IF NOT EXISTS lab_order_seq START 1;
CREATE SEQUENCE IF NOT EXISTS prescription_seq START 1;
CREATE SEQUENCE IF NOT EXISTS invoice_seq START 1;
CREATE SEQUENCE IF NOT EXISTS receipt_seq START 1;

-- ───────────── Scheduling: no overlapping confirmed bookings per clinician ─────────
ALTER TABLE "Appointment"
  ADD CONSTRAINT appointment_schedule_complete CHECK (
    "status" NOT IN ('CONFIRMED', 'CHECKED_IN', 'COMPLETED')
    OR ("scheduledStart" IS NOT NULL AND "scheduledEnd" IS NOT NULL AND "clinicianId" IS NOT NULL)
  ),
  ADD CONSTRAINT appointment_schedule_order CHECK ("scheduledEnd" IS NULL OR "scheduledEnd" > "scheduledStart"),
  ADD CONSTRAINT appointment_proposal_order CHECK ("proposedEnd" IS NULL OR "proposedEnd" > "proposedStart");

ALTER TABLE "Appointment"
  ADD CONSTRAINT appointment_no_clinician_overlap
  EXCLUDE USING gist (
    "clinicianId" WITH =,
    tsrange("scheduledStart", "scheduledEnd", '[)') WITH &&
  ) WHERE ("status" IN ('CONFIRMED', 'CHECKED_IN'));

-- ───────────── Beds and admissions ─────────────
-- one active admission per patient
CREATE UNIQUE INDEX admission_one_active_per_patient
  ON "Admission" ("patientId") WHERE "status" = 'ACTIVE';
-- a bed can hold one open assignment; an admission has at most one open assignment
CREATE UNIQUE INDEX bed_assignment_one_open_per_bed
  ON "BedAssignment" ("bedId") WHERE "endedAt" IS NULL;
CREATE UNIQUE INDEX bed_assignment_one_open_per_admission
  ON "BedAssignment" ("admissionId") WHERE "endedAt" IS NULL;
ALTER TABLE "BedAssignment"
  ADD CONSTRAINT bed_assignment_order CHECK ("endedAt" IS NULL OR "endedAt" >= "startedAt");
ALTER TABLE "Admission"
  ADD CONSTRAINT admission_discharge_complete CHECK (
    "status" <> 'DISCHARGED' OR ("dischargedAt" IS NOT NULL AND "dischargedById" IS NOT NULL)
  );

-- ───────────── Clinical context: each order/note belongs to a visit or admission ───
ALTER TABLE "LabOrder"     ADD CONSTRAINT lab_order_context     CHECK ("visitId" IS NOT NULL OR "admissionId" IS NOT NULL);
ALTER TABLE "Prescription" ADD CONSTRAINT prescription_context  CHECK ("visitId" IS NOT NULL OR "admissionId" IS NOT NULL);
ALTER TABLE "ClinicalNote" ADD CONSTRAINT clinical_note_context CHECK ("visitId" IS NOT NULL OR "admissionId" IS NOT NULL);
ALTER TABLE "Charge"       ADD CONSTRAINT charge_context        CHECK ("visitId" IS NOT NULL OR "admissionId" IS NOT NULL);
ALTER TABLE "Invoice"      ADD CONSTRAINT invoice_context       CHECK ("visitId" IS NOT NULL OR "admissionId" IS NOT NULL);

-- ───────────── Pharmacy stock ─────────────
ALTER TABLE "StockBatch" ADD CONSTRAINT stock_batch_non_negative CHECK ("quantityOnHand" >= 0);
ALTER TABLE "PrescriptionItem"
  ADD CONSTRAINT prescription_item_quantities CHECK (
    "quantityPrescribed" > 0 AND "quantityDispensed" >= 0 AND "quantityDispensed" <= "quantityPrescribed"
  );
ALTER TABLE "DispenseLine" ADD CONSTRAINT dispense_line_positive CHECK ("quantity" > 0);

-- ───────────── Money ─────────────
ALTER TABLE "ServiceItem" ADD CONSTRAINT service_item_price_non_negative CHECK ("priceMinor" >= 0);
ALTER TABLE "Charge"
  ADD CONSTRAINT charge_amount_consistent CHECK ("quantity" > 0 AND "unitPriceMinor" >= 0 AND "amountMinor" = "quantity" * "unitPriceMinor");
ALTER TABLE "Invoice"
  ADD CONSTRAINT invoice_paid_within_total CHECK ("totalMinor" >= 0 AND "paidMinor" >= 0 AND "paidMinor" <= "totalMinor");
ALTER TABLE "Payment" ADD CONSTRAINT payment_positive CHECK ("amountMinor" > 0);

-- ───────────── Append-only history ─────────────
CREATE OR REPLACE FUNCTION reject_modification() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are append-only (attempted %)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END;
$$;

CREATE TRIGGER audit_event_append_only
  BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();
CREATE TRIGGER audit_event_no_truncate
  BEFORE TRUNCATE ON "AuditEvent"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_modification();

CREATE TRIGGER clinical_note_version_append_only
  BEFORE UPDATE OR DELETE ON "ClinicalNoteVersion"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();

CREATE TRIGGER lab_result_append_only
  BEFORE UPDATE OR DELETE ON "LabResult"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();

CREATE TRIGGER stock_movement_append_only
  BEFORE UPDATE OR DELETE ON "StockMovement"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();

CREATE TRIGGER invoice_line_append_only
  BEFORE UPDATE OR DELETE ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();

-- Issued invoices keep their identity and amounts; only payment progress and void
-- markers may change.
CREATE OR REPLACE FUNCTION invoice_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'invoices cannot be deleted; void them instead' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."number" <> OLD."number" OR NEW."totalMinor" <> OLD."totalMinor"
     OR NEW."patientId" <> OLD."patientId" OR NEW."issuedAt" <> OLD."issuedAt"
     OR NEW."issuedById" <> OLD."issuedById" THEN
    RAISE EXCEPTION 'issued invoice fields are immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER invoice_immutable_fields
  BEFORE UPDATE OR DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION invoice_guard();

CREATE OR REPLACE FUNCTION payment_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'payments cannot be deleted; reverse them instead' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NEW."amountMinor" <> OLD."amountMinor" OR NEW."invoiceId" <> OLD."invoiceId"
     OR NEW."receiptNumber" <> OLD."receiptNumber" OR NEW."method" <> OLD."method"
     OR NEW."receivedAt" <> OLD."receivedAt" OR NEW."receivedById" <> OLD."receivedById"
     OR (OLD."reversedAt" IS NOT NULL AND NEW."reversedAt" IS DISTINCT FROM OLD."reversedAt") THEN
    RAISE EXCEPTION 'recorded payment fields are immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER payment_immutable_fields
  BEFORE UPDATE OR DELETE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION payment_guard();

-- Finalized clinical notes cannot be rewritten except by appending a version
-- (content may only change together with a currentVersion bump).
CREATE OR REPLACE FUNCTION clinical_note_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" = 'FINAL' THEN
      RAISE EXCEPTION 'finalized notes cannot be deleted' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN OLD;
  END IF;
  IF OLD."status" = 'FINAL' THEN
    IF NEW."status" <> 'FINAL' OR NEW."authorId" <> OLD."authorId" OR NEW."patientId" <> OLD."patientId" THEN
      RAISE EXCEPTION 'finalized note identity is immutable' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF NEW."content" IS DISTINCT FROM OLD."content" AND NEW."currentVersion" <= OLD."currentVersion" THEN
      RAISE EXCEPTION 'finalized note content changes require a new version' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER clinical_note_finalized_guard
  BEFORE UPDATE OR DELETE ON "ClinicalNote"
  FOR EACH ROW EXECUTE FUNCTION clinical_note_guard();
