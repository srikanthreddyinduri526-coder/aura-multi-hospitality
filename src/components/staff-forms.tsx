"use client";

import { useId, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import {
  ActionForm,
  CheckboxField,
  FieldError,
  SelectField,
  SubmitButton,
  TextAreaField,
  TextField,
  type ActionResult,
} from "./forms";
import { buttonClass, inputClass, selectClass } from "./ui";

type Act = (fd: FormData) => Promise<ActionResult>;
type Opt = { value: string; label: string; disabled?: boolean };

export function ReasonForm({
  action,
  label = "Reason",
  submit,
  variant = "danger",
  placeholder,
  confirmMessage,
  extra,
}: {
  action: Act;
  label?: string;
  submit: string;
  variant?: "primary" | "secondary" | "danger";
  placeholder?: string;
  confirmMessage?: string;
  extra?: React.ReactNode;
}) {
  return (
    <ActionForm action={action} className="space-y-2" confirmMessage={confirmMessage}>
      {extra}
      <TextAreaField name="reason" label={label} rows={2} placeholder={placeholder} required />
      <SubmitButton variant={variant} size="sm">{submit}</SubmitButton>
    </ActionForm>
  );
}

export type PatientDefaults = Partial<Record<
  "firstName" | "lastName" | "dateOfBirth" | "sex" | "phone" | "email" | "addressLine" | "city" | "emergencyContactName" | "emergencyContactPhone" | "bloodGroup" | "abhaNumber" | "abhaAddress",
  string
>>;

type DuplicateMatch = { id: string; mrn: string; name: string; dateOfBirth: string; reason: string };

export function PatientForm({ action, defaults = {}, submit }: { action: Act; defaults?: PatientDefaults; submit: string }) {
  const [matches, setMatches] = useState<DuplicateMatch[]>([]);
  const checked = async (fd: FormData) => {
    const res = await action(fd);
    const found = !res.ok ? (res.data as { duplicates?: DuplicateMatch[] } | undefined)?.duplicates : undefined;
    setMatches(found ?? []);
    return res;
  };
  return (
    <ActionForm action={checked} className="space-y-5" aria-label="Patient details">
      <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="mb-2 text-sm font-semibold">Identity</legend>
        <TextField name="firstName" label="First name" defaultValue={defaults.firstName} required autoComplete="off" />
        <TextField name="lastName" label="Last name" defaultValue={defaults.lastName} required autoComplete="off" />
        <TextField name="dateOfBirth" type="date" label="Date of birth" defaultValue={defaults.dateOfBirth} required />
        <SelectField
          name="sex"
          label="Sex"
          defaultValue={defaults.sex ?? ""}
          required
          placeholder="Select…"
          options={[
            { value: "FEMALE", label: "Female" },
            { value: "MALE", label: "Male" },
            { value: "OTHER", label: "Other" },
            { value: "UNKNOWN", label: "Unknown" },
          ]}
        />
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <legend className="mb-2 text-sm font-semibold">Contact</legend>
        <TextField name="phone" type="tel" label="Phone" defaultValue={defaults.phone} required />
        <TextField name="email" type="email" label="E-mail" defaultValue={defaults.email} />
        <TextField name="addressLine" label="Address" defaultValue={defaults.addressLine} wrapperClassName="lg:col-span-2" />
        <TextField name="city" label="City" defaultValue={defaults.city} />
        <TextField name="emergencyContactName" label="Emergency contact" defaultValue={defaults.emergencyContactName} />
        <TextField name="emergencyContactPhone" type="tel" label="Emergency phone" defaultValue={defaults.emergencyContactPhone} />
        <TextField name="bloodGroup" label="Blood group" defaultValue={defaults.bloodGroup} placeholder="e.g. O+" />
        <TextField name="abhaNumber" label="ABHA number (14-digit)" defaultValue={defaults.abhaNumber} placeholder="XX-XXXX-XXXX-XXXX" />
        <TextField name="abhaAddress" label="ABHA address" defaultValue={defaults.abhaAddress} placeholder="name@abdm" />
      </fieldset>
      {matches.length > 0 && (
        <section aria-labelledby="dup-heading" className="rounded-md border border-saffron-200 bg-saffron-50 p-3 text-sm">
          <h2 id="dup-heading" className="font-semibold text-saffron-800">Possible existing records</h2>
          <ul className="mt-2 space-y-1">
            {matches.map((m) => (
              <li key={m.id}>
                <a href={`/staff/patients/${m.id}`} target="_blank" rel="noopener" className="font-medium text-spruce-700 underline">
                  {m.name}
                </a>{" "}
                <span className="text-ink-soft">
                  {m.mrn} · DOB {m.dateOfBirth} · {m.reason}
                </span>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <CheckboxField name="notDuplicate" label="I have checked these records and this is a different person" />
          </div>
        </section>
      )}
      <SubmitButton>{submit}</SubmitButton>
    </ActionForm>
  );
}

export function EmailInviteForm({ action, defaultEmail }: { action: Act; defaultEmail?: string }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-2">
      <TextField name="email" type="email" label="Patient e-mail" defaultValue={defaultEmail} required wrapperClassName="min-w-60 flex-1" />
      <SubmitButton variant="secondary">Create invitation</SubmitButton>
    </ActionForm>
  );
}

export function ScheduleForm({
  action,
  clinicians,
  defaultStart,
  submit,
  message,
  variant = "primary",
}: {
  action: Act;
  clinicians: Opt[];
  defaultStart?: string;
  submit: string;
  message?: boolean;
  variant?: "primary" | "secondary";
}) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-3">
      <SelectField name="clinicianId" label="Clinician" options={clinicians} placeholder="Choose…" required />
      <TextField name="start" type="datetime-local" label="Date & time" defaultValue={defaultStart} required />
      <SelectField
        name="durationMinutes"
        label="Length"
        defaultValue="15"
        options={["10", "15", "20", "30", "45", "60"].map((m) => ({ value: m, label: `${m} min` }))}
      />
      {message && <TextAreaField name="message" label="Message to patient (optional)" rows={2} wrapperClassName="sm:col-span-3" />}
      <div className="sm:col-span-3">
        <SubmitButton variant={variant}>{submit}</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function BookAppointmentForm({
  action,
  patientId,
  departments,
  clinicians,
  defaultStart,
}: {
  action: Act;
  patientId: string;
  departments: Opt[];
  clinicians: (Opt & { departmentId: string | null })[];
  defaultStart: string;
}) {
  const [dept, setDept] = useState("");
  const filtered = useMemo(() => clinicians.filter((c) => !dept || c.departmentId === dept), [clinicians, dept]);
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="patientId" value={patientId} />
      <SelectField name="departmentId" label="Department" options={departments} placeholder="Choose…" required onChange={(e) => setDept(e.target.value)} />
      <SelectField name="clinicianId" label="Clinician" options={filtered} placeholder="Choose…" required />
      <TextField name="start" type="datetime-local" label="Date & time" defaultValue={defaultStart} required />
      <SelectField name="durationMinutes" label="Length" defaultValue="15" options={["10", "15", "20", "30"].map((m) => ({ value: m, label: `${m} min` }))} />
      <TextAreaField name="reason" label="Reason for visit" rows={2} required wrapperClassName="sm:col-span-2" />
      <div className="sm:col-span-2">
        <SubmitButton>Book appointment</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function WalkInForm({
  action,
  patientId,
  departments,
  clinicians,
}: {
  action: Act;
  patientId: string;
  departments: Opt[];
  clinicians: (Opt & { departmentId: string | null })[];
}) {
  const [dept, setDept] = useState("");
  const filtered = useMemo(() => clinicians.filter((c) => c.departmentId === dept), [clinicians, dept]);
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="patientId" value={patientId} />
      <SelectField name="departmentId" label="Department" options={departments} placeholder="Choose…" required onChange={(e) => setDept(e.target.value)} />
      <SelectField name="clinicianId" label="Clinician (optional)" options={filtered} placeholder={dept ? "Next available" : "Choose a department first"} />
      <SelectField
        name="priority"
        label="Priority"
        defaultValue="ROUTINE"
        options={[
          { value: "ROUTINE", label: "Routine" },
          { value: "URGENT", label: "Urgent" },
          { value: "EMERGENCY", label: "Emergency" },
        ]}
      />
      <TextField name="reason" label="Reason for visit" required />
      <div className="sm:col-span-2">
        <SubmitButton>Add to queue</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function AssignClinicianForm({ action, clinicians, current }: { action: Act; clinicians: Opt[]; current?: string | null }) {
  const id = useId();
  return (
    <ActionForm action={action} className="flex items-end gap-1.5" showSuccess={false}>
      <label className="sr-only" htmlFor={id}>Assign clinician</label>
      <select id={id} name="clinicianId" defaultValue={current ?? ""} className={selectClass + " h-8 w-40 text-xs"}>
        <option value="">Unassigned</option>
        {clinicians.map((c) => (
          <option key={c.value} value={c.value}>{c.label}</option>
        ))}
      </select>
      <SubmitButton variant="secondary" size="sm" pendingLabel="…">Assign</SubmitButton>
    </ActionForm>
  );
}

export function AdmitForm({
  action,
  patientId,
  departments,
  clinicians,
  beds,
  visitId,
  defaultBed,
}: {
  action: Act;
  patientId: string;
  departments: Opt[];
  clinicians: (Opt & { departmentId: string | null })[];
  beds: Opt[];
  visitId?: string;
  defaultBed?: string;
}) {
  const [dept, setDept] = useState("");
  const filtered = useMemo(() => clinicians.filter((c) => !dept || c.departmentId === dept), [clinicians, dept]);
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2">
      <input type="hidden" name="patientId" value={patientId} />
      {visitId && <input type="hidden" name="visitId" value={visitId} />}
      <SelectField
        name="source"
        label="Admission type"
        defaultValue={visitId ? "FROM_VISIT" : "DIRECT"}
        options={[
          { value: "DIRECT", label: "Direct admission (no appointment)" },
          { value: "EMERGENCY", label: "Emergency" },
          { value: "FROM_VISIT", label: "From outpatient visit" },
        ]}
      />
      <SelectField name="departmentId" label="Admitting department" options={departments} placeholder="Choose…" required onChange={(e) => setDept(e.target.value)} />
      <SelectField name="attendingId" label="Attending clinician" options={filtered} placeholder="Choose…" required />
      <SelectField name="bedId" label="Bed" options={beds} placeholder={beds.length ? "Choose an available bed…" : "No beds available"} defaultValue={defaultBed} required />
      <TextAreaField name="reason" label="Reason for admission" rows={2} required wrapperClassName="sm:col-span-2" />
      <div className="sm:col-span-2">
        <SubmitButton>Admit patient</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function TransferForm({ action, beds }: { action: Act; beds: Opt[] }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2">
      <SelectField name="bedId" label="New bed" options={beds} placeholder={beds.length ? "Choose…" : "No beds available"} required />
      <TextField name="reason" label="Reason" required />
      <div className="sm:col-span-2">
        <SubmitButton variant="secondary">Transfer</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function DischargeForm({ action, defaultAt }: { action: Act; defaultAt: string }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2" confirmMessage="Complete the discharge? The bed will be released.">
      <SelectField
        name="disposition"
        label="Disposition"
        placeholder="Choose…"
        required
        options={[
          { value: "HOME", label: "Discharged home" },
          { value: "TRANSFERRED_OUT", label: "Transferred to another facility" },
          { value: "AGAINST_ADVICE", label: "Left against medical advice" },
          { value: "DECEASED", label: "Deceased" },
        ]}
      />
      <TextField name="dischargedAt" type="datetime-local" label="Discharge date & time" defaultValue={defaultAt} required />
      <div className="sm:col-span-2">
        <SubmitButton>Complete discharge</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function CareTeamForm({ action, staff }: { action: Act; staff: Opt[] }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-2" resetOnSuccess>
      <SelectField name="staffId" label="Clinician" options={staff} placeholder="Choose…" required wrapperClassName="min-w-48" />
      <TextField name="role" label="Role" placeholder="e.g. Covering physician" wrapperClassName="min-w-48" />
      <SubmitButton variant="secondary" size="sm">Add</SubmitButton>
    </ActionForm>
  );
}

// ── Clinical ──

export type Section = { key: string; label: string; rows?: number };

export function NoteForm({
  action,
  sections,
  hidden,
  defaults = {},
  amend,
}: {
  action: Act;
  sections: Section[];
  hidden: Record<string, string>;
  defaults?: Record<string, string>;
  amend?: boolean;
}) {
  return (
    <ActionForm action={action} className="space-y-3">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      {sections.map((s) => (
        <TextAreaField key={s.key} name={s.key} label={s.label} rows={s.rows ?? 3} defaultValue={defaults[s.key] ?? ""} />
      ))}
      {amend ? (
        <>
          <TextField name="reason" label="Reason for amendment" required />
          <SubmitButton>Save amendment</SubmitButton>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <SubmitButton variant="secondary" name="intent" value="draft">Save draft</SubmitButton>
          <SubmitButton name="intent" value="finalize">Save &amp; finalize</SubmitButton>
        </div>
      )}
    </ActionForm>
  );
}

export function VitalsForm({ action, hidden }: { action: Act; hidden: Record<string, string> }) {
  return (
    <ActionForm action={action} className="grid grid-cols-2 gap-3 sm:grid-cols-4" resetOnSuccess>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <TextField name="temperatureC" label="Temp (°C)" inputMode="decimal" />
      <TextField name="pulse" label="Pulse (/min)" inputMode="numeric" />
      <TextField name="respiratoryRate" label="Resp. rate (/min)" inputMode="numeric" />
      <TextField name="spo2" label="SpO₂ (%)" inputMode="numeric" />
      <TextField name="systolic" label="BP systolic" inputMode="numeric" />
      <TextField name="diastolic" label="BP diastolic" inputMode="numeric" />
      <TextField name="weightKg" label="Weight (kg)" inputMode="decimal" />
      <TextField name="painScore" label="Pain (0–10)" inputMode="numeric" />
      <div className="col-span-2 sm:col-span-4">
        <SubmitButton size="sm">Record vitals</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function AllergyForm({ action, patientId }: { action: Act; patientId: string }) {
  return (
    <ActionForm action={action} className="grid gap-2 sm:grid-cols-4" resetOnSuccess>
      <input type="hidden" name="patientId" value={patientId} />
      <TextField name="substance" label="Substance" required />
      <TextField name="reaction" label="Reaction" />
      <SelectField
        name="severity"
        label="Severity"
        defaultValue="UNKNOWN"
        options={["MILD", "MODERATE", "SEVERE", "UNKNOWN"].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }))}
      />
      <div className="flex items-end">
        <SubmitButton variant="secondary" size="sm">Add allergy</SubmitButton>
      </div>
    </ActionForm>
  );
}

export function LabOrderForm({ action, hidden, tests }: { action: Act; hidden: Record<string, string>; tests: { id: string; label: string }[] }) {
  return (
    <ActionForm action={action} className="space-y-3" resetOnSuccess>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <fieldset>
        <legend className="mb-1 text-[0.8rem] font-medium text-ink-soft">Tests</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {tests.map((t) => (
            <CheckboxField key={t.id} name="testIds[]" value={t.id} label={t.label} />
          ))}
        </div>
        <FieldError name="testIds" />
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          name="priority"
          label="Priority"
          defaultValue="ROUTINE"
          options={[
            { value: "ROUTINE", label: "Routine" },
            { value: "URGENT", label: "Urgent" },
            { value: "EMERGENCY", label: "Emergency" },
          ]}
        />
        <TextField name="clinicalInfo" label="Clinical information for the lab" wrapperClassName="sm:col-span-2" />
      </div>
      <SubmitButton>Send to laboratory</SubmitButton>
    </ActionForm>
  );
}

export function RadiologyOrderForm({
  action,
  hidden,
  modalities,
}: {
  action: Act;
  hidden: Record<string, string>;
  modalities: { id: string; label: string }[];
}) {
  return (
    <ActionForm action={action} className="space-y-3" resetOnSuccess>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <fieldset>
        <legend className="mb-1 text-[0.8rem] font-medium text-ink-soft">Imaging scans</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {modalities.map((m) => (
            <CheckboxField key={m.id} name="modalityIds[]" value={m.id} label={m.label} />
          ))}
        </div>
        <FieldError name="modalityIds" />
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-3">
        <SelectField
          name="priority"
          label="Priority"
          defaultValue="ROUTINE"
          options={[
            { value: "ROUTINE", label: "Routine" },
            { value: "URGENT", label: "Urgent" },
            { value: "EMERGENCY", label: "Emergency" },
          ]}
        />
        <TextField name="clinicalInfo" label="Clinical indication for radiology" wrapperClassName="sm:col-span-2" />
      </div>
      <CheckboxField name="contrastRequired" label="Contrast study required" />
      <SubmitButton>Send to radiology</SubmitButton>
    </ActionForm>
  );
}

export function PrescriptionForm({
  action,
  hidden,
  medicines,
}: {
  action: Act;
  hidden: Record<string, string>;
  medicines: { id: string; label: string }[];
}) {
  const [rows, setRows] = useState([0]);
  const [next, setNext] = useState(1);
  return (
    <ActionForm action={action} className="space-y-3" resetOnSuccess>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="pb-1 pr-2 font-medium">Medicine</th>
              <th className="pb-1 pr-2 font-medium">Dose</th>
              <th className="pb-1 pr-2 font-medium">Route</th>
              <th className="pb-1 pr-2 font-medium">Frequency</th>
              <th className="pb-1 pr-2 font-medium">Days</th>
              <th className="pb-1 pr-2 font-medium">Qty</th>
              <th className="pb-1 pr-2 font-medium">Instructions</th>
              <th className="pb-1" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r}>
                <td className="py-1 pr-2">
                  <select name="medicineId[]" aria-label={`Medicine ${i + 1}`} className={selectClass} required defaultValue="">
                    <option value="">Choose…</option>
                    {medicines.map((m) => (
                      <option key={m.id} value={m.id}>{m.label}</option>
                    ))}
                  </select>
                </td>
                <td className="py-1 pr-2"><input name="dose[]" aria-label={`Dose ${i + 1}`} className={inputClass} placeholder="500 mg" /></td>
                <td className="py-1 pr-2"><input name="route[]" aria-label={`Route ${i + 1}`} className={inputClass} defaultValue="Oral" /></td>
                <td className="py-1 pr-2"><input name="frequency[]" aria-label={`Frequency ${i + 1}`} className={inputClass} placeholder="Twice daily" /></td>
                <td className="py-1 pr-2"><input name="durationDays[]" aria-label={`Days ${i + 1}`} className={inputClass + " w-16"} inputMode="numeric" defaultValue="5" /></td>
                <td className="py-1 pr-2"><input name="quantityPrescribed[]" aria-label={`Quantity ${i + 1}`} className={inputClass + " w-20"} inputMode="numeric" /></td>
                <td className="py-1 pr-2"><input name="instructions[]" aria-label={`Instructions ${i + 1}`} className={inputClass} placeholder="After food" /></td>
                <td className="py-1">
                  {rows.length > 1 && (
                    <button type="button" className={buttonClass("ghost", "sm")} onClick={() => setRows(rows.filter((x) => x !== r))} aria-label={`Remove row ${i + 1}`}>
                      <Trash2 className="size-4" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <FieldError name="items" />
      <button type="button" className={buttonClass("ghost", "sm")} onClick={() => { setRows([...rows, next]); setNext(next + 1); }}>
        <Plus className="size-4" aria-hidden /> Add medicine
      </button>
      <TextField name="notes" label="Notes for the pharmacist (optional)" />
      <SubmitButton>Send to pharmacy</SubmitButton>
    </ActionForm>
  );
}

export function DocumentForm({ action, hidden }: { action: Act; hidden: Record<string, string> }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-2" encType="multipart/form-data">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SelectField
        name="type"
        label="Document type"
        defaultValue="FOLLOW_UP_INSTRUCTIONS"
        options={[
          { value: "FOLLOW_UP_INSTRUCTIONS", label: "Follow-up instructions" },
          { value: "MEDICATION_INSTRUCTIONS", label: "Medication instructions" },
          { value: "VISIT_SUMMARY", label: "Visit summary" },
          { value: "DISCHARGE_SUMMARY", label: "Discharge summary" },
          { value: "LAB_REPORT", label: "Lab report" },
          { value: "OTHER", label: "Other" },
        ]}
      />
      <TextField name="title" label="Title" required />
      <TextAreaField name="text" label="Text for the patient (plain language)" rows={4} wrapperClassName="sm:col-span-2" />
      <TextField name="file" type="file" label="Attach file (PDF, PNG or JPEG, max 5 MB)" accept="application/pdf,image/png,image/jpeg" wrapperClassName="sm:col-span-2" />
      <div className="sm:col-span-2">
        <SubmitButton>Save as draft</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ── Lab ──

export function CollectForm({ action }: { action: Act }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-2">
      <TextField name="specimenLabel" label="Specimen label / barcode" required wrapperClassName="min-w-56" />
      <SubmitButton>Mark collected</SubmitButton>
    </ActionForm>
  );
}

export function ResultForm({ action, unit, amendment }: { action: Act; unit?: string | null; amendment?: boolean }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-3">
      <TextField name="value" label={`Result${unit ? ` (${unit})` : ""}`} required />
      <SelectField
        name="flag"
        label="Flag override"
        defaultValue=""
        options={[
          { value: "", label: "Auto from reference range" },
          { value: "NORMAL", label: "Normal" },
          { value: "ABNORMAL", label: "Abnormal" },
          { value: "CRITICAL", label: "Critical" },
        ]}
      />
      <TextField name="comment" label="Comment" />
      {amendment && <TextField name="reason" label="Reason for correction" required wrapperClassName="sm:col-span-3" />}
      <div className="sm:col-span-3">
        <SubmitButton>{amendment ? "Save correction for review" : "Save result for review"}</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ── Pharmacy ──

export type DispenseItem = {
  id: string;
  label: string;
  remaining: number;
  unit: string;
  batches: { id: string; label: string; available: number }[];
};

export function DispenseForm({ action, items }: { action: Act; items: DispenseItem[] }) {
  return (
    <ActionForm action={action} className="space-y-3">
      <div className="relative overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="pb-1 pr-2 font-medium">Medicine</th>
              <th className="pb-1 pr-2 font-medium">Remaining</th>
              <th className="pb-1 pr-2 font-medium">Batch (earliest expiry first)</th>
              <th className="pb-1 font-medium">Dispense now</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it, i) => (
              <tr key={it.id} className="border-t border-line">
                <td className="py-2 pr-2">{it.label}</td>
                <td className="py-2 pr-2 tabular-nums">{it.remaining} {it.unit}</td>
                <td className="py-2 pr-2">
                  <input type="hidden" name="itemId[]" value={it.id} />
                  {it.batches.length ? (
                    <select name="batchId[]" aria-label={`Batch for ${it.label}`} className={selectClass} defaultValue={it.batches[0].id}>
                      {it.batches.map((b) => (
                        <option key={b.id} value={b.id}>{b.label}</option>
                      ))}
                    </select>
                  ) : (
                    <>
                      <input type="hidden" name="batchId[]" value="" />
                      <span className="text-xs font-medium text-brick-600">No usable stock</span>
                    </>
                  )}
                </td>
                <td className="py-2">
                  <input
                    name="quantity[]"
                    aria-label={`Quantity of ${it.label}`}
                    className={inputClass + " w-24"}
                    inputMode="numeric"
                    defaultValue={it.batches.length ? String(Math.min(it.remaining, it.batches[0].available)) : "0"}
                    disabled={!it.batches.length || it.remaining === 0}
                  />
                  {(!it.batches.length || it.remaining === 0) && <input type="hidden" name="quantity[]" value="0" />}
                  <span className="sr-only">item {i + 1}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Partial dispensing is allowed. Expired batches are never offered and are rejected by the server.</p>
      <SubmitButton pendingLabel="Dispensing…">Record dispense</SubmitButton>
    </ActionForm>
  );
}

export function ReceiveStockForm({ action, medicines }: { action: Act; medicines: Opt[] }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-5" resetOnSuccess>
      <SelectField name="medicineId" label="Medicine" options={medicines} placeholder="Choose…" required wrapperClassName="sm:col-span-2" />
      <TextField name="batchNo" label="Batch no." required />
      <TextField name="expiryDate" type="date" label="Expiry" required />
      <TextField name="quantity" label="Quantity" inputMode="numeric" required />
      <div className="sm:col-span-5"><SubmitButton variant="secondary">Receive stock</SubmitButton></div>
    </ActionForm>
  );
}

export function AdjustStockForm({ action, batches }: { action: Act; batches: Opt[] }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-4" resetOnSuccess>
      <SelectField name="batchId" label="Batch" options={batches} placeholder="Choose…" required wrapperClassName="sm:col-span-2" />
      <TextField name="delta" label="Adjustment (+/−)" inputMode="numeric" required />
      <TextField name="reason" label="Reason" required />
      <div className="sm:col-span-4"><SubmitButton variant="secondary">Adjust</SubmitButton></div>
    </ActionForm>
  );
}

// ── Billing ──

export function InvoiceForm({
  action,
  hidden,
  charges,
}: {
  action: Act;
  hidden: Record<string, string>;
  charges: { id: string; description: string; category: string; qty: number; amount: string; date: string }[];
}) {
  return (
    <ActionForm action={action} className="space-y-3">
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <div className="relative overflow-x-auto">
      <table className="w-full min-w-[560px] text-sm">
        <caption className="sr-only">Pending charges</caption>
        <thead>
          <tr className="text-left text-xs uppercase tracking-wide text-muted">
            <th className="w-8 pb-1"><span className="sr-only">Include</span></th>
            <th className="pb-1 pr-3 font-medium">Date</th>
            <th className="pb-1 pr-3 font-medium">Item</th>
            <th className="pb-1 pr-3 font-medium">Category</th>
            <th className="pb-1 pr-3 text-right font-medium">Qty</th>
            <th className="pb-1 text-right font-medium">Amount</th>
          </tr>
        </thead>
        <tbody>
          {charges.map((c) => (
            <tr key={c.id} className="border-t border-line">
              <td className="py-1.5">
                <input type="checkbox" name="chargeIds[]" value={c.id} defaultChecked aria-label={`Include ${c.description}`} className="size-4 accent-spruce-600" />
              </td>
              <td className="whitespace-nowrap py-1.5 pr-3 text-xs text-ink-soft">{c.date}</td>
              <td className="py-1.5 pr-3">{c.description}</td>
              <td className="py-1.5 pr-3 text-xs text-ink-soft">{c.category}</td>
              <td className="py-1.5 pr-3 text-right tabular-nums">{c.qty}</td>
              <td className="whitespace-nowrap py-1.5 text-right tabular-nums">{c.amount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      </div>
      <FieldError name="chargeIds" />
      <SubmitButton pendingLabel="Issuing…">Issue invoice for selected</SubmitButton>
    </ActionForm>
  );
}

export function ChargeForm({ action, hidden, services }: { action: Act; hidden: Record<string, string>; services: Opt[] }) {
  return (
    <ActionForm action={action} className="flex flex-wrap items-end gap-2" resetOnSuccess>
      {Object.entries(hidden).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <SelectField name="serviceItemId" label="Service" options={services} placeholder="Choose…" required wrapperClassName="min-w-64 flex-1" />
      <TextField name="quantity" label="Qty" defaultValue="1" inputMode="numeric" wrapperClassName="w-20" />
      <SubmitButton variant="secondary" size="sm">Add charge</SubmitButton>
    </ActionForm>
  );
}

export function PaymentForm({ action, balance }: { action: Act; balance: string }) {
  return (
    <ActionForm action={action} className="grid gap-3 sm:grid-cols-4">
      <TextField name="amount" label="Amount" defaultValue={balance} inputMode="decimal" required />
      <SelectField
        name="method"
        label="Method"
        placeholder="Choose…"
        required
        options={[
          { value: "CASH", label: "Cash" },
          { value: "CARD", label: "Card" },
          { value: "UPI", label: "UPI" },
          { value: "BANK_TRANSFER", label: "Bank transfer" },
          { value: "INSURANCE", label: "Insurance" },
          { value: "OTHER", label: "Other" },
        ]}
      />
      <TextField name="reference" label="Reference" hint="Required except for cash" wrapperClassName="sm:col-span-2" />
      <div className="sm:col-span-4">
        <SubmitButton pendingLabel="Recording…">Record payment</SubmitButton>
      </div>
    </ActionForm>
  );
}
