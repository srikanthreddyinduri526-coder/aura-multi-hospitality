/* Synthetic demonstration data for local development.
 * Every person, phone number and address here is invented. E-mail addresses use
 * the reserved .test domain. Runs only when APP_ENV is exactly development or test. */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { hashPassword } from "better-auth/crypto";
import { PrismaClient, type Prisma } from "../src/generated/prisma/client";
import { hospitalDateKey, zonedLocalToUtc } from "../src/lib/format";

// Only an exact "development" or "test" may seed: an unset, misspelt or unknown
// APP_ENV ("prod", "Production", "staging") is treated as production.
if (process.env.APP_ENV !== "development" && process.env.APP_ENV !== "test") {
  console.error("Refusing to seed demo data: APP_ENV must be exactly development or test.");
  process.exit(1);
}

const url = process.env.SEED_DATABASE_URL ?? process.env.DATABASE_URL!;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });

export const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? "HospitalDemo@123";
const TZ = "Asia/Kolkata";
const todayKey = hospitalDateKey(new Date(), TZ);
const at = (dayOffset: number, hhmm: string) => {
  const base = new Date(todayKey + "T00:00:00Z");
  base.setUTCDate(base.getUTCDate() + dayOffset);
  return zonedLocalToUtc(`${base.toISOString().slice(0, 10)}T${hhmm}`, TZ)!;
};
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000);
const dateOnly = (s: string) => new Date(s + "T00:00:00Z");
const rupees = (n: number) => Math.round(n * 100);

async function seq(name: string, prefix: (n: bigint) => string) {
  const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT nextval('${name}') AS n`);
  return prefix(BigInt(r[0].n));
}
const year = new Date().getFullYear();
const nextMrn = () => seq("mrn_seq", (n) => `MRN-${n}`);
const nextVisit = () => seq("visit_seq", (n) => `OP-${year}-${n.toString().padStart(5, "0")}`);
const nextAdm = () => seq("admission_seq", (n) => `IP-${year}-${n.toString().padStart(5, "0")}`);
const nextLab = () => seq("lab_order_seq", (n) => `LAB-${year}-${n.toString().padStart(5, "0")}`);
const nextRx = () => seq("prescription_seq", (n) => `RX-${year}-${n.toString().padStart(5, "0")}`);
const nextInv = () => seq("invoice_seq", (n) => `INV-${year}-${n.toString().padStart(6, "0")}`);
const nextRct = () => seq("receipt_seq", (n) => `RCT-${year}-${n.toString().padStart(6, "0")}`);
const nextSurg = () => seq("surgery_seq", (n) => `OT-${year}-${n.toString().padStart(5, "0")}`);
const nextRad = () => seq("radiology_seq", (n) => `RAD-${year}-${n.toString().padStart(5, "0")}`);
const nextPo = () => seq("po_seq", (n) => `PO-${year}-${n.toString().padStart(5, "0")}`);
const nextClaim = () => seq("claim_seq", (n) => `CLM-${year}-${n.toString().padStart(5, "0")}`);
const nextJournal = () => seq("journal_seq", (n) => `JRN-${year}-${n.toString().padStart(5, "0")}`);
const nextTreasury = () => seq("treasury_seq", (n) => `TRS-${year}-${n.toString().padStart(5, "0")}`);

async function main() {
  if (await prisma.hospitalSetting.findUnique({ where: { id: 1 } })) {
    console.log("Database already seeded. Run `npm run db:reset` to start over.");
    return;
  }
  const passwordHash = await hashPassword(DEMO_PASSWORD);

  await prisma.hospitalSetting.create({
    data: {
      id: 1,
      name: "Aura Multi Hospitality",
      shortName: "Aura",
      addressLine: "42 Jubilee Hills, Hyderabad",
      phone: "+91 40 2355 1000",
      currency: "INR",
      currencyLocale: "en-IN",
      timezone: TZ,
    },
  });

  // ── Service catalog ──
  const svc = async (code: string, name: string, category: Prisma.ServiceItemCreateInput["category"], price: number) =>
    prisma.serviceItem.create({ data: { code, name, category, priceMinor: rupees(price) } });
  const s = {
    consGM: await svc("CON-GM", "Consultation — General Medicine", "CONSULTATION", 500),
    consPed: await svc("CON-PED", "Consultation — Paediatrics", "CONSULTATION", 450),
    consOrt: await svc("CON-ORT", "Consultation — Orthopaedics", "CONSULTATION", 600),
    consCar: await svc("CON-CAR", "Consultation — Cardiology", "CONSULTATION", 800),
    roomGen: await svc("RM-GEN", "General ward bed (per day)", "ROOM", 1500),
    roomPvt: await svc("RM-PVT", "Private room (per day)", "ROOM", 4500),
    roomIcu: await svc("RM-ICU", "ICU bed (per day)", "ROOM", 9000),
    nursing: await svc("NUR-DAY", "Nursing care (per day)", "NURSING", 600),
    ecg: await svc("PRC-ECG", "Electrocardiogram (ECG)", "PROCEDURE", 350),
    dressing: await svc("PRC-DRS", "Wound dressing", "PROCEDURE", 250),
    labCbc: await svc("LAB-CBC", "Complete blood count", "LABORATORY", 350),
    labFbs: await svc("LAB-FBS", "Fasting blood glucose", "LABORATORY", 120),
    labCre: await svc("LAB-CRE", "Serum creatinine", "LABORATORY", 250),
    labTsh: await svc("LAB-TSH", "Thyroid stimulating hormone", "LABORATORY", 450),
    labCrp: await svc("LAB-CRP", "C-reactive protein", "LABORATORY", 400),
    labMal: await svc("LAB-MAL", "Malaria antigen", "LABORATORY", 300),
    labLip: await svc("LAB-CHL", "Total cholesterol", "LABORATORY", 200),
    labUri: await svc("LAB-URI", "Urine routine", "LABORATORY", 150),
    radXray: await svc("RAD-CXR", "Chest X-Ray (PA View)", "RADIOLOGY", 650),
    radCt: await svc("RAD-CTB", "CT Brain (Plain)", "RADIOLOGY", 3500),
    radMri: await svc("RAD-MRI", "MRI Cardiac / Spine", "RADIOLOGY", 7500),
    radUsg: await svc("RAD-USG", "Ultrasound Abdomen & Pelvis", "RADIOLOGY", 1400),
    radEcho: await svc("RAD-ECHO", "2D Echocardiography + Doppler", "RADIOLOGY", 2200),
    surgLap: await svc("SUR-LAP", "Laparoscopic Cholecystectomy", "PROCEDURE", 45000),
    surgCabg: await svc("SUR-CABG", "Coronary Artery Bypass Graft (CABG)", "PROCEDURE", 185000),
  };

  // ── Departments ──
  const dept = async (code: string, name: string, kind: Prisma.DepartmentCreateInput["kind"], appts: boolean, consult?: string) =>
    prisma.department.create({ data: { code, name, kind, acceptsAppointments: appts, consultationItemId: consult ?? null } });
  const d = {
    gm: await dept("GM", "General Medicine", "CLINICAL", true, s.consGM.id),
    ped: await dept("PED", "Paediatrics", "CLINICAL", true, s.consPed.id),
    ort: await dept("ORT", "Orthopaedics", "CLINICAL", true, s.consOrt.id),
    car: await dept("CAR", "Cardiology", "CLINICAL", true, s.consCar.id),
    lab: await dept("LAB", "Laboratory", "LABORATORY", false),
    phm: await dept("PHM", "Pharmacy", "PHARMACY", false),
    nur: await dept("NUR", "Nursing", "NURSING", false),
    adm: await dept("ADM", "Administration", "ADMINISTRATIVE", false),
    srg: await dept("SRG", "General & Laparoscopic Surgery", "CLINICAL", true, s.consGM.id),
    rad: await dept("RAD", "Radiology & Imaging", "CLINICAL", false),
  };

  // ── Wards, rooms, beds ──
  const ward = async (code: string, name: string, deptId: string, dailyItemId: string, rooms: [string, string[]][]) => {
    const w = await prisma.ward.create({ data: { code, name, departmentId: deptId, dailyItemId } });
    for (const [room, beds] of rooms) {
      const r = await prisma.room.create({ data: { wardId: w.id, name: room } });
      for (const b of beds) await prisma.bed.create({ data: { roomId: r.id, label: b } });
    }
    return w;
  };
  const wA = await ward("GW-A", "General Ward A", d.gm.id, s.roomGen.id, [["A1", ["A1-1", "A1-2", "A1-3", "A1-4"]], ["A2", ["A2-1", "A2-2", "A2-3", "A2-4"]]]);
  const wB = await ward("GW-B", "General Ward B", d.gm.id, s.roomGen.id, [["B1", ["B1-1", "B1-2", "B1-3", "B1-4"]], ["B2", ["B2-1", "B2-2", "B2-3"]]]);
  const wP = await ward("PVT", "Private Rooms", d.gm.id, s.roomPvt.id, [["P101", ["P101"]], ["P102", ["P102"]], ["P103", ["P103"]], ["P104", ["P104"]]]);
  const wI = await ward("ICU", "Intensive Care", d.car.id, s.roomIcu.id, [["ICU", ["ICU-1", "ICU-2", "ICU-3", "ICU-4"]]]);
  const bed = async (label: string) => prisma.bed.findFirstOrThrow({ where: { label } });
  await prisma.bed.update({ where: { id: (await bed("B2-3")).id }, data: { outOfService: true, outOfServiceReason: "Bed frame repair" } });
  await prisma.bed.update({ where: { id: (await bed("ICU-4")).id }, data: { outOfService: true, outOfServiceReason: "Monitor calibration" } });

  // ── Staff ──
  type StaffSpec = {
    email: string;
    name: string;
    title?: string;
    roles: Prisma.StaffProfileCreateInput["roles"];
    dept?: string;
    scope?: "ASSIGNED" | "DEPARTMENT" | "HOSPITAL";
    clinician?: boolean;
    wards?: string[];
  };
  const mkUser = async (email: string, name: string, kind: "STAFF" | "PATIENT") => {
    const id = randomUUID();
    await prisma.user.create({ data: { id, email, name, emailVerified: true, kind } });
    await prisma.account.create({ data: { id: randomUUID(), accountId: id, providerId: "credential", userId: id, password: passwordHash } });
    return id;
  };
  const mkStaff = async (sp: StaffSpec) => {
    const userId = await mkUser(sp.email, sp.name, "STAFF");
    return prisma.staffProfile.create({
      data: {
        userId,
        displayName: sp.name,
        title: sp.title ?? null,
        roles: sp.roles as never,
        departmentId: sp.dept ?? null,
        careScope: sp.scope ?? "ASSIGNED",
        isClinician: !!sp.clinician,
        wards: sp.wards ? { create: sp.wards.map((wardId) => ({ wardId })) } : undefined,
      },
    });
  };
  const st = {
    admin: await mkStaff({ email: "admin@riverbend.test", name: "Asha Verma", title: "Hospital Administrator", roles: ["ADMIN"], dept: d.adm.id }),
    reception: await mkStaff({ email: "reception@riverbend.test", name: "Ravi Kumar", title: "Front Desk", roles: ["RECEPTIONIST"], dept: d.adm.id }),
    mehta: await mkStaff({ email: "dr.mehta@riverbend.test", name: "Dr. Neha Mehta", title: "Consultant Physician", roles: ["DOCTOR"], dept: d.gm.id, clinician: true }),
    iyer: await mkStaff({ email: "dr.iyer@riverbend.test", name: "Dr. Arjun Iyer", title: "Physician", roles: ["DOCTOR"], dept: d.gm.id, clinician: true, scope: "DEPARTMENT" }),
    rao: await mkStaff({ email: "dr.rao@riverbend.test", name: "Dr. Kavya Rao", title: "Paediatrician", roles: ["DOCTOR"], dept: d.ped.id, clinician: true }),
    fernandes: await mkStaff({ email: "dr.fernandes@riverbend.test", name: "Dr. Leon Fernandes", title: "Orthopaedic Surgeon", roles: ["DOCTOR"], dept: d.ort.id, clinician: true }),
    bose: await mkStaff({ email: "dr.bose@riverbend.test", name: "Dr. Ishaan Bose", title: "Cardiologist", roles: ["DOCTOR"], dept: d.car.id, clinician: true }),
    nurse: await mkStaff({ email: "nurse@riverbend.test", name: "Meera Thomas", title: "Staff Nurse", roles: ["NURSE"], dept: d.nur.id, wards: [wA.id, wB.id, wP.id] }),
    nurseIcu: await mkStaff({ email: "nurse.icu@riverbend.test", name: "Joseph D'Souza", title: "ICU Nurse", roles: ["NURSE"], dept: d.nur.id, wards: [wI.id] }),
    lab: await mkStaff({ email: "lab@riverbend.test", name: "Sanjay Patel", title: "Lab Technologist", roles: ["LAB_STAFF"], dept: d.lab.id }),
    labLead: await mkStaff({ email: "lab.lead@riverbend.test", name: "Fatima Shaikh", title: "Senior Lab Scientist", roles: ["LAB_STAFF"], dept: d.lab.id }),
    pharmacist: await mkStaff({ email: "pharmacy@riverbend.test", name: "Rahul Desai", title: "Pharmacist", roles: ["PHARMACIST"], dept: d.phm.id }),
    cashier: await mkStaff({ email: "cashier@riverbend.test", name: "Priya Nair", title: "Cashier", roles: ["CASHIER"], dept: d.adm.id }),

    // ── AURA / Merugu HMS Demo Accounts ──
    auraSuperAdmin: await mkStaff({ email: "admin.demo@aurahospital.com", name: "Vikramaditya Merugu", title: "Super Admin & Platform Governance", roles: ["SUPER_ADMIN"], dept: d.adm.id, scope: "HOSPITAL" }),
    auraHospitalAdmin: await mkStaff({ email: "hospital.admin@aurahospital.com", name: "Kavita Krishnan", title: "Hospital Network & Tariff Admin", roles: ["ADMIN"], dept: d.adm.id, scope: "HOSPITAL" }),
    auraBranchMgr: await mkStaff({ email: "branch.manager@aurahospital.com", name: "Suresh Menon", title: "Branch Operations Manager", roles: ["BRANCH_MANAGER"], dept: d.adm.id, scope: "HOSPITAL" }),
    auraMedDirector: await mkStaff({ email: "medical.director@aurahospital.com", name: "Dr. Bhaskar", title: "Medical Director — General & Laparoscopic Surgery", roles: ["MEDICAL_DIRECTOR"], dept: d.srg.id, scope: "HOSPITAL", clinician: true }),
    auraDeptHead: await mkStaff({ email: "dept.head@aurahospital.com", name: "Dr. Sanjay", title: "Department Head — Interventional Cardiology", roles: ["DEPT_HEAD"], dept: d.car.id, scope: "DEPARTMENT", clinician: true }),
    auraDoctor: await mkStaff({ email: "doctor.demo@aurahospital.com", name: "Dr. Ananya", title: "Internal Medicine Physician", roles: ["DOCTOR"], dept: d.gm.id, scope: "DEPARTMENT", clinician: true }),
    auraSurgeon: await mkStaff({ email: "surgeon.drsharma@hospital.com", name: "Dr. Alok", title: "Chief Cardio Surgeon", roles: ["SURGEON"], dept: d.car.id, scope: "HOSPITAL", clinician: true }),
    auraAnesthetist: await mkStaff({ email: "anesthesia.drpriya@hospital.com", name: "Dr. Priya", title: "Critical Care & Anesthesia", roles: ["ANESTHETIST"], dept: d.car.id, scope: "HOSPITAL", clinician: true, wards: [wI.id] }),
    auraNurse: await mkStaff({ email: "nurse.demo@aurahospital.com", name: "Nurse Mary", title: "Head Nursing Officer", roles: ["NURSE"], dept: d.nur.id, scope: "HOSPITAL", wards: [wA.id, wB.id, wP.id, wI.id] }),
    auraLab: await mkStaff({ email: "lab.demo@aurahospital.com", name: "Ramesh Kulkarni", title: "Pathology & Laboratory Lead", roles: ["LAB_STAFF"], dept: d.lab.id }),
    auraRadiology: await mkStaff({ email: "radiology.demo@aurahospital.com", name: "Nandini Rao", title: "Radiology & Imaging Technician", roles: ["RADIOLOGY_TECH"], dept: d.rad.id }),
    auraPharmacy: await mkStaff({ email: "pharmacist.demo@aurahospital.com", name: "Deepak Verma", title: "Chief Pharmacist", roles: ["PHARMACIST"], dept: d.phm.id }),
    auraInventory: await mkStaff({ email: "inventory.demo@aurahospital.com", name: "Mahesh Babu", title: "Materials & Inventory Manager", roles: ["INVENTORY_MANAGER"], dept: d.phm.id }),
    auraFinance: await mkStaff({ email: "finance.manager@aurahospital.com", name: "Arvind Subramanian", title: "Finance Manager — GL & P&L", roles: ["FINANCE_MANAGER"], dept: d.adm.id }),
    auraBilling: await mkStaff({ email: "billing.demo@aurahospital.com", name: "Sneha Deshmukh", title: "Billing & Cashier Executive", roles: ["CASHIER"], dept: d.adm.id }),
    auraInvestment: await mkStaff({ email: "investment.demo@aurahospital.com", name: "Rohan Mehta", title: "Treasury & Investment Manager", roles: ["INVESTMENT_MANAGER"], dept: d.adm.id }),
    auraInsurance: await mkStaff({ email: "insurance.demo@aurahospital.com", name: "Divya Iyer", title: "Insurance & PM-JAY Coordinator", roles: ["INSURANCE_COORDINATOR"], dept: d.adm.id }),
    auraReception: await mkStaff({ email: "receptionist.demo@aurahospital.com", name: "Pooja Hegde", title: "Front Desk & ABHA Intake", roles: ["RECEPTIONIST"], dept: d.adm.id }),
    auraHr: await mkStaff({ email: "hr.manager@aurahospital.com", name: "Anjali Kapoor", title: "HR Manager — Roster & Payroll", roles: ["HR_MANAGER"], dept: d.adm.id }),
    auraProcurement: await mkStaff({ email: "procurement.demo@aurahospital.com", name: "Karthik Nair", title: "Procurement & Vendor Officer", roles: ["PROCUREMENT_OFFICER"], dept: d.adm.id }),
  };
  void wP;

  // ── Lab catalog ──
  const lt = async (code: string, name: string, specimen: string, serviceItemId: string, unit?: string, lo?: number, hi?: number, refText?: string) =>
    prisma.labTest.create({ data: { code, name, specimen, serviceItemId, unit: unit ?? null, refLow: lo ?? null, refHigh: hi ?? null, refText: refText ?? null } });
  const t = {
    hb: await lt("CBC", "Complete blood count — haemoglobin", "EDTA blood", s.labCbc.id, "g/dL", 12, 16),
    fbs: await lt("FBS", "Fasting blood glucose", "Fluoride plasma", s.labFbs.id, "mg/dL", 70, 100),
    cre: await lt("CRE", "Serum creatinine", "Serum", s.labCre.id, "mg/dL", 0.6, 1.2),
    tsh: await lt("TSH", "Thyroid stimulating hormone", "Serum", s.labTsh.id, "mIU/L", 0.4, 4.0),
    crp: await lt("CRP", "C-reactive protein", "Serum", s.labCrp.id, "mg/L", 0, 5),
    mal: await lt("MAL", "Malaria antigen (rapid)", "EDTA blood", s.labMal.id, undefined, undefined, undefined, "Negative"),
    chl: await lt("CHL", "Total cholesterol", "Serum", s.labLip.id, "mg/dL", undefined, 200),
    uri: await lt("URI", "Urine routine examination", "Urine", s.labUri.id, undefined, undefined, undefined, "No abnormality"),
  };

  // ── Medicines & stock ──
  const med = async (code: string, name: string, strength: string, form: string, unit: string, price: number, reorder: number, batches: [string, string, number][]) => {
    const m = await prisma.medicine.create({ data: { code, name, strength, form, unit, unitPriceMinor: rupees(price), reorderLevel: reorder } });
    for (const [batchNo, expiry, qty] of batches) {
      const b = await prisma.stockBatch.create({ data: { medicineId: m.id, batchNo, expiryDate: dateOnly(expiry), quantityOnHand: qty } });
      await prisma.stockMovement.create({ data: { batchId: b.id, medicineId: m.id, type: "RECEIPT", quantity: qty, balanceAfter: qty, actorId: st.pharmacist.id, reason: "Opening stock" } });
    }
    return m;
  };
  const nextYear = year + 1;
  const m = {
    pcm: await med("PCM500", "Paracetamol", "500 mg", "Tablet", "tablet", 2, 200, [["PCM-2401", `${nextYear}-03-31`, 900], ["PCM-2312", `${year - 1}-12-31`, 40]]),
    amx: await med("AMX500", "Amoxicillin", "500 mg", "Capsule", "capsule", 8, 100, [["AMX-2405", `${nextYear}-06-30`, 360]]),
    met: await med("MET500", "Metformin", "500 mg", "Tablet", "tablet", 3, 150, [["MET-2402", `${nextYear}-01-31`, 520]]),
    aml: await med("AML5", "Amlodipine", "5 mg", "Tablet", "tablet", 4, 100, [["AML-2403", `${nextYear}-08-31`, 300]]),
    pan: await med("PAN40", "Pantoprazole", "40 mg", "Tablet", "tablet", 6, 100, [["PAN-2404", `${nextYear}-05-31`, 410]]),
    cet: await med("CET10", "Cetirizine", "10 mg", "Tablet", "tablet", 2, 80, [["CET-2406", `${nextYear}-10-31`, 60]]),
    azi: await med("AZI500", "Azithromycin", "500 mg", "Tablet", "tablet", 18, 60, [["AZI-2407", `${nextYear}-04-30`, 90]]),
    ond: await med("OND4", "Ondansetron", "4 mg", "Tablet", "tablet", 5, 50, [["OND-2408", `${nextYear}-07-31`, 140]]),
    cef: await med("CEF1G", "Ceftriaxone", "1 g", "Injection", "vial", 65, 40, [["CEF-2409", `${nextYear}-02-28`, 75]]),
    ns: await med("NS500", "Sodium chloride 0.9%", "500 mL", "Infusion", "bottle", 35, 40, [["NS-2410", `${nextYear}-09-30`, 25]]),
    ibu: await med("IBU400", "Ibuprofen", "400 mg", "Tablet", "tablet", 3, 100, [["IBU-2411", `${nextYear}-11-30`, 260]]),
    ors: await med("ORS", "Oral rehydration salts", "20.5 g", "Sachet", "sachet", 12, 50, [["ORS-2412", `${nextYear}-12-31`, 180]]),
  };

  // ── Patients ──
  type PSpec = [string, string, string, "FEMALE" | "MALE", string];
  const people: PSpec[] = [
    ["Anita", "Sharma", "1984-04-12", "FEMALE", "+91 98450 01001"],
    ["Vikram", "Singh", "1961-09-03", "MALE", "+91 98450 01002"],
    ["Lakshmi", "Narayanan", "1957-01-22", "FEMALE", "+91 98450 01003"],
    ["Rohan", "Kapoor", "1992-07-15", "MALE", "+91 98450 01004"],
    ["Sunita", "Reddy", "1978-11-30", "FEMALE", "+91 98450 01005"],
    ["Arif", "Khan", "1969-05-18", "MALE", "+91 98450 01006"],
    ["Divya", "Menon", "2016-02-09", "FEMALE", "+91 98450 01007"],
    ["Karan", "Malhotra", "1988-08-25", "MALE", "+91 98450 01008"],
    ["Geeta", "Pillai", "1949-12-02", "FEMALE", "+91 98450 01009"],
    ["Manoj", "Joshi", "1975-03-11", "MALE", "+91 98450 01010"],
    ["Farah", "Siddiqui", "1995-10-05", "FEMALE", "+91 98450 01011"],
    ["Pradeep", "Gowda", "1966-06-27", "MALE", "+91 98450 01012"],
    ["Nisha", "Agarwal", "2001-01-19", "FEMALE", "+91 98450 01013"],
    ["Thomas", "George", "1958-04-08", "MALE", "+91 98450 01014"],
    ["Rekha", "Bhat", "1983-09-14", "FEMALE", "+91 98450 01015"],
    ["Aditya", "Chauhan", "2012-12-21", "MALE", "+91 98450 01016"],
    ["Meenakshi", "Sundaram", "1972-07-07", "FEMALE", "+91 98450 01017"],
    ["Imran", "Qureshi", "1980-02-28", "MALE", "+91 98450 01018"],
    ["Pooja", "Saxena", "1990-05-03", "FEMALE", "+91 98450 01019"],
    ["Harish", "Naidu", "1954-10-16", "MALE", "+91 98450 01020"],
    ["Sneha", "Kulkarni", "1998-08-09", "FEMALE", "+91 98450 01021"],
    ["Gopal", "Mishra", "1963-03-23", "MALE", "+91 98450 01022"],
    ["Asha", "Rao", "1986-06-01", "FEMALE", "+91 98450 01023"],
    ["Dev", "Banerjee", "1979-11-12", "MALE", "+91 98450 01024"],
    ["Kavitha", "Murthy", "1968-01-30", "FEMALE", "+91 98450 01025"],
    ["Sameer", "Patil", "2005-09-17", "MALE", "+91 98450 01026"],
    ["Usha", "Krishnan", "1951-05-25", "FEMALE", "+91 98450 01027"],
    ["Nikhil", "Sethi", "1993-12-08", "MALE", "+91 98450 01028"],
    // near-duplicate of Rekha Bhat (same DOB, same last name, different phone) for duplicate review
    ["Rekha", "Bhatt", "1983-09-14", "FEMALE", "+91 98450 01099"],
  ];
  const P: Record<string, Awaited<ReturnType<typeof prisma.patient.create>>> = {};
  for (const [first, last, dob, sex, phone] of people) {
    const key = `${first} ${last}`;
    P[key] = await prisma.patient.create({
      data: {
        mrn: await nextMrn(),
        firstName: first,
        lastName: last,
        dateOfBirth: dateOnly(dob),
        sex,
        phone,
        city: "Demo City",
        addressLine: `${10 + Object.keys(P).length} Sample Street`,
        emergencyContactName: "Family contact",
        emergencyContactPhone: "+91 98450 09000",
        createdById: (await prisma.staffProfile.findUniqueOrThrow({ where: { id: st.reception.id } })).userId,
        createdAt: minutesAgo(60 * 24 * (30 + Object.keys(P).length)),
      },
    });
  }
  await prisma.duplicateFlag.create({
    data: { patientId: P["Rekha Bhatt"].id, candidateId: P["Rekha Bhat"].id, reason: "same date of birth, similar last name" },
  });
  await prisma.allergy.create({ data: { patientId: P["Anita Sharma"].id, substance: "Penicillin", reaction: "Rash", severity: "MODERATE", recordedById: st.mehta.id } });
  await prisma.allergy.create({ data: { patientId: P["Vikram Singh"].id, substance: "Sulfa drugs", reaction: "Hives", severity: "MILD", recordedById: st.mehta.id } });

  // ── Patient portal accounts (dev only) ──
  const linkPatient = async (email: string, key: string) => {
    const userId = await mkUser(email, key, "PATIENT");
    await prisma.patientAccount.create({ data: { patientId: P[key].id, userId } });
  };
  await linkPatient("anita.sharma@patient.test", "Anita Sharma");
  await linkPatient("vikram.singh@patient.test", "Vikram Singh");
  await linkPatient("farah.siddiqui@patient.test", "Farah Siddiqui");

  const auraDemoPatient = await prisma.patient.create({
    data: {
      mrn: await nextMrn(),
      firstName: "Aarav",
      lastName: "Merugu",
      dateOfBirth: dateOnly("1989-07-18"),
      sex: "MALE",
      phone: "+91 98450 02001",
      email: "patient.demo@aurahospital.com",
      city: "Hyderabad",
      addressLine: "42 Jubilee Hills",
      bloodGroup: "B+",
      abhaNumber: "91-4821-7734-1092",
      abhaAddress: "aarav.merugu@abdm",
      emergencyContactName: "Srinivas Merugu",
      emergencyContactPhone: "+91 98450 02002",
      createdById: (await prisma.staffProfile.findUniqueOrThrow({ where: { id: st.auraReception.id } })).userId,
    },
  });
  P["Aarav Merugu"] = auraDemoPatient;
  const auraPatUserId = await mkUser("patient.demo@aurahospital.com", "Aarav Merugu", "PATIENT");
  await prisma.patientAccount.create({ data: { patientId: auraDemoPatient.id, userId: auraPatUserId } });

  const receptionUser = (await prisma.staffProfile.findUniqueOrThrow({ where: { id: st.reception.id } })).userId;
  const cashierUser = (await prisma.staffProfile.findUniqueOrThrow({ where: { id: st.cashier.id } })).userId;

  // helpers
  const consultCharge = async (visit: { id: string; patientId: string }, item: { id: string; name: string; priceMinor: number }, when: Date) =>
    prisma.charge.create({
      data: { patientId: visit.patientId, visitId: visit.id, serviceItemId: item.id, category: "CONSULTATION", description: item.name, quantity: 1, unitPriceMinor: item.priceMinor, amountMinor: item.priceMinor, sourceKey: `CONSULT:${visit.id}`, createdById: receptionUser, createdAt: when, serviceDate: when },
    });
  const qn: Record<string, number> = {};
  const mkVisit = async (o: {
    patient: string;
    dept: { id: string };
    clinician?: { id: string } | null;
    status: "WAITING" | "IN_CONSULTATION" | "COMPLETED";
    arrived: Date;
    reason: string;
    type?: "WALK_IN" | "APPOINTMENT";
    appointmentId?: string;
    priority?: "ROUTINE" | "URGENT" | "EMERGENCY";
    consultItem: { id: string; name: string; priceMinor: number };
  }) => {
    const qd = hospitalDateKey(o.arrived, TZ);
    const k = `${o.dept.id}:${qd}`;
    qn[k] = (qn[k] ?? 0) + 1;
    const v = await prisma.visit.create({
      data: {
        number: await nextVisit(),
        patientId: P[o.patient].id,
        appointmentId: o.appointmentId ?? null,
        type: o.type ?? "WALK_IN",
        departmentId: o.dept.id,
        clinicianId: o.clinician?.id ?? null,
        status: o.status,
        priority: o.priority ?? "ROUTINE",
        reason: o.reason,
        queueDate: dateOnly(qd),
        queueNumber: qn[k],
        arrivedAt: o.arrived,
        startedAt: o.status !== "WAITING" ? new Date(o.arrived.getTime() + 20 * 60_000) : null,
        completedAt: o.status === "COMPLETED" ? new Date(o.arrived.getTime() + 45 * 60_000) : null,
        checkedInById: receptionUser,
      },
    });
    await consultCharge(v, o.consultItem, o.arrived);
    return v;
  };
  const finalNote = async (o: { patient: string; visitId?: string; admissionId?: string; type: "CONSULTATION" | "PROGRESS" | "NURSING" | "DISCHARGE_SUMMARY"; author: { id: string }; when: Date; content: Record<string, string> }) => {
    const n = await prisma.clinicalNote.create({
      data: { patientId: P[o.patient].id, visitId: o.visitId ?? null, admissionId: o.admissionId ?? null, type: o.type, status: "DRAFT", content: o.content, authorId: o.author.id, createdAt: o.when },
    });
    await prisma.clinicalNote.update({ where: { id: n.id }, data: { status: "FINAL", finalizedAt: o.when, currentVersion: 1 } });
    await prisma.clinicalNoteVersion.create({ data: { noteId: n.id, version: 1, kind: "FINALIZED", content: o.content, authorId: o.author.id, createdAt: o.when } });
    return n;
  };
  const labOrder = async (o: {
    patient: string;
    visitId?: string;
    admissionId?: string;
    test: { id: string; serviceItemId: string; unit: string | null; refLow: Prisma.Decimal | null; refHigh: Prisma.Decimal | null; refText: string | null; name: string };
    by: { id: string };
    when: Date;
    status: "ORDERED" | "COLLECTED" | "IN_PROGRESS" | "AWAITING_REVIEW" | "RELEASED";
    value?: string;
    flag?: "NORMAL" | "LOW" | "HIGH" | "CRITICAL" | "ABNORMAL";
    priority?: "ROUTINE" | "URGENT" | "EMERGENCY";
  }) => {
    const svcItem = await prisma.serviceItem.findUniqueOrThrow({ where: { id: o.test.serviceItemId } });
    const step = (n: number) => new Date(o.when.getTime() + n * 20 * 60_000);
    const ord = await prisma.labOrder.create({
      data: {
        number: await nextLab(),
        patientId: P[o.patient].id,
        visitId: o.visitId ?? null,
        admissionId: o.admissionId ?? null,
        testId: o.test.id,
        priority: o.priority ?? "ROUTINE",
        status: o.status,
        orderedById: o.by.id,
        orderedAt: o.when,
        idempotencyKey: randomUUID(),
        collectedAt: o.status !== "ORDERED" ? step(1) : null,
        collectedById: o.status !== "ORDERED" ? st.lab.id : null,
        specimenLabel: o.status !== "ORDERED" ? `SPC-${Math.floor(Math.random() * 90000 + 10000)}` : null,
        startedAt: ["IN_PROGRESS", "AWAITING_REVIEW", "RELEASED"].includes(o.status) ? step(2) : null,
        startedById: ["IN_PROGRESS", "AWAITING_REVIEW", "RELEASED"].includes(o.status) ? st.lab.id : null,
        releasedAt: o.status === "RELEASED" ? step(4) : null,
        releasedById: o.status === "RELEASED" ? st.labLead.id : null,
      },
    });
    if (o.value && (o.status === "AWAITING_REVIEW" || o.status === "RELEASED")) {
      const num = /^-?\d+(\.\d+)?$/.test(o.value) ? Number(o.value) : null;
      await prisma.labResult.create({
        data: {
          orderId: ord.id,
          version: 1,
          value: o.value,
          numericValue: num,
          unit: o.test.unit,
          refRange: o.test.refText ?? `${o.test.refLow ?? ""}–${o.test.refHigh ?? ""}`,
          flag: o.flag ?? "NORMAL",
          enteredById: st.lab.id,
          enteredAt: step(3),
        },
      });
    }
    await prisma.charge.create({
      data: {
        patientId: P[o.patient].id,
        visitId: o.visitId ?? null,
        admissionId: o.admissionId ?? null,
        serviceItemId: svcItem.id,
        category: "LABORATORY",
        description: svcItem.name,
        quantity: 1,
        unitPriceMinor: svcItem.priceMinor,
        amountMinor: svcItem.priceMinor,
        sourceKey: `LAB:${ord.id}`,
        createdById: cashierUser,
        createdAt: o.when,
        serviceDate: o.when,
      },
    });
    return ord;
  };
  const prescription = async (o: { patient: string; visitId?: string; admissionId?: string; by: { id: string }; when: Date; items: [{ id: string }, string, string, number, number, string?][] }) =>
    prisma.prescription.create({
      data: {
        number: await nextRx(),
        patientId: P[o.patient].id,
        visitId: o.visitId ?? null,
        admissionId: o.admissionId ?? null,
        prescriberId: o.by.id,
        createdAt: o.when,
        idempotencyKey: randomUUID(),
        items: {
          create: o.items.map(([medicine, dose, frequency, days, qty, instructions]) => ({
            medicineId: medicine.id,
            dose,
            route: "Oral",
            frequency,
            durationDays: days,
            quantityPrescribed: qty,
            instructions: instructions ?? null,
          })),
        },
      },
      include: { items: { include: { medicine: true } } },
    });
  const dispenseAll = async (rx: Awaited<ReturnType<typeof prescription>>, when: Date, partial = false) => {
    const disp = await prisma.dispense.create({ data: { prescriptionId: rx.id, dispensedById: st.pharmacist.id, idempotencyKey: randomUUID(), createdAt: when } });
    for (const item of rx.items) {
      const qty = partial ? Math.ceil(item.quantityPrescribed / 2) : item.quantityPrescribed;
      const batch = await prisma.stockBatch.findFirstOrThrow({ where: { medicineId: item.medicineId, expiryDate: { gt: new Date() } }, orderBy: { expiryDate: "asc" } });
      const updated = await prisma.stockBatch.update({ where: { id: batch.id }, data: { quantityOnHand: { decrement: qty } } });
      await prisma.prescriptionItem.update({ where: { id: item.id }, data: { quantityDispensed: qty } });
      const line = await prisma.dispenseLine.create({ data: { dispenseId: disp.id, itemId: item.id, batchId: batch.id, quantity: qty } });
      await prisma.stockMovement.create({ data: { batchId: batch.id, medicineId: item.medicineId, type: "DISPENSE", quantity: -qty, balanceAfter: updated.quantityOnHand, dispenseId: disp.id, actorId: st.pharmacist.id, reason: rx.number, createdAt: when } });
      await prisma.charge.create({
        data: {
          patientId: rx.patientId,
          visitId: rx.visitId,
          admissionId: rx.admissionId,
          category: "PHARMACY",
          description: `${item.medicine.name} ${item.medicine.strength} (batch ${batch.batchNo})`,
          quantity: qty,
          unitPriceMinor: item.medicine.unitPriceMinor,
          amountMinor: qty * item.medicine.unitPriceMinor,
          sourceKey: `DISPENSE_LINE:${line.id}`,
          createdById: cashierUser,
          createdAt: when,
          serviceDate: when,
        },
      });
    }
    await prisma.prescription.update({ where: { id: rx.id }, data: { status: partial ? "PARTIALLY_DISPENSED" : "DISPENSED" } });
  };
  const publish = async (o: { patient: string; visitId?: string; admissionId?: string; type: Prisma.PatientDocumentCreateInput["type"]; title: string; sections: [string, string][]; by: { id: string }; when: Date; noteId?: string; labOrderId?: string; status?: "DRAFT" | "PUBLISHED" }) =>
    prisma.patientDocument.create({
      data: {
        patientId: P[o.patient].id,
        visitId: o.visitId ?? null,
        admissionId: o.admissionId ?? null,
        type: o.type,
        title: o.title,
        body: { sections: o.sections.map(([heading, text]) => ({ heading, text })) },
        status: o.status ?? "PUBLISHED",
        authorId: o.by.id,
        createdAt: o.when,
        publishedAt: (o.status ?? "PUBLISHED") === "PUBLISHED" ? o.when : null,
        publishedById: (o.status ?? "PUBLISHED") === "PUBLISHED" ? o.by.id : null,
        sourceNoteId: o.noteId ?? null,
        sourceLabOrderId: o.labOrderId ?? null,
      },
    });
  const invoiceAll = async (o: { visitId?: string; admissionId?: string; when: Date; pay?: { amount: number; method: "CASH" | "CARD" | "UPI"; ref?: string }[] }) => {
    const charges = await prisma.charge.findMany({ where: { status: "PENDING", ...(o.visitId ? { visitId: o.visitId } : { admissionId: o.admissionId }) } });
    if (!charges.length) return null;
    const total = charges.reduce((s, c) => s + c.amountMinor, 0);
    const inv = await prisma.invoice.create({
      data: {
        number: await nextInv(),
        patientId: charges[0].patientId,
        visitId: o.visitId ?? null,
        admissionId: o.admissionId ?? null,
        totalMinor: total,
        issuedAt: o.when,
        issuedById: cashierUser,
        idempotencyKey: randomUUID(),
        lines: { create: charges.map((c) => ({ chargeId: c.id, category: c.category, description: c.description, quantity: c.quantity, unitPriceMinor: c.unitPriceMinor, amountMinor: c.amountMinor, serviceDate: c.serviceDate })) },
      },
    });
    await prisma.charge.updateMany({ where: { id: { in: charges.map((c) => c.id) } }, data: { status: "INVOICED", invoiceId: inv.id } });
    let paid = 0;
    for (const p of o.pay ?? []) {
      const amt = p.amount < 0 ? total : rupees(p.amount);
      paid += amt;
      await prisma.payment.create({
        data: { receiptNumber: await nextRct(), invoiceId: inv.id, patientId: inv.patientId, amountMinor: amt, method: p.method, reference: p.ref ?? null, receivedAt: new Date(o.when.getTime() + 10 * 60_000), receivedById: cashierUser, idempotencyKey: randomUUID() },
      });
    }
    if (paid) await prisma.invoice.update({ where: { id: inv.id }, data: { paidMinor: paid, status: paid >= total ? "PAID" : "PARTIALLY_PAID" } });
    return inv;
  };

  // ════════ History: Anita Sharma (demo patient) — completed OP visit 3 weeks ago ════════
  {
    const when = at(-21, "10:15");
    const appt = await prisma.appointment.create({
      data: { patientId: P["Anita Sharma"].id, departmentId: d.gm.id, clinicianId: st.mehta.id, status: "COMPLETED", source: "PORTAL", reason: "Tiredness and frequent thirst", preferredStart: when, scheduledStart: when, scheduledEnd: new Date(when.getTime() + 15 * 60_000), confirmedAt: at(-23, "12:00"), confirmedById: receptionUser },
    });
    const v = await mkVisit({ patient: "Anita Sharma", dept: d.gm, clinician: st.mehta, status: "COMPLETED", arrived: when, reason: appt.reason, type: "APPOINTMENT", appointmentId: appt.id, consultItem: s.consGM });
    const note = await finalNote({
      patient: "Anita Sharma", visitId: v.id, type: "CONSULTATION", author: st.mehta, when: new Date(when.getTime() + 40 * 60_000),
      content: { complaint: "Fatigue and increased thirst for 6 weeks.", history: "No known diabetes. Mother has type 2 diabetes.", examination: "BMI 27. BP 128/82. No acute distress.", assessment: "Suspected impaired glucose tolerance.", plan: "Fasting glucose; review with result. Lifestyle advice.", patientAdvice: "Reduce sugary drinks, walk 30 minutes daily. We will call you when the blood test is ready." },
    });
    const ord = await labOrder({ patient: "Anita Sharma", visitId: v.id, test: t.fbs, by: st.mehta, when: new Date(when.getTime() + 35 * 60_000), status: "RELEASED", value: "112", flag: "HIGH" });
    await publish({ patient: "Anita Sharma", visitId: v.id, type: "VISIT_SUMMARY", title: "Visit summary", by: st.mehta, when: new Date(when.getTime() + 60 * 60_000), noteId: note.id, sections: [["Assessment / diagnosis", "Suspected impaired glucose tolerance."], ["Plan", "Fasting glucose; review with result. Lifestyle advice."], ["Advice for the patient", "Reduce sugary drinks, walk 30 minutes daily. We will call you when the blood test is ready."]] });
    await publish({ patient: "Anita Sharma", visitId: v.id, type: "LAB_REPORT", title: "Lab report: Fasting blood glucose", by: st.mehta, when: at(-20, "16:00"), labOrderId: ord.id, sections: [["Test", `Fasting blood glucose (${ord.number})`], ["Result", "112 mg/dL"], ["Reference range", "70–100 mg/dL"], ["Interpretation", "Flagged high — your clinician will discuss this with you"]] });
    // an unpublished draft that must stay hidden from the patient
    await publish({ patient: "Anita Sharma", visitId: v.id, type: "FOLLOW_UP_INSTRUCTIONS", title: "Follow-up plan (draft)", by: st.mehta, when: at(-20, "16:30"), status: "DRAFT", sections: [["Follow-up", "Repeat fasting glucose in 3 months."]] });
    await invoiceAll({ visitId: v.id, when: new Date(when.getTime() + 70 * 60_000), pay: [{ amount: -1, method: "UPI", ref: "UPI-DEMO-1001" }] });
    // open request for next week
    await prisma.appointment.create({ data: { patientId: P["Anita Sharma"].id, departmentId: d.gm.id, status: "REQUESTED", source: "PORTAL", reason: "Follow-up on blood sugar result", preferredStart: at(3, "11:00") } });
  }

  // ════════ Vikram Singh (demo patient 2) — active admission, Ward A ════════
  {
    const admittedAt = at(-2, "18:40");
    const adm = await prisma.admission.create({
      data: { number: await nextAdm(), patientId: P["Vikram Singh"].id, source: "EMERGENCY", departmentId: d.gm.id, attendingId: st.mehta.id, reason: "Community-acquired pneumonia", admittedAt, admittedById: receptionUser, careTeam: { create: [{ staffId: st.mehta.id, role: "Attending" }, { staffId: st.iyer.id, role: "Covering physician" }] } },
    });
    const first = await prisma.bedAssignment.create({ data: { admissionId: adm.id, bedId: (await bed("A1-1")).id, startedAt: admittedAt, endedAt: at(-1, "09:30"), assignedById: receptionUser, endedById: receptionUser, reason: "Admission" } });
    void first;
    await prisma.bedAssignment.create({ data: { admissionId: adm.id, bedId: (await bed("A2-2")).id, startedAt: at(-1, "09:30"), assignedById: receptionUser, reason: "Moved nearer nursing station" } });
    await finalNote({ patient: "Vikram Singh", admissionId: adm.id, type: "PROGRESS", author: st.mehta, when: at(-1, "10:00"), content: { subjective: "Breathing easier, cough persists.", objective: "T 37.9°C, SpO₂ 95% on room air.", assessment: "Improving pneumonia.", plan: "Continue IV ceftriaxone. Repeat CRP tomorrow." } });
    await finalNote({ patient: "Vikram Singh", admissionId: adm.id, type: "NURSING", author: st.nurse, when: at(-1, "21:00"), content: { observation: "Settled overnight, slept well.", care: "IV antibiotics given on time. Chest physiotherapy done.", handover: "Encourage oral fluids." } });
    for (const [h, tmp, p, sp] of [[-30, 38.4, 104, 92], [-18, 37.9, 96, 95], [-4, 37.3, 88, 96]] as const) {
      await prisma.vital.create({ data: { patientId: P["Vikram Singh"].id, admissionId: adm.id, recordedAt: minutesAgo(-h * 60), recordedById: st.nurse.id, temperatureC: tmp, pulse: p, respiratoryRate: 20, systolic: 132, diastolic: 84, spo2: sp } });
    }
    await labOrder({ patient: "Vikram Singh", admissionId: adm.id, test: t.crp, by: st.mehta, when: at(-2, "19:30"), status: "RELEASED", value: "48", flag: "HIGH", priority: "URGENT" });
    await labOrder({ patient: "Vikram Singh", admissionId: adm.id, test: t.hb, by: st.mehta, when: at(-2, "19:30"), status: "RELEASED", value: "13.4", flag: "NORMAL" });
    await labOrder({ patient: "Vikram Singh", admissionId: adm.id, test: t.crp, by: st.mehta, when: minutesAgo(90), status: "COLLECTED" });
    const rx = await prescription({ patient: "Vikram Singh", admissionId: adm.id, by: st.mehta, when: at(-2, "19:45"), items: [[m.cef, "1 g", "Once daily (IV)", 5, 5, "Infuse over 30 minutes"], [m.pcm, "500 mg", "Every 6 hours if fever", 5, 20]] });
    await dispenseAll(rx, at(-2, "20:30"), true);
    await publish({ patient: "Vikram Singh", admissionId: adm.id, type: "OTHER", title: "Welcome to General Ward A", by: st.mehta, when: at(-2, "20:00"), sections: [["Your care", "You are being treated for a chest infection with antibiotics through a drip. Nurses will check your temperature and oxygen regularly."], ["Visiting hours", "16:00–19:00. One visitor at a time."]] });
  }

  // ════════ Other active inpatients ════════
  const admit = async (patient: string, bedLabel: string, attending: { id: string }, deptId: string, reason: string, daysAgo: number, extra?: (admId: string) => Promise<void>) => {
    const admittedAt = at(-daysAgo, "11:20");
    const a = await prisma.admission.create({ data: { number: await nextAdm(), patientId: P[patient].id, source: "DIRECT", departmentId: deptId, attendingId: attending.id, reason, admittedAt, admittedById: receptionUser, careTeam: { create: { staffId: attending.id, role: "Attending" } } } });
    await prisma.bedAssignment.create({ data: { admissionId: a.id, bedId: (await bed(bedLabel)).id, startedAt: admittedAt, assignedById: receptionUser, reason: "Admission" } });
    if (extra) await extra(a.id);
    return a;
  };
  await admit("Lakshmi Narayanan", "B1-1", st.mehta, d.gm.id, "Uncontrolled diabetes with dehydration", 3, async (id) => {
    await finalNote({ patient: "Lakshmi Narayanan", admissionId: id, type: "PROGRESS", author: st.mehta, when: at(-1, "11:00"), content: { subjective: "Feels better, eating well.", objective: "Glucose 180s.", assessment: "Improving glycaemic control.", plan: "Plan discharge tomorrow if stable." } });
    await labOrder({ patient: "Lakshmi Narayanan", admissionId: id, test: t.cre, by: st.mehta, when: minutesAgo(200), status: "AWAITING_REVIEW", value: "1.4", flag: "HIGH" });
    await prescription({ patient: "Lakshmi Narayanan", admissionId: id, by: st.mehta, when: minutesAgo(45), items: [[m.met, "500 mg", "Twice daily after meals", 14, 28], [m.pan, "40 mg", "Once daily before breakfast", 14, 14]] });
  });
  await admit("Thomas George", "ICU-1", st.bose, d.car.id, "Chest pain — rule out acute coronary syndrome", 1, async (id) => {
    await labOrder({ patient: "Thomas George", admissionId: id, test: t.chl, by: st.bose, when: minutesAgo(300), status: "IN_PROGRESS", priority: "URGENT" });
  });
  await admit("Geeta Pillai", "P101", st.iyer, d.gm.id, "Fall at home, observation", 4);
  await admit("Harish Naidu", "A1-3", st.fernandes, d.ort.id, "Fractured left neck of femur", 2, async (id) => {
    await prescription({ patient: "Harish Naidu", admissionId: id, by: st.fernandes, when: minutesAgo(120), items: [[m.ibu, "400 mg", "Three times daily after food", 5, 15], [m.pan, "40 mg", "Once daily", 5, 5]] });
  });
  await admit("Usha Krishnan", "B1-3", st.iyer, d.gm.id, "Urinary tract infection", 1, async (id) => {
    await labOrder({ patient: "Usha Krishnan", admissionId: id, test: t.uri, by: st.iyer, when: minutesAgo(80), status: "ORDERED" });
  });

  // ════════ Past discharged stay (Farah) ════════
  {
    const admittedAt = at(-40, "09:00");
    const dischargedAt = at(-37, "12:00");
    const a = await prisma.admission.create({ data: { number: await nextAdm(), patientId: P["Farah Siddiqui"].id, status: "DISCHARGED", source: "DIRECT", departmentId: d.gm.id, attendingId: st.iyer.id, reason: "Dengue fever — monitoring", admittedAt, admittedById: receptionUser, dischargedAt, dischargedById: receptionUser, dischargeDisposition: "HOME", careTeam: { create: { staffId: st.iyer.id, role: "Attending" } } } });
    await prisma.bedAssignment.create({ data: { admissionId: a.id, bedId: (await bed("B2-1")).id, startedAt: admittedAt, endedAt: dischargedAt, assignedById: receptionUser, endedById: receptionUser, reason: "Admission" } });
    const ds = await finalNote({ patient: "Farah Siddiqui", admissionId: a.id, type: "DISCHARGE_SUMMARY", author: st.iyer, when: at(-37, "10:30"), content: { diagnosis: "Dengue fever without warning signs.", course: "Managed with oral and IV fluids; platelets recovered to 1.4 lakh.", medications: "Paracetamol 500 mg if fever, maximum 4 tablets a day.", instructions: "Drink plenty of fluids. Avoid ibuprofen and aspirin. Return if bleeding, severe abdominal pain or vomiting.", followUp: "General Medicine clinic in 1 week with a blood count." } });
    await publish({ patient: "Farah Siddiqui", admissionId: a.id, type: "DISCHARGE_SUMMARY", title: "Discharge summary and instructions", by: st.iyer, when: at(-37, "11:00"), noteId: ds.id, sections: [["Final diagnosis", "Dengue fever without warning signs."], ["Discharge medications", "Paracetamol 500 mg if fever, maximum 4 tablets a day."], ["Instructions for the patient", "Drink plenty of fluids. Avoid ibuprofen and aspirin. Return if bleeding, severe abdominal pain or vomiting."], ["Follow-up", "General Medicine clinic in 1 week with a blood count."]] });
    for (let i = 0; i < 4; i++) {
      const day = hospitalDateKey(new Date(admittedAt.getTime() + i * 86400_000), TZ);
      await prisma.charge.create({ data: { patientId: a.patientId, admissionId: a.id, serviceItemId: s.roomGen.id, category: "ROOM", description: `${s.roomGen.name} — ${day}`, quantity: 1, unitPriceMinor: s.roomGen.priceMinor, amountMinor: s.roomGen.priceMinor, sourceKey: `ROOM:${a.id}:${day}`, serviceDate: zonedLocalToUtc(`${day}T00:00`, TZ)!, createdById: cashierUser } });
    }
    await invoiceAll({ admissionId: a.id, when: at(-37, "11:30"), pay: [{ amount: 3000, method: "CARD", ref: "CARD-DEMO-7781" }, { amount: 3000, method: "CASH" }] });
  }

  // ════════ Today's outpatient shift ════════
  // confirmed appointments today (some already checked in)
  const todaysAppts: [string, { id: string }, { id: string }, string, string, boolean][] = [
    ["Rohan Kapoor", d.gm, st.mehta, "09:30", "Recurring headaches", true],
    ["Sunita Reddy", d.gm, st.mehta, "10:00", "Blood pressure review", true],
    ["Manoj Joshi", d.gm, st.mehta, "11:30", "Annual health check", false],
    ["Divya Menon", d.ped, st.rao, "10:15", "Fever and cough for 3 days", true],
    ["Karan Malhotra", d.ort, st.fernandes, "10:45", "Knee pain after running", true],
    ["Pooja Saxena", d.car, st.bose, "12:00", "Palpitations", false],
    ["Nikhil Sethi", d.gm, st.iyer, "12:30", "Skin rash", false],
  ];
  for (const [patient, dep, clin, hhmm, reason, checkedIn] of todaysAppts) {
    const start = at(0, hhmm);
    const appt = await prisma.appointment.create({ data: { patientId: P[patient].id, departmentId: dep.id, clinicianId: clin.id, status: checkedIn ? "CHECKED_IN" : "CONFIRMED", source: "RECEPTION", reason, preferredStart: start, scheduledStart: start, scheduledEnd: new Date(start.getTime() + 15 * 60_000), confirmedAt: at(-2, "15:00"), confirmedById: receptionUser } });
    if (checkedIn) {
      const consult = dep.id === d.gm.id ? s.consGM : dep.id === d.ped.id ? s.consPed : dep.id === d.ort.id ? s.consOrt : s.consCar;
      await mkVisit({ patient, dept: dep, clinician: clin, status: patient === "Rohan Kapoor" ? "IN_CONSULTATION" : "WAITING", arrived: minutesAgo(patient === "Rohan Kapoor" ? 55 : 25 + Math.floor(Math.random() * 20)), reason, type: "APPOINTMENT", appointmentId: appt.id, consultItem: consult });
    }
  }
  // walk-ins waiting
  await mkVisit({ patient: "Arif Khan", dept: d.gm, clinician: null, status: "WAITING", arrived: minutesAgo(18), reason: "Fever since yesterday", consultItem: s.consGM });
  await mkVisit({ patient: "Aditya Chauhan", dept: d.ped, clinician: st.rao, status: "WAITING", arrived: minutesAgo(12), reason: "Vomiting and loose stools", priority: "URGENT", consultItem: s.consPed });
  await mkVisit({ patient: "Gopal Mishra", dept: d.gm, clinician: st.iyer, status: "WAITING", arrived: minutesAgo(8), reason: "Cough and breathlessness", consultItem: s.consGM });
  // a visit completed earlier today with pending charges for the cashier
  {
    const v = await mkVisit({ patient: "Sneha Kulkarni", dept: d.gm, clinician: st.mehta, status: "COMPLETED", arrived: minutesAgo(180), reason: "Sore throat", consultItem: s.consGM });
    await finalNote({ patient: "Sneha Kulkarni", visitId: v.id, type: "CONSULTATION", author: st.mehta, when: minutesAgo(140), content: { complaint: "Sore throat 4 days.", examination: "Inflamed tonsils, no exudate.", assessment: "Viral pharyngitis.", plan: "Symptomatic care.", patientAdvice: "Warm saline gargles, paracetamol if needed, return if not better in 5 days." } });
    const rx = await prescription({ patient: "Sneha Kulkarni", visitId: v.id, by: st.mehta, when: minutesAgo(140), items: [[m.pcm, "500 mg", "Every 6 hours if needed", 3, 10], [m.cet, "10 mg", "Once at night", 5, 5]] });
    await dispenseAll(rx, minutesAgo(110));
  }
  // older completed visit with an outstanding partially paid invoice
  {
    const v = await mkVisit({ patient: "Imran Qureshi", dept: d.car, clinician: st.bose, status: "COMPLETED", arrived: at(-6, "11:00"), reason: "Hypertension follow-up", consultItem: s.consCar });
    await finalNote({ patient: "Imran Qureshi", visitId: v.id, type: "CONSULTATION", author: st.bose, when: at(-6, "11:40"), content: { complaint: "Routine review.", assessment: "Hypertension, controlled.", plan: "Continue amlodipine." } });
    await labOrder({ patient: "Imran Qureshi", visitId: v.id, test: t.chl, by: st.bose, when: at(-6, "11:35"), status: "RELEASED", value: "232", flag: "HIGH" });
    const rx = await prescription({ patient: "Imran Qureshi", visitId: v.id, by: st.bose, when: at(-6, "11:40"), items: [[m.aml, "5 mg", "Once daily", 30, 30]] });
    await dispenseAll(rx, at(-6, "12:10"));
    await invoiceAll({ visitId: v.id, when: at(-6, "12:20"), pay: [{ amount: 500, method: "CASH" }] });
  }
  // lab queue items from today's clinic
  const rohanVisit = await prisma.visit.findFirstOrThrow({ where: { patientId: P["Rohan Kapoor"].id } });
  await labOrder({ patient: "Rohan Kapoor", visitId: rohanVisit.id, test: t.hb, by: st.mehta, when: minutesAgo(30), status: "ORDERED" });
  const divyaVisit = await prisma.visit.findFirstOrThrow({ where: { patientId: P["Divya Menon"].id } });
  await labOrder({ patient: "Divya Menon", visitId: divyaVisit.id, test: t.mal, by: st.rao, when: minutesAgo(15), status: "ORDERED", priority: "URGENT" });

  // more open appointment requests / proposals
  await prisma.appointment.create({ data: { patientId: P["Kavitha Murthy"].id, departmentId: d.car.id, status: "REQUESTED", source: "PORTAL", reason: "Chest discomfort on climbing stairs", preferredStart: at(1, "10:00") } });
  await prisma.appointment.create({ data: { patientId: P["Sameer Patil"].id, departmentId: d.ort.id, status: "REQUESTED", source: "PORTAL", reason: "Wrist sprain from football", preferredStart: at(1, "16:00") } });
  await prisma.appointment.create({ data: { patientId: P["Farah Siddiqui"].id, departmentId: d.gm.id, status: "PROPOSED", source: "PORTAL", reason: "Post-discharge review", preferredStart: at(2, "09:00"), proposedStart: at(2, "09:45"), proposedEnd: at(2, "10:00"), proposedClinicianId: st.iyer.id, patientMessage: "Dr. Iyer can see you at 09:45 instead of 09:00." } });
  await prisma.appointment.create({ data: { patientId: P["Asha Rao"].id, departmentId: d.gm.id, status: "DECLINED", source: "PORTAL", reason: "Prescription refill", preferredStart: at(-1, "08:00"), patientMessage: "Refills are handled at the pharmacy counter — no appointment needed." } });

  // ════════ AURA Extended Modules Seed Data ════════

  // 1. Platform Governance & ABDM
  await prisma.abdmConfig.create({
    data: {
      id: 1,
      hfrId: "IN3610000894",
      hipId: "AURA-HMS-HIP-01",
      hiuId: "AURA-HMS-HIU-01",
      hprEnabled: true,
      abhaVerificationEnabled: true,
      sandboxMode: true,
      consentExpiryHours: 24,
      updatedById: st.auraSuperAdmin.userId,
    },
  });
  await prisma.demoRequest.createMany({
    data: [
      {
        hospitalName: "Sahyadri Multispeciality Hospital",
        contactName: "Dr. Vivek Kulkarni",
        email: "vivek@sahyadrihealth.example",
        phone: "+91 98220 11223",
        city: "Pune",
        bedCount: 250,
        modulesInterest: "OT & Anesthesia, Radiology, PM-JAY Claims, Finance GL",
        status: "NEW",
      },
      {
        hospitalName: "Deccan Heart Institute",
        contactName: "Meenakshi Reddy",
        email: "ops@deccanheart.example",
        phone: "+91 98480 44556",
        city: "Hyderabad",
        bedCount: 140,
        modulesInterest: "Cardiology, Cath Lab, ICU, TPA Cashless",
        status: "APPROVED",
        notes: "Approved for sandbox provisioning.",
        reviewedById: st.auraSuperAdmin.userId,
        reviewedAt: minutesAgo(360),
      },
    ],
  });

  // 2. Hospital Branches & Tariff Plans
  await prisma.hospitalBranch.createMany({
    data: [
      { code: "AURA-HYD", name: "AURA Flagship — Jubilee Hills", city: "Hyderabad", state: "Telangana", phone: "+91 40 2355 1000", hfrId: "IN3610000894", bedCapacity: 250, isPrimary: true },
      { code: "AURA-BLR", name: "AURA Specialty — Indiranagar", city: "Bengaluru", state: "Karnataka", phone: "+91 80 4112 2000", hfrId: "IN2910000511", bedCapacity: 150, isPrimary: false },
      { code: "AURA-VIZ", name: "AURA Coastal Care", city: "Visakhapatnam", state: "Andhra Pradesh", phone: "+91 891 255 3000", hfrId: "IN2810000302", bedCapacity: 100, isPrimary: false },
    ],
  });
  const planCash = await prisma.tariffPlan.create({ data: { code: "STD-CASH", name: "Standard Cash Tariff", payerType: "CASH", discountPercent: 0, markupPercent: 0, notes: "Default walk-in & self-pay schedule" } });
  const planPmjay = await prisma.tariffPlan.create({ data: { code: "PMJAY-5L", name: "Ayushman Bharat PM-JAY Package", payerType: "PMJAY", discountPercent: 25, markupPercent: 0, notes: "Government PM-JAY ₹5L cap rates" } });
  const planStar = await prisma.tariffPlan.create({ data: { code: "TPA-STAR", name: "Star Health Cashless TPA", payerType: "TPA", discountPercent: 10, markupPercent: 0 } });
  await prisma.tariffRate.createMany({
    data: [
      { planId: planPmjay.id, serviceItemId: s.surgCabg.id, rateMinor: rupees(125000) },
      { planId: planPmjay.id, serviceItemId: s.surgLap.id, rateMinor: rupees(32000) },
      { planId: planStar.id, serviceItemId: s.consCar.id, rateMinor: rupees(700) },
      { planId: planCash.id, serviceItemId: s.consGM.id, rateMinor: rupees(500) },
    ],
  });

  // 3. Clinical Governance Reviews
  await prisma.clinicalReview.createMany({
    data: [
      {
        title: "Monthly Cardiology & OT Turnaround Review",
        category: "M_AND_M",
        departmentId: d.car.id,
        leadStaffId: st.auraDeptHead.id,
        status: "IN_REVIEW",
        summary: "Reviewed 18 interventional cardiology and CABG cases; zero surgical site infections.",
        actionPlan: "Standardize pre-op antibiotic prophylaxis timing 45 minutes prior to incision.",
        createdById: st.auraMedDirector.userId,
      },
      {
        title: "Annual Laparoscopic & Critical Care Credentialing",
        category: "CREDENTIALING",
        departmentId: d.srg.id,
        leadStaffId: st.auraMedDirector.id,
        status: "OPEN",
        summary: "Verify ACLS/ATLS renewals and endoscopic privileges for Q4.",
        createdById: st.auraMedDirector.userId,
      },
    ],
  });

  // 4. Operating Theatres & Surgical Cases
  const ot1 = await prisma.operatingTheatre.create({ data: { code: "OT-1", name: "Cardiac & Thoracic OT 1", specialty: "Cardiothoracic Surgery", status: "AVAILABLE" } });
  const ot2 = await prisma.operatingTheatre.create({ data: { code: "OT-2", name: "Laparoscopic & General OT 2", specialty: "General & Laparoscopic Surgery", status: "AVAILABLE" } });
  const ot3 = await prisma.operatingTheatre.create({ data: { code: "OT-3", name: "Ortho & Trauma OT 3", specialty: "Orthopaedics", status: "AVAILABLE" } });

  await prisma.surgicalCase.create({
    data: {
      number: await nextSurg(),
      patientId: P["Thomas George"].id,
      theatreId: ot1.id,
      procedureName: "Coronary Artery Bypass Graft (CABG)",
      specialty: "Cardiothoracic Surgery",
      priority: "URGENT",
      status: "PRE_OP",
      leadSurgeonId: st.auraSurgeon.id,
      anesthetistId: st.auraAnesthetist.id,
      scheduledStart: at(0, "14:00"),
      scheduledEnd: at(0, "18:00"),
      whoChecklistDone: true,
      asaGrade: "ASA III",
      anesthesiaType: "General Anesthesia",
      preOpNotes: "Cross-match 4 units PRBC; ICU bed ICU-1 reserved post-op.",
      anesthesiaNotes: "Mallampati II, NPO > 8h, invasive arterial line & central venous access planned.",
      serviceItemId: s.surgCabg.id,
      createdById: st.auraSurgeon.userId,
    },
  });
  await prisma.surgicalCase.create({
    data: {
      number: await nextSurg(),
      patientId: P["Harish Naidu"].id,
      theatreId: ot3.id,
      procedureName: "Left Hip Hemiarthroplasty",
      specialty: "Orthopaedics",
      priority: "ROUTINE",
      status: "SCHEDULED",
      leadSurgeonId: st.fernandes.id,
      anesthetistId: st.auraAnesthetist.id,
      scheduledStart: at(1, "09:30"),
      scheduledEnd: at(1, "11:30"),
      preOpNotes: "Pre-anesthesia clearance pending.",
      createdById: st.auraMedDirector.userId,
    },
  });
  void ot2;

  // 5. Radiology Modalities & Orders
  const modCxr = await prisma.radiologyModality.create({ data: { code: "CXR-PA", name: "Chest X-Ray (PA View)", modalityType: "XRAY", bodyPart: "Chest", serviceItemId: s.radXray.id } });
  const modCtb = await prisma.radiologyModality.create({ data: { code: "CT-BRAIN", name: "CT Brain (Plain)", modalityType: "CT", bodyPart: "Head / Brain", serviceItemId: s.radCt.id } });
  const modMri = await prisma.radiologyModality.create({ data: { code: "MRI-CARD", name: "MRI Cardiac / Spine", modalityType: "MRI", bodyPart: "Thorax / Spine", serviceItemId: s.radMri.id } });
  const modUsg = await prisma.radiologyModality.create({ data: { code: "USG-ABD", name: "Ultrasound Abdomen & Pelvis", modalityType: "ULTRASOUND", bodyPart: "Abdomen", serviceItemId: s.radUsg.id } });
  const modEcho = await prisma.radiologyModality.create({ data: { code: "ECHO-2D", name: "2D Echocardiography", modalityType: "ECHO", bodyPart: "Heart", serviceItemId: s.radEcho.id } });

  const aaravVisit = await mkVisit({
    patient: "Aarav Merugu",
    dept: d.gm,
    clinician: st.auraDoctor,
    status: "COMPLETED",
    arrived: at(-2, "10:00"),
    reason: "Annual executive health & chest evaluation",
    consultItem: s.consGM,
  });
  await finalNote({
    patient: "Aarav Merugu",
    visitId: aaravVisit.id,
    type: "CONSULTATION",
    author: st.auraDoctor,
    when: at(-2, "10:30"),
    content: { complaint: "Mild exertional fatigue.", assessment: "Stable; routine cardiac & chest workup.", plan: "Chest X-ray, Echo, lipid check.", patientAdvice: "Maintain regular hydration and brisk walking." },
  });
  const radAarav = await prisma.radiologyOrder.create({
    data: {
      number: await nextRad(),
      patientId: auraDemoPatient.id,
      visitId: aaravVisit.id,
      modalityId: modCxr.id,
      priority: "ROUTINE",
      clinicalInfo: "Baseline chest screening",
      status: "VERIFIED",
      orderedById: st.auraDoctor.id,
      orderedAt: at(-2, "10:35"),
      performedById: st.auraRadiology.id,
      performedAt: at(-2, "11:00"),
      findings: "Lung fields are clear bilaterally. Cardiothoracic ratio is normal. Costophrenic angles are sharp.",
      impression: "Normal chest radiograph.",
      reportedById: st.auraRadiology.id,
      reportedAt: at(-2, "11:25"),
      verifiedById: st.auraRadiology.id,
      verifiedAt: at(-2, "11:30"),
      idempotencyKey: `SEED-RAD-${auraDemoPatient.id}`,
    },
  });
  await prisma.charge.create({
    data: { patientId: auraDemoPatient.id, visitId: aaravVisit.id, serviceItemId: s.radXray.id, category: "RADIOLOGY", description: s.radXray.name, quantity: 1, unitPriceMinor: s.radXray.priceMinor, amountMinor: s.radXray.priceMinor, sourceKey: `RAD:${radAarav.id}`, createdById: st.auraDoctor.userId, createdAt: at(-2, "10:35"), serviceDate: at(-2, "10:35") },
  });
  await prisma.patientDocument.create({
    data: {
      patientId: auraDemoPatient.id,
      visitId: aaravVisit.id,
      type: "RADIOLOGY_REPORT",
      title: `Chest X-Ray (PA View) (${radAarav.number})`,
      body: { sections: [{ heading: "Findings", text: radAarav.findings ?? "" }, { heading: "Impression", text: radAarav.impression ?? "" }] },
      status: "PUBLISHED",
      authorId: st.auraRadiology.id,
      publishedAt: at(-2, "11:30"),
      publishedById: st.auraRadiology.id,
      sourceRadiologyOrderId: radAarav.id,
    },
  });
  await prisma.appointment.create({
    data: {
      patientId: auraDemoPatient.id,
      departmentId: d.gm.id,
      clinicianId: st.auraDoctor.id,
      status: "CONFIRMED",
      source: "PORTAL",
      reason: "Follow-up review of radiology & wellness check",
      preferredStart: at(2, "11:00"),
      scheduledStart: at(2, "11:00"),
      scheduledEnd: at(2, "11:15"),
      confirmedAt: at(-1, "14:00"),
      confirmedById: st.auraReception.userId,
    },
  });
  const aaravInv = await invoiceAll({ visitId: aaravVisit.id, when: at(-2, "12:00") });

  await prisma.radiologyOrder.create({
    data: {
      number: await nextRad(),
      patientId: P["Thomas George"].id,
      modalityId: modEcho.id,
      priority: "URGENT",
      clinicalInfo: "Pre-op LV ejection fraction assessment",
      status: "ORDERED",
      orderedById: st.auraDeptHead.id,
      idempotencyKey: "SEED-RAD-THOMAS-ECHO",
    },
  });
  await prisma.radiologyOrder.create({
    data: {
      number: await nextRad(),
      patientId: P["Rohan Kapoor"].id,
      visitId: rohanVisit.id,
      modalityId: modCtb.id,
      priority: "ROUTINE",
      clinicalInfo: "Persistent frontal headaches",
      status: "IMAGING_DONE",
      orderedById: st.mehta.id,
      performedById: st.auraRadiology.id,
      performedAt: minutesAgo(20),
      idempotencyKey: "SEED-RAD-ROHAN-CT",
    },
  });
  void modMri;
  void modUsg;

  // 6. Materials & General Inventory
  const invGloves = await prisma.inventoryItem.create({ data: { sku: "PPE-GLV-NIT", name: "Nitrile Examination Gloves (Box of 100)", category: "PPE", unit: "box", unitCostMinor: rupees(320), quantityOnHand: 140, reorderLevel: 40, location: "Rack A-1" } });
  const invSuture = await prisma.inventoryItem.create({ data: { sku: "SRG-SUT-VIC", name: "Vicryl 2-0 Absorbable Sutures (Pack of 12)", category: "SURGICAL_CONSUMABLE", unit: "pack", unitCostMinor: rupees(2400), quantityOnHand: 18, reorderLevel: 25, location: "OT Store B-2" } });
  const invReagent = await prisma.inventoryItem.create({ data: { sku: "LAB-RGT-CBC", name: "Hematology Analyzer Diluent (20L)", category: "LAB_REAGENT", unit: "can", unitCostMinor: rupees(4800), quantityOnHand: 12, reorderLevel: 5, location: "Cold Room C-1" } });
  await prisma.inventoryMovement.createMany({
    data: [
      { itemId: invGloves.id, type: "RECEIPT", quantity: 140, balanceAfter: 140, reason: "Opening store balance", actorId: st.auraInventory.id },
      { itemId: invSuture.id, type: "RECEIPT", quantity: 18, balanceAfter: 18, reason: "Opening store balance", actorId: st.auraInventory.id },
      { itemId: invReagent.id, type: "RECEIPT", quantity: 12, balanceAfter: 12, reason: "Opening store balance", actorId: st.auraInventory.id },
    ],
  });

  // 7. Vendors & Purchase Orders
  const vMed = await prisma.vendor.create({ data: { code: "VND-SURG", name: "Medline Surgical Supplies Pvt Ltd", gstin: "36AABCM1234F1Z5", contactName: "Rajesh Sharma", phone: "+91 98490 55110", email: "orders@medlinesurg.example", category: "Surgical & PPE", paymentTerms: "Net 30", rating: 5 } });
  const vDiag = await prisma.vendor.create({ data: { code: "VND-DIAG", name: "BioRad Diagnostics India", gstin: "29AAACB9876K1Z2", contactName: "Nisha Verma", phone: "+91 98450 66220", category: "Lab Reagents & Kits", paymentTerms: "Net 45", rating: 4 } });
  await prisma.purchaseOrder.create({
    data: {
      number: await nextPo(),
      vendorId: vMed.id,
      departmentId: d.srg.id,
      status: "ORDERED",
      totalMinor: rupees(72000),
      notes: "Urgent replenishment for OT-2",
      createdById: st.auraProcurement.userId,
      approvedById: st.auraFinance.userId,
      approvedAt: minutesAgo(1200),
      items: {
        create: {
          description: "Vicryl 2-0 Absorbable Sutures (Pack of 12)",
          inventoryItemId: invSuture.id,
          quantity: 30,
          unitCostMinor: rupees(2400),
          totalMinor: rupees(72000),
        },
      },
    },
  });
  void vDiag;

  // 8. Insurance Payers, TPAs & PM-JAY ₹5L Claims
  const payPmjay = await prisma.insurancePayer.create({ data: { code: "PMJAY", name: "Ayushman Bharat PM-JAY (₹5L Scheme)", kind: "GOVERNMENT_PMJAY", annualCapMinor: rupees(500000), contactPhone: "14555" } });
  const payStar = await prisma.insurancePayer.create({ data: { code: "STAR-TPA", name: "Star Health & Allied Insurance", kind: "PRIVATE_TPA", annualCapMinor: rupees(1000000), contactPhone: "1800-425-2255" } });
  await prisma.insurancePayer.create({ data: { code: "CGHS", name: "Central Govt Health Scheme (CGHS)", kind: "CGHS_ECHS", contactPhone: "1800-11-4455" } });

  await prisma.insuranceClaim.create({
    data: {
      number: await nextClaim(),
      patientId: auraDemoPatient.id,
      payerId: payStar.id,
      invoiceId: aaravInv?.id ?? null,
      visitId: aaravVisit.id,
      policyNumber: "STAR-HYD-992104",
      abhaOrFamilyId: auraDemoPatient.abhaNumber,
      claimType: "CASHLESS",
      status: "PRE_AUTH_APPROVED",
      claimedMinor: aaravInv?.totalMinor ?? rupees(1150),
      approvedMinor: aaravInv?.totalMinor ?? rupees(1150),
      tpaReference: "TPA-AUTH-7821",
      coordinatorId: st.auraInsurance.id,
      submittedAt: at(-2, "12:15"),
    },
  });
  await prisma.insuranceClaim.create({
    data: {
      number: await nextClaim(),
      patientId: P["Thomas George"].id,
      payerId: payPmjay.id,
      policyNumber: "PMJAY-TS-44109822",
      claimType: "PMJAY",
      status: "PRE_AUTH_REQUESTED",
      claimedMinor: rupees(185000),
      tpaReference: "TMS-PMJAY-9042",
      coordinatorId: st.auraInsurance.id,
      submittedAt: minutesAgo(90),
    },
  });

  // 9. Finance Chart of Accounts & Journal Entries
  const accCash = await prisma.ledgerAccount.create({ data: { code: "1010", name: "Hospital Operating Bank Account", type: "ASSET" } });
  const accAr = await prisma.ledgerAccount.create({ data: { code: "1200", name: "Patient & TPA Receivables", type: "ASSET" } });
  const accAp = await prisma.ledgerAccount.create({ data: { code: "2010", name: "Vendor Payables", type: "LIABILITY" } });
  const accCap = await prisma.ledgerAccount.create({ data: { code: "3000", name: "Hospital Capital Reserve", type: "EQUITY" } });
  const accRev = await prisma.ledgerAccount.create({ data: { code: "4000", name: "Clinical & Diagnostic Revenue", type: "REVENUE" } });
  const accExpMed = await prisma.ledgerAccount.create({ data: { code: "5010", name: "Medical Consumables & Pharmacy COGS", type: "EXPENSE" } });
  const accExpSal = await prisma.ledgerAccount.create({ data: { code: "5020", name: "Staff Salaries & Payroll", type: "EXPENSE" } });

  await prisma.journalEntry.create({
    data: {
      number: await nextJournal(),
      entryDate: dateOnly(todayKey),
      description: "Opening working capital & treasury allocation",
      reference: "OPEN-2026",
      sourceModule: "FINANCE",
      postedById: st.auraFinance.userId,
      lines: {
        create: [
          { accountId: accCash.id, debitMinor: rupees(2500000), creditMinor: 0, memo: "Operating reserve" },
          { accountId: accCap.id, debitMinor: 0, creditMinor: rupees(2500000), memo: "Capital equity" },
        ],
      },
    },
  });
  await prisma.journalEntry.create({
    data: {
      number: await nextJournal(),
      entryDate: dateOnly(todayKey),
      description: "Monthly surgical consumables & diagnostic reagent expense",
      reference: "EXP-MED-12",
      sourceModule: "PROCUREMENT",
      postedById: st.auraFinance.userId,
      lines: {
        create: [
          { accountId: accExpMed.id, debitMinor: rupees(145000), creditMinor: 0 },
          { accountId: accAp.id, debitMinor: 0, creditMinor: rupees(145000) },
        ],
      },
    },
  });
  void accAr;
  void accRev;
  void accExpSal;

  // 10. Treasury & Investments
  const trFd = await prisma.treasuryInstrument.create({
    data: {
      code: await nextTreasury(),
      name: "HDFC Institutional Fixed Deposit",
      instrumentType: "FIXED_DEPOSIT",
      institution: "HDFC Bank",
      principalMinor: rupees(5000000),
      annualYieldBps: 725,
      startDate: dateOnly(`${year}-01-15`),
      maturityDate: dateOnly(`${nextYear}-01-15`),
      accruedYieldMinor: rupees(302000),
      managedById: st.auraInvestment.id,
    },
  });
  const trTb = await prisma.treasuryInstrument.create({
    data: {
      code: await nextTreasury(),
      name: "91-Day Sovereign Treasury Bill",
      instrumentType: "TREASURY_BILL",
      institution: "RBI Retail Direct",
      principalMinor: rupees(2500000),
      annualYieldBps: 665,
      startDate: dateOnly(`${year}-10-01`),
      maturityDate: dateOnly(`${nextYear}-01-01`),
      accruedYieldMinor: rupees(38000),
      managedById: st.auraInvestment.id,
    },
  });
  await prisma.treasuryTransaction.createMany({
    data: [
      { instrumentId: trFd.id, type: "DEPOSIT", amountMinor: rupees(5000000), notes: "Initial FD placement", actorId: st.auraInvestment.id },
      { instrumentId: trFd.id, type: "YIELD_CREDIT", amountMinor: rupees(302000), notes: "YTD accrued interest", actorId: st.auraInvestment.id },
      { instrumentId: trTb.id, type: "DEPOSIT", amountMinor: rupees(2500000), notes: "T-Bill auction allotment", actorId: st.auraInvestment.id },
    ],
  });

  // 11. HR Employee Records, Roster, Attendance & Payroll
  const hrSeedList: [string, string, string, "FULL_TIME" | "CONSULTANT", number, number, number][] = [
    [st.auraMedDirector.id, "EMP-001", "Medical Director", "FULL_TIME", 280000, 40000, 32000],
    [st.auraSurgeon.id, "EMP-002", "Chief Cardio Surgeon", "CONSULTANT", 320000, 50000, 38000],
    [st.auraAnesthetist.id, "EMP-003", "Senior Anesthetist", "FULL_TIME", 210000, 30000, 24000],
    [st.auraDoctor.id, "EMP-004", "Consultant Physician", "FULL_TIME", 175000, 25000, 20000],
    [st.auraNurse.id, "EMP-005", "Head Nursing Officer", "FULL_TIME", 78000, 12000, 6500],
    [st.auraRadiology.id, "EMP-006", "Radiology Technologist", "FULL_TIME", 52000, 8000, 4200],
  ];
  for (const [staffId, employeeCode, designation, employmentType, base, allow, ded] of hrSeedList) {
    await prisma.employeeRecord.create({
      data: {
        staffId,
        employeeCode,
        designation,
        employmentType,
        joiningDate: dateOnly(`${year - 1}-04-01`),
        baseSalaryMinor: rupees(base),
        allowancesMinor: rupees(allow),
        deductionsMinor: rupees(ded),
      },
    });
  }
  await prisma.shiftRoster.createMany({
    data: [
      { staffId: st.auraNurse.id, departmentId: d.nur.id, shiftDate: dateOnly(todayKey), shiftType: "MORNING", notes: "Ward round supervision", createdById: st.auraHr.userId },
      { staffId: st.auraAnesthetist.id, departmentId: d.car.id, shiftDate: dateOnly(todayKey), shiftType: "ON_CALL", notes: "Cardiac OT-1 & ICU cover", createdById: st.auraHr.userId },
      { staffId: st.auraRadiology.id, departmentId: d.rad.id, shiftDate: dateOnly(todayKey), shiftType: "MORNING", createdById: st.auraHr.userId },
    ],
  });
  await prisma.attendanceLog.createMany({
    data: [
      { staffId: st.auraDoctor.id, date: dateOnly(todayKey), status: "PRESENT", checkInNote: "08:55", recordedById: st.auraHr.userId },
      { staffId: st.auraNurse.id, date: dateOnly(todayKey), status: "PRESENT", checkInNote: "07:50", recordedById: st.auraHr.userId },
      { staffId: st.auraRadiology.id, date: dateOnly(todayKey), status: "PRESENT", checkInNote: "08:45", recordedById: st.auraHr.userId },
    ],
  });

  console.log("Seed complete.");
  console.log(`Demo password for every account: ${DEMO_PASSWORD}`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
