# Hospital policy decisions

The decisions below are for the hospital to make: clinical governance, finance and information security. The software does not settle them. For each one this document records:
- how Tessera HIS behaves **today**;
- the alternatives;
- what has to be confirmed.

The current behaviour is a working default, not a recommendation that has been approved.

Record each decision in the table at the end. Changing a default is usually a configuration change or a small code change; the effort is noted for each item.

---

## 1. Patient multi-factor authentication

**Current behaviour**
- Patients sign in to the portal with e-mail and password only.
- The portal does not offer MFA enrolment. Staff MFA (TOTP authenticator app plus backup codes) is mandatory and cannot be waived in production.
- Patient accounts are created only from a single-use invitation, which also asks for the patient's date of birth.
- Patient passwords are 10–128 characters. Repeated failed sign-ins are rate-limited per IP address and per account.
- A patient session lasts 12 hours. There is no idle lock for patients; the staff idle lock (§4) applies only to staff.
- A patient can see:
  - their own published documents (lab reports, discharge instructions, uploaded letters);
  - their stays and visits, with bed history and care team;
  - their invoices and receipts.

**Options**

| Option | Effect | Effort |
|---|---|---|
| A. Keep password-only (current) | Simplest for patients. One stolen password exposes that patient's published records. | None |
| B. Optional TOTP for patients | Patients who want it can enrol. The same mechanism as staff is reused. | Small: add the enrolment page to the portal |
| C. Mandatory second factor | Strongest. Needs a factor patients can use: TOTP, e-mail one-time code, or SMS (an SMS provider is needed). Also needs a support process for lost devices. | Medium |
| D. Shorter patient session or patient idle lock | Limits exposure on shared or family devices | Small: configuration |

**To confirm**
- Which option applies.
- Whether a lost-device recovery process exists, and who runs it: help desk or medical records.
- The patient session length.

---

## 2. Laboratory billing timing

**Current behaviour**
- A charge is created **when the test is ordered**, with status *pending*, at the test's price from the service catalogue.
- If the order is cancelled before the sample is collected (status *Ordered*), the pending charge is voided automatically and the void is audited.
- After sample collection the order can no longer be cancelled, so the charge stands whether or not a result is ever released.
- If the pending charge was already included on an invoice before the order was cancelled, the charge is **not** voided automatically. A cashier must void that invoice, which returns its charges to pending, and re-issue it.
- Manual voids by a cashier need a reason and are audited.

**Options**

| Option | Effect |
|---|---|
| A. Charge at order (current) | Simple, and nothing is missed. Patients may be billed for samples that were rejected or never processed. |
| B. Charge at sample collection | Bills only tests actually started. Orders cancelled before collection never create a charge. |
| C. Charge at result release | Bills only completed tests. Interim invoices during a stay may lack tests still in progress. |
| D. Rejected samples | Under any option, decide whether a rejected or re-collected sample is billed once, twice or not at all |

Changing to B or C is a small code change in the lab workflow; the charge is created at a different step.

**To confirm**
- The billing trigger: A, B or C.
- How rejected samples are treated.
- Whether cancelling an already-invoiced test should create a credit note, instead of voiding and re-issuing the invoice.

---

## 3. Room-charge calculation

**Current behaviour** (`postRoomCharges` in `src/server/services/inpatient.ts`)
- One room charge per **calendar day** in the hospital's time zone, for every day the patient occupied a bed. **Both the admission day and the discharge day are charged.**
- The price is the daily rate of the **ward the patient was in at 00:00** that day. On the admission day it is the first ward of the stay. A transfer during the day takes effect from the next day's charge.
- Charges are posted when:
  - the cashier presses "Post room charges to date" on the billing account, for example before an interim invoice;
  - the patient is discharged.

  They are not posted automatically each night. Posting twice never duplicates a day.

**Example from the verification run (synthetic data)**
- A patient was admitted 05 Dec 18:40 to a General ward bed and transferred to a Private room at 02:05 on 08 Dec. Room charges were posted and an interim invoice was issued on 08 Dec.
- They were charged **4 days at the General ward rate (₹1,500)**: 05, 06, 07 and 08 Dec.
  - 05 Dec was charged as a full day although the patient arrived at 18:40.
  - 08 Dec was charged at the General rate although the patient spent most of that day in a Private room.
- The Private rate applies from 09 Dec.

**Options**

| Question | Alternatives |
|---|---|
| Counting days | Calendar days, including the admission day and the discharge day (current) · midnight census, which charges each night the patient is in a bed at 00:00 and does not charge the discharge day · 24-hour blocks from the admission time |
| Same-day admission and discharge | One day (current) · a day-care rate |
| Transfer day | Ward at start of day (current) · ward at the census hour · the higher of the wards used that day · split by hours |
| Late discharge | Is a discharge after a cut-off time (for example 12:00) charged as a full day? Currently every discharge day is charged. |
| Leave of absence | Not modelled; a bed held during leave is charged |

**To confirm**
- The day-count rule.
- The transfer-day rule.
- The discharge-day rule, with any cut-off time.
- Any day-care rate.

Each rule is a contained change to one function, which has tests.

---

## 4. Staff idle-session lock (default chosen: 15 minutes)

**Current behaviour**
- After `STAFF_IDLE_TIMEOUT_MINUTES` (default **15**, allowed 2–120) without keyboard or pointer activity, the staff session is locked **on the server**.
- Every page and every action is refused until the user re-enters their password, and file downloads return 401.
- The lock page shows only the signed-in name. After unlocking, the user returns to the page they were on.
- A "Still there?" warning with a countdown appears 2 minutes before the lock.
- What keeps a session alive: only real keyboard or pointer input, checked at most once a minute. Page loads, status polls and background requests do **not**, so an unattended screen always locks.
- Five wrong unlock passwords within 15 minutes end the session completely.
- The 12-hour maximum session length still applies.

**Why 15 minutes:** it is a common default for clinical workstations in shared areas. It balances exposure at an unattended terminal against interrupting clinicians during longer tasks.

**To confirm**
- The timeout value, which can differ per site but not yet per ward or role.
- Whether unlocking should also ask for the MFA code; it currently asks for the password only.
- That **unsaved form input is lost** when the screen locks; staff guidance should say so.
- Whether badge-tap or fast user switching is wanted on shared ward terminals (needs extra hardware or integration).

---

## Decision record

| # | Decision | Chosen option | Approved by | Date |
|---|---|---|---|---|
| 1 | Patient MFA and session length | | | |
| 2 | Laboratory billing trigger; rejected samples; credit notes | | | |
| 3 | Room-day counting, transfer and discharge rules | | | |
| 4 | Staff idle timeout and unlock factor | 15 min, password (default) | | |
