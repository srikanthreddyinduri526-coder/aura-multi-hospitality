-- AlterEnum
ALTER TYPE "StaffRole" ADD VALUE 'SUPER_ADMIN';
ALTER TYPE "StaffRole" ADD VALUE 'BRANCH_MANAGER';
ALTER TYPE "StaffRole" ADD VALUE 'MEDICAL_DIRECTOR';
ALTER TYPE "StaffRole" ADD VALUE 'DEPT_HEAD';
ALTER TYPE "StaffRole" ADD VALUE 'SURGEON';
ALTER TYPE "StaffRole" ADD VALUE 'ANESTHETIST';
ALTER TYPE "StaffRole" ADD VALUE 'RADIOLOGY_TECH';
ALTER TYPE "StaffRole" ADD VALUE 'INVENTORY_MANAGER';
ALTER TYPE "StaffRole" ADD VALUE 'FINANCE_MANAGER';
ALTER TYPE "StaffRole" ADD VALUE 'INVESTMENT_MANAGER';
ALTER TYPE "StaffRole" ADD VALUE 'INSURANCE_COORDINATOR';
ALTER TYPE "StaffRole" ADD VALUE 'HR_MANAGER';
ALTER TYPE "StaffRole" ADD VALUE 'PROCUREMENT_OFFICER';

-- AlterEnum
ALTER TYPE "ChargeCategory" ADD VALUE 'RADIOLOGY';

-- AlterEnum
ALTER TYPE "DocumentType" ADD VALUE 'RADIOLOGY_REPORT';

-- CreateEnum
CREATE TYPE "DemoRequestStatus" AS ENUM ('NEW', 'CONTACTED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "TariffPayerType" AS ENUM ('CASH', 'TPA', 'PMJAY', 'CGHS', 'CORPORATE');

-- CreateEnum
CREATE TYPE "ClinicalReviewCategory" AS ENUM ('M_AND_M', 'CREDENTIALING', 'PROTOCOL', 'INCIDENT');

-- CreateEnum
CREATE TYPE "ClinicalReviewStatus" AS ENUM ('OPEN', 'IN_REVIEW', 'CLOSED');

-- CreateEnum
CREATE TYPE "TheatreStatus" AS ENUM ('AVAILABLE', 'IN_USE', 'MAINTENANCE');

-- CreateEnum
CREATE TYPE "SurgeryStatus" AS ENUM ('SCHEDULED', 'PRE_OP', 'IN_SURGERY', 'RECOVERY', 'COMPLETED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "ModalityType" AS ENUM ('XRAY', 'CT', 'MRI', 'ULTRASOUND', 'ECHO', 'MAMMOGRAPHY');

-- CreateEnum
CREATE TYPE "RadiologyOrderStatus" AS ENUM ('ORDERED', 'SCHEDULED', 'IMAGING_DONE', 'REPORTED', 'VERIFIED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "InventoryCategory" AS ENUM ('SURGICAL_CONSUMABLE', 'PPE', 'LAB_REAGENT', 'IMPLANT', 'EQUIPMENT', 'LINEN', 'GENERAL');

-- CreateEnum
CREATE TYPE "InventoryMovementType" AS ENUM ('RECEIPT', 'ISSUE', 'ADJUSTMENT', 'RETURN');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'ORDERED', 'RECEIVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PayerKind" AS ENUM ('GOVERNMENT_PMJAY', 'PRIVATE_TPA', 'CORPORATE', 'CGHS_ECHS');

-- CreateEnum
CREATE TYPE "ClaimType" AS ENUM ('CASHLESS', 'REIMBURSEMENT', 'PMJAY');

-- CreateEnum
CREATE TYPE "ClaimStatus" AS ENUM ('PRE_AUTH_REQUESTED', 'PRE_AUTH_APPROVED', 'CLAIM_SUBMITTED', 'UNDER_QUERY', 'SETTLED', 'REJECTED');

-- CreateEnum
CREATE TYPE "LedgerAccountType" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE');

-- CreateEnum
CREATE TYPE "TreasuryInstrumentType" AS ENUM ('FIXED_DEPOSIT', 'TREASURY_BILL', 'MUTUAL_FUND', 'CORPORATE_BOND', 'RESERVE_ACCOUNT');

-- CreateEnum
CREATE TYPE "TreasuryStatus" AS ENUM ('ACTIVE', 'MATURED', 'REDEEMED');

-- CreateEnum
CREATE TYPE "TreasuryTxType" AS ENUM ('DEPOSIT', 'YIELD_CREDIT', 'REDEMPTION');

-- CreateEnum
CREATE TYPE "EmploymentType" AS ENUM ('FULL_TIME', 'PART_TIME', 'CONSULTANT', 'CONTRACT');

-- CreateEnum
CREATE TYPE "ShiftType" AS ENUM ('MORNING', 'EVENING', 'NIGHT', 'ON_CALL');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'HALF_DAY', 'ON_LEAVE');

-- CreateEnum
CREATE TYPE "PayrollStatus" AS ENUM ('DRAFT', 'APPROVED', 'PAID');

-- AlterTable
ALTER TABLE "Patient" ADD COLUMN "abhaNumber" TEXT,
ADD COLUMN "abhaAddress" TEXT;

-- AlterTable
ALTER TABLE "PatientDocument" ADD COLUMN "sourceRadiologyOrderId" TEXT;

-- CreateTable
CREATE TABLE "AbdmConfig" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "hfrId" TEXT NOT NULL,
    "hipId" TEXT NOT NULL,
    "hiuId" TEXT NOT NULL,
    "hprEnabled" BOOLEAN NOT NULL DEFAULT true,
    "abhaVerificationEnabled" BOOLEAN NOT NULL DEFAULT true,
    "sandboxMode" BOOLEAN NOT NULL DEFAULT true,
    "consentExpiryHours" INTEGER NOT NULL DEFAULT 24,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AbdmConfig_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DemoRequest" (
    "id" TEXT NOT NULL,
    "hospitalName" TEXT NOT NULL,
    "contactName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "city" TEXT,
    "bedCount" INTEGER NOT NULL DEFAULT 50,
    "modulesInterest" TEXT,
    "status" "DemoRequestStatus" NOT NULL DEFAULT 'NEW',
    "notes" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DemoRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HospitalBranch" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "phone" TEXT,
    "hfrId" TEXT,
    "bedCapacity" INTEGER NOT NULL DEFAULT 50,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "HospitalBranch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TariffPlan" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "payerType" "TariffPayerType" NOT NULL,
    "discountPercent" INTEGER NOT NULL DEFAULT 0,
    "markupPercent" INTEGER NOT NULL DEFAULT 0,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TariffPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TariffRate" (
    "id" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "serviceItemId" TEXT NOT NULL,
    "rateMinor" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TariffRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClinicalReview" (
    "id" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "category" "ClinicalReviewCategory" NOT NULL,
    "departmentId" TEXT,
    "leadStaffId" TEXT,
    "status" "ClinicalReviewStatus" NOT NULL DEFAULT 'OPEN',
    "summary" TEXT NOT NULL,
    "actionPlan" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClinicalReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperatingTheatre" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "specialty" TEXT NOT NULL,
    "status" "TheatreStatus" NOT NULL DEFAULT 'AVAILABLE',
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "OperatingTheatre_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SurgicalCase" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "visitId" TEXT,
    "admissionId" TEXT,
    "theatreId" TEXT NOT NULL,
    "procedureName" TEXT NOT NULL,
    "specialty" TEXT NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'ROUTINE',
    "status" "SurgeryStatus" NOT NULL DEFAULT 'SCHEDULED',
    "leadSurgeonId" TEXT NOT NULL,
    "anesthetistId" TEXT,
    "scheduledStart" TIMESTAMP(3) NOT NULL,
    "scheduledEnd" TIMESTAMP(3) NOT NULL,
    "actualStart" TIMESTAMP(3),
    "actualEnd" TIMESTAMP(3),
    "whoChecklistDone" BOOLEAN NOT NULL DEFAULT false,
    "asaGrade" TEXT,
    "anesthesiaType" TEXT,
    "preOpNotes" TEXT,
    "anesthesiaNotes" TEXT,
    "operativeNotes" TEXT,
    "postOpOrders" TEXT,
    "serviceItemId" TEXT,
    "cancelReason" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SurgicalCase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RadiologyModality" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "modalityType" "ModalityType" NOT NULL,
    "bodyPart" TEXT NOT NULL,
    "serviceItemId" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "RadiologyModality_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RadiologyOrder" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "visitId" TEXT,
    "admissionId" TEXT,
    "modalityId" TEXT NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'ROUTINE',
    "clinicalInfo" TEXT,
    "contrastRequired" BOOLEAN NOT NULL DEFAULT false,
    "status" "RadiologyOrderStatus" NOT NULL DEFAULT 'ORDERED',
    "orderedById" TEXT NOT NULL,
    "orderedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "scheduledFor" TIMESTAMP(3),
    "performedById" TEXT,
    "performedAt" TIMESTAMP(3),
    "findings" TEXT,
    "impression" TEXT,
    "reportedById" TEXT,
    "reportedAt" TIMESTAMP(3),
    "verifiedById" TEXT,
    "verifiedAt" TIMESTAMP(3),
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "idempotencyKey" TEXT NOT NULL,

    CONSTRAINT "RadiologyOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryItem" (
    "id" TEXT NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "InventoryCategory" NOT NULL,
    "unit" TEXT NOT NULL,
    "unitCostMinor" INTEGER NOT NULL,
    "quantityOnHand" INTEGER NOT NULL DEFAULT 0,
    "reorderLevel" INTEGER NOT NULL DEFAULT 20,
    "location" TEXT,
    "expiryDate" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InventoryItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InventoryMovement" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "type" "InventoryMovementType" NOT NULL,
    "quantity" INTEGER NOT NULL,
    "balanceAfter" INTEGER NOT NULL,
    "departmentId" TEXT,
    "reference" TEXT,
    "reason" TEXT,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "InventoryMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vendor" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "gstin" TEXT,
    "contactName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "category" TEXT NOT NULL,
    "paymentTerms" TEXT NOT NULL DEFAULT 'Net 30',
    "rating" INTEGER NOT NULL DEFAULT 4,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Vendor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrder" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "vendorId" TEXT NOT NULL,
    "departmentId" TEXT,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "expectedDate" DATE,
    "totalMinor" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "receivedById" TEXT,
    "receivedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseOrderItem" (
    "id" TEXT NOT NULL,
    "poId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "inventoryItemId" TEXT,
    "quantity" INTEGER NOT NULL,
    "unitCostMinor" INTEGER NOT NULL,
    "totalMinor" INTEGER NOT NULL,
    "receivedQty" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "PurchaseOrderItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsurancePayer" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "PayerKind" NOT NULL,
    "annualCapMinor" INTEGER,
    "contactPhone" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "InsurancePayer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InsuranceClaim" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "payerId" TEXT NOT NULL,
    "invoiceId" TEXT,
    "visitId" TEXT,
    "admissionId" TEXT,
    "policyNumber" TEXT NOT NULL,
    "abhaOrFamilyId" TEXT,
    "claimType" "ClaimType" NOT NULL,
    "status" "ClaimStatus" NOT NULL DEFAULT 'PRE_AUTH_REQUESTED',
    "claimedMinor" INTEGER NOT NULL,
    "approvedMinor" INTEGER NOT NULL DEFAULT 0,
    "settledMinor" INTEGER NOT NULL DEFAULT 0,
    "coPayMinor" INTEGER NOT NULL DEFAULT 0,
    "tpaReference" TEXT,
    "queryNotes" TEXT,
    "rejectionReason" TEXT,
    "coordinatorId" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3),
    "settledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InsuranceClaim_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "LedgerAccountType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalEntry" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "entryDate" DATE NOT NULL,
    "description" TEXT NOT NULL,
    "reference" TEXT,
    "sourceModule" TEXT,
    "postedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "JournalEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "JournalLine" (
    "id" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "accountId" TEXT NOT NULL,
    "debitMinor" INTEGER NOT NULL DEFAULT 0,
    "creditMinor" INTEGER NOT NULL DEFAULT 0,
    "memo" TEXT,

    CONSTRAINT "JournalLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryInstrument" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "instrumentType" "TreasuryInstrumentType" NOT NULL,
    "institution" TEXT NOT NULL,
    "principalMinor" INTEGER NOT NULL,
    "annualYieldBps" INTEGER NOT NULL,
    "startDate" DATE NOT NULL,
    "maturityDate" DATE,
    "accruedYieldMinor" INTEGER NOT NULL DEFAULT 0,
    "status" "TreasuryStatus" NOT NULL DEFAULT 'ACTIVE',
    "managedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TreasuryInstrument_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TreasuryTransaction" (
    "id" TEXT NOT NULL,
    "instrumentId" TEXT NOT NULL,
    "type" "TreasuryTxType" NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "notes" TEXT,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TreasuryTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EmployeeRecord" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "employeeCode" TEXT NOT NULL,
    "designation" TEXT NOT NULL,
    "employmentType" "EmploymentType" NOT NULL DEFAULT 'FULL_TIME',
    "joiningDate" DATE NOT NULL,
    "baseSalaryMinor" INTEGER NOT NULL,
    "allowancesMinor" INTEGER NOT NULL DEFAULT 0,
    "deductionsMinor" INTEGER NOT NULL DEFAULT 0,
    "leaveBalanceDays" INTEGER NOT NULL DEFAULT 18,
    "bankAccountMasked" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmployeeRecord_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShiftRoster" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "departmentId" TEXT,
    "shiftDate" DATE NOT NULL,
    "shiftType" "ShiftType" NOT NULL,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ShiftRoster_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AttendanceLog" (
    "id" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "checkInNote" TEXT,
    "recordedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AttendanceLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollRun" (
    "id" TEXT NOT NULL,
    "periodLabel" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" "PayrollStatus" NOT NULL DEFAULT 'DRAFT',
    "totalGrossMinor" INTEGER NOT NULL DEFAULT 0,
    "totalNetMinor" INTEGER NOT NULL DEFAULT 0,
    "staffCount" INTEGER NOT NULL DEFAULT 0,
    "generatedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "PayrollRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PayrollSlip" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "staffId" TEXT NOT NULL,
    "baseMinor" INTEGER NOT NULL,
    "allowancesMinor" INTEGER NOT NULL,
    "deductionsMinor" INTEGER NOT NULL,
    "netMinor" INTEGER NOT NULL,
    "daysPresent" INTEGER NOT NULL DEFAULT 26,

    CONSTRAINT "PayrollSlip_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DemoRequest_status_createdAt_idx" ON "DemoRequest"("status", "createdAt");
CREATE UNIQUE INDEX "HospitalBranch_code_key" ON "HospitalBranch"("code");
CREATE UNIQUE INDEX "TariffPlan_code_key" ON "TariffPlan"("code");
CREATE UNIQUE INDEX "TariffRate_planId_serviceItemId_key" ON "TariffRate"("planId", "serviceItemId");
CREATE INDEX "ClinicalReview_status_createdAt_idx" ON "ClinicalReview"("status", "createdAt");
CREATE UNIQUE INDEX "OperatingTheatre_code_key" ON "OperatingTheatre"("code");
CREATE UNIQUE INDEX "SurgicalCase_number_key" ON "SurgicalCase"("number");
CREATE INDEX "SurgicalCase_status_scheduledStart_idx" ON "SurgicalCase"("status", "scheduledStart");
CREATE UNIQUE INDEX "RadiologyModality_code_key" ON "RadiologyModality"("code");
CREATE UNIQUE INDEX "RadiologyOrder_number_key" ON "RadiologyOrder"("number");
CREATE UNIQUE INDEX "RadiologyOrder_idempotencyKey_key" ON "RadiologyOrder"("idempotencyKey");
CREATE INDEX "RadiologyOrder_status_orderedAt_idx" ON "RadiologyOrder"("status", "orderedAt");
CREATE UNIQUE INDEX "InventoryItem_sku_key" ON "InventoryItem"("sku");
CREATE INDEX "InventoryMovement_itemId_createdAt_idx" ON "InventoryMovement"("itemId", "createdAt");
CREATE UNIQUE INDEX "Vendor_code_key" ON "Vendor"("code");
CREATE UNIQUE INDEX "PurchaseOrder_number_key" ON "PurchaseOrder"("number");
CREATE INDEX "PurchaseOrder_status_createdAt_idx" ON "PurchaseOrder"("status", "createdAt");
CREATE UNIQUE INDEX "InsurancePayer_code_key" ON "InsurancePayer"("code");
CREATE UNIQUE INDEX "InsuranceClaim_number_key" ON "InsuranceClaim"("number");
CREATE INDEX "InsuranceClaim_status_createdAt_idx" ON "InsuranceClaim"("status", "createdAt");
CREATE INDEX "InsuranceClaim_patientId_idx" ON "InsuranceClaim"("patientId");
CREATE UNIQUE INDEX "LedgerAccount_code_key" ON "LedgerAccount"("code");
CREATE UNIQUE INDEX "JournalEntry_number_key" ON "JournalEntry"("number");
CREATE INDEX "JournalEntry_entryDate_idx" ON "JournalEntry"("entryDate");
CREATE UNIQUE INDEX "TreasuryInstrument_code_key" ON "TreasuryInstrument"("code");
CREATE INDEX "TreasuryTransaction_instrumentId_createdAt_idx" ON "TreasuryTransaction"("instrumentId", "createdAt");
CREATE UNIQUE INDEX "EmployeeRecord_staffId_key" ON "EmployeeRecord"("staffId");
CREATE UNIQUE INDEX "EmployeeRecord_employeeCode_key" ON "EmployeeRecord"("employeeCode");
CREATE INDEX "ShiftRoster_shiftDate_idx" ON "ShiftRoster"("shiftDate");
CREATE UNIQUE INDEX "ShiftRoster_staffId_shiftDate_shiftType_key" ON "ShiftRoster"("staffId", "shiftDate", "shiftType");
CREATE INDEX "AttendanceLog_date_idx" ON "AttendanceLog"("date");
CREATE UNIQUE INDEX "AttendanceLog_staffId_date_key" ON "AttendanceLog"("staffId", "date");
CREATE UNIQUE INDEX "PayrollRun_year_month_key" ON "PayrollRun"("year", "month");
CREATE UNIQUE INDEX "PayrollSlip_runId_staffId_key" ON "PayrollSlip"("runId", "staffId");

-- AddForeignKey
ALTER TABLE "PatientDocument" ADD CONSTRAINT "PatientDocument_sourceRadiologyOrderId_fkey" FOREIGN KEY ("sourceRadiologyOrderId") REFERENCES "RadiologyOrder"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "TariffRate" ADD CONSTRAINT "TariffRate_planId_fkey" FOREIGN KEY ("planId") REFERENCES "TariffPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TariffRate" ADD CONSTRAINT "TariffRate_serviceItemId_fkey" FOREIGN KEY ("serviceItemId") REFERENCES "ServiceItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClinicalReview" ADD CONSTRAINT "ClinicalReview_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ClinicalReview" ADD CONSTRAINT "ClinicalReview_leadStaffId_fkey" FOREIGN KEY ("leadStaffId") REFERENCES "StaffProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SurgicalCase" ADD CONSTRAINT "SurgicalCase_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SurgicalCase" ADD CONSTRAINT "SurgicalCase_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SurgicalCase" ADD CONSTRAINT "SurgicalCase_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "Admission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SurgicalCase" ADD CONSTRAINT "SurgicalCase_theatreId_fkey" FOREIGN KEY ("theatreId") REFERENCES "OperatingTheatre"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SurgicalCase" ADD CONSTRAINT "SurgicalCase_leadSurgeonId_fkey" FOREIGN KEY ("leadSurgeonId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "SurgicalCase" ADD CONSTRAINT "SurgicalCase_anesthetistId_fkey" FOREIGN KEY ("anesthetistId") REFERENCES "StaffProfile"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "SurgicalCase" ADD CONSTRAINT "SurgicalCase_serviceItemId_fkey" FOREIGN KEY ("serviceItemId") REFERENCES "ServiceItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RadiologyModality" ADD CONSTRAINT "RadiologyModality_serviceItemId_fkey" FOREIGN KEY ("serviceItemId") REFERENCES "ServiceItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RadiologyOrder" ADD CONSTRAINT "RadiologyOrder_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RadiologyOrder" ADD CONSTRAINT "RadiologyOrder_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RadiologyOrder" ADD CONSTRAINT "RadiologyOrder_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "Admission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RadiologyOrder" ADD CONSTRAINT "RadiologyOrder_modalityId_fkey" FOREIGN KEY ("modalityId") REFERENCES "RadiologyModality"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "InventoryItem"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InventoryMovement" ADD CONSTRAINT "InventoryMovement_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "Vendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_poId_fkey" FOREIGN KEY ("poId") REFERENCES "PurchaseOrder"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderItem" ADD CONSTRAINT "PurchaseOrderItem_inventoryItemId_fkey" FOREIGN KEY ("inventoryItemId") REFERENCES "InventoryItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_payerId_fkey" FOREIGN KEY ("payerId") REFERENCES "InsurancePayer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "Invoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT "InsuranceClaim_admissionId_fkey" FOREIGN KEY ("admissionId") REFERENCES "Admission"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "JournalEntry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "JournalLine" ADD CONSTRAINT "JournalLine_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "LedgerAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "TreasuryTransaction" ADD CONSTRAINT "TreasuryTransaction_instrumentId_fkey" FOREIGN KEY ("instrumentId") REFERENCES "TreasuryInstrument"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EmployeeRecord" ADD CONSTRAINT "EmployeeRecord_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShiftRoster" ADD CONSTRAINT "ShiftRoster_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ShiftRoster" ADD CONSTRAINT "ShiftRoster_departmentId_fkey" FOREIGN KEY ("departmentId") REFERENCES "Department"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "AttendanceLog" ADD CONSTRAINT "AttendanceLog_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollSlip" ADD CONSTRAINT "PayrollSlip_runId_fkey" FOREIGN KEY ("runId") REFERENCES "PayrollRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "PayrollSlip" ADD CONSTRAINT "PayrollSlip_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "StaffProfile"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Sequences for new modules
CREATE SEQUENCE IF NOT EXISTS surgery_seq START 1;
CREATE SEQUENCE IF NOT EXISTS radiology_seq START 1;
CREATE SEQUENCE IF NOT EXISTS po_seq START 1;
CREATE SEQUENCE IF NOT EXISTS claim_seq START 1;
CREATE SEQUENCE IF NOT EXISTS journal_seq START 1;
CREATE SEQUENCE IF NOT EXISTS treasury_seq START 1;

-- Integrity constraints
ALTER TABLE "InventoryItem" ADD CONSTRAINT inventory_item_non_negative CHECK ("quantityOnHand" >= 0);
ALTER TABLE "InsuranceClaim" ADD CONSTRAINT claim_amounts_non_negative CHECK ("claimedMinor" >= 0 AND "approvedMinor" >= 0 AND "settledMinor" >= 0 AND "coPayMinor" >= 0);
ALTER TABLE "JournalLine" ADD CONSTRAINT journal_line_amounts CHECK ("debitMinor" >= 0 AND "creditMinor" >= 0 AND ("debitMinor" > 0 OR "creditMinor" > 0));
ALTER TABLE "TreasuryInstrument" ADD CONSTRAINT treasury_principal_non_negative CHECK ("principalMinor" >= 0);

-- Append-only ledger triggers
CREATE TRIGGER inventory_movement_append_only
  BEFORE UPDATE OR DELETE ON "InventoryMovement"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();

CREATE TRIGGER journal_line_append_only
  BEFORE UPDATE OR DELETE ON "JournalLine"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();

CREATE TRIGGER treasury_transaction_append_only
  BEFORE UPDATE OR DELETE ON "TreasuryTransaction"
  FOR EACH ROW EXECUTE FUNCTION reject_modification();
