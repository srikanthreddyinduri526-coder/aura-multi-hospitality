# Running the Tessera demo on your own computer

These steps set up the hospital system on one Windows computer for a demonstration. Everything stays on that computer, and all patients and staff are made-up demo data.

Allow about 20 minutes the first time.

## 1. Install two programs

1. **Node.js 24 LTS** from https://nodejs.org. Accept the defaults.
2. **PostgreSQL 18** from https://www.postgresql.org/download/windows/. Accept the defaults.
   - When the installer asks for a password for the `postgres` user, choose one and **write it down**. You need it in step 3.
   - You can skip Stack Builder at the end.

## 2. Unzip the project

1. Unzip `tessera-his-demo.zip` into a short path, for example `C:\tessera`.
2. Open that folder in File Explorer.
3. Click the address bar, type `powershell` and press Enter. A PowerShell window opens in the folder. Run every command below in that window.

## 3. Create the database

```powershell
& "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres hims_dev
```

Enter the `postgres` password from step 1 when asked.

## 4. Create the settings file

```powershell
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
notepad .env
```

The `node -e` line prints a long random value. In Notepad, change these two lines, then save and close:

| Line | Change it to |
|---|---|
| `DATABASE_URL=` | `"postgresql://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/hims_dev"` |
| `BETTER_AUTH_SECRET=` | the random value printed above, inside the quotes |

Leave everything else as it is.

If your PostgreSQL password contains `@`, `:`, `/` or `#`, replace each one in the URL: `@` → `%40`, `:` → `%3A`, `/` → `%2F`, `#` → `%23`.

## 5. Install, prepare and fill the database

```powershell
npm install
npm run db:migrate
npm run db:seed
```

- `npm install` downloads the libraries. It takes a few minutes.
- At the end, `db:seed` prints **"Demo password for every account: …"**. Write that password down: every demo account uses it.

## 6. Start the system

For the demonstration, build once and then start (pages load faster this way):

```powershell
npm run build
npm start
```

Open **http://localhost:3000** in a browser. Keep the PowerShell window open while you use the system. Press `Ctrl+C` in it to stop.

Next time, just open PowerShell in the folder and run `npm start`.

## 7. Demo accounts

Every account uses the demo password that `db:seed` printed.

| Portal | Role | E-mail |
|---|---|---|
| Staff (`/staff`) | Administrator | `admin@riverbend.test` |
| | Receptionist | `reception@riverbend.test` |
| | Doctor | `dr.mehta@riverbend.test` |
| | Ward nurse | `nurse@riverbend.test` |
| | ICU nurse | `nurse.icu@riverbend.test` |
| | Laboratory | `lab@riverbend.test`, `lab.lead@riverbend.test` |
| | Pharmacist | `pharmacy@riverbend.test` |
| | Cashier | `cashier@riverbend.test` |
| Patient (`/patient`) | Patients | `anita.sharma@patient.test`, `vikram.singh@patient.test`, `farah.siddiqui@patient.test`, `patient.demo@aurahospital.com` |

### AURA / Merugu HMS Demo Accounts (`/staff/login` & `/patient/login`)

Common demo password for all accounts: `HospitalDemo@123`

| Role | E-mail | Primary Modules |
|---|---|---|
| Super Admin | `admin.demo@aurahospital.com` | ABDM / HFR / HPR, Demo Requests, Governance, Security |
| Hospital Admin | `hospital.admin@aurahospital.com` | Hospital Network, Branches, Pricing & Tariffs, Setup |
| Branch Manager | `branch.manager@aurahospital.com` | Read-Only Branch Operations Supervision, Beds, Billing |
| Medical Director | `medical.director@aurahospital.com` | Clinical Governance, M&M Reviews, OT & Clinical Charts |
| Department Head | `dept.head@aurahospital.com` | Department Oversight, Roster, Clinical Charts |
| Doctor (Physician) | `doctor.demo@aurahospital.com` | Worklist, Patient Chart, Lab/Radiology Orders, Rx |
| Lead Surgeon | `surgeon.drsharma@hospital.com` | Surgery & Operating Theatre, Operative Notes, Charts |
| Anesthetist | `anesthesia.drpriya@hospital.com` | Pre-Anesthesia ASA Evaluation, OT & Critical Care |
| Nurse | `nurse.demo@aurahospital.com` | Ward Care, Vitals, Nursing Notes, Bed Board |
| Lab Technician | `lab.demo@aurahospital.com` | Pathology & Laboratory Worklist |
| Radiology Technician | `radiology.demo@aurahospital.com` | Radiology & Imaging Worklist, Scan Reports |
| Pharmacist | `pharmacist.demo@aurahospital.com` | Formulary, Prescriptions & Pharmacy Stock |
| Inventory Manager | `inventory.demo@aurahospital.com` | Materials, Consumables & Stock Ledger |
| Finance Manager | `finance.manager@aurahospital.com` | General Ledger, Chart of Accounts & P&L |
| Billing & Cashier Executive | `billing.demo@aurahospital.com` | Pending Charges, Invoices, Cash Desk & Receipts |
| Investment Manager | `investment.demo@aurahospital.com` | Treasury Instruments & Investment Yields |
| Insurance Coordinator | `insurance.demo@aurahospital.com` | TPA, Cashless & PM-JAY ₹5L Claims |
| Receptionist | `receptionist.demo@aurahospital.com` | Front Desk, Appointments & ABHA Intake |
| HR Manager | `hr.manager@aurahospital.com` | Staff Directory, Shift Roster, Attendance & Payroll |
| Procurement Officer | `procurement.demo@aurahospital.com` | Vendors, Purchase Orders & Goods Receipt |
| Patient Portal | `patient.demo@aurahospital.com` | Self-Service Portal (`/patient/login`) |

Two-step verification is switched off for staff in this demo setup, so no authenticator app is needed.

### A suggested demo route

1. **Reception:** register a patient, then book an appointment or register a walk-in.
2. **Doctor:** open the patient from the queue, write and finalise a consultation note, then order a lab test and a prescription.
3. **Laboratory:** collect the sample and enter the result (`lab@`), then release it (`lab.lead@`; the person who entered a result cannot release it).
4. **Pharmacist:** dispense the prescription.
5. **Cashier:** issue the invoice and record a payment, then print the receipt.
6. **Patient portal:** sign in as `anita.sharma@patient.test` to see appointments, published documents and bills.
7. **Administrator:** the staff list, the audit log and the security pages.

Invitation and password-reset e-mails are not really sent in the demo. They appear at **http://localhost:3000/dev/outbox**.

## Starting the demo data again

```powershell
npm run db:reset
```

This wipes the demo database and fills it again with fresh demo data.

## If something goes wrong

| Problem | What to do |
|---|---|
| `createdb` is not recognised | Check that the path in step 3 matches your PostgreSQL version folder, for example `...\PostgreSQL\17\bin`. |
| `password authentication failed` | The password in `DATABASE_URL` in `.env` does not match the one chosen when installing PostgreSQL. |
| `Refusing to start: invalid configuration` | Read the line that follows. Usually `.env` is missing or a value has a typo. `APP_ENV` must stay `"development"`. |
| `Port 3000 is already in use` | Close the other program using it, or run `npm start -- -p 3001` and open http://localhost:3001. |
| `npm run build` is very slow | Normal on some locked-down Windows computers (it falls back to a slower compiler). Use `npm run dev` instead; it starts faster. |

This setup is for demonstrations only. Do not enter real patient information.
