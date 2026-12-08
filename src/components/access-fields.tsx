import { PRIVILEGED_ROLES, ROLES, ROLE_LABELS, type Role } from "@/lib/permissions";
import { CheckboxField, FieldError, SelectField, TextField } from "./forms";

/** Role / scope fields shared by the invite and edit-access forms. */
export function AccessFields({
  departments,
  wards,
  defaults,
  canGrantAdmin,
}: {
  departments: { value: string; label: string }[];
  wards?: { value: string; label: string }[];
  defaults?: { roles?: string[]; careScope?: string; departmentId?: string | null; wardIds?: string[]; isClinician?: boolean; title?: string | null };
  canGrantAdmin: boolean;
}) {
  const d = defaults ?? {};
  return (
    <>
      <fieldset className="sm:col-span-2">
        <legend className="mb-1 text-[0.8rem] font-medium text-ink-soft">Roles</legend>
        <div className="grid gap-1.5 sm:grid-cols-2">
          {ROLES.map((r: Role) =>
            PRIVILEGED_ROLES.includes(r) && !canGrantAdmin ? null : (
              <CheckboxField key={r} name="roles[]" value={r} label={ROLE_LABELS[r]} defaultChecked={d.roles?.includes(r)} />
            ),
          )}
        </div>
        <FieldError name="roles" />
      </fieldset>
      <SelectField
        name="careScope"
        label="Clinical record scope"
        defaultValue={d.careScope ?? "ASSIGNED"}
        hint="Which charts a clinical role can open"
        options={[
          { value: "ASSIGNED", label: "Assigned patients (and their wards)" },
          { value: "DEPARTMENT", label: "Own department" },
          { value: "HOSPITAL", label: "Whole hospital" },
        ]}
      />
      <SelectField name="departmentId" label="Department" defaultValue={d.departmentId ?? ""} placeholder="None" options={departments} />
      <TextField name="title" label="Job title (optional)" defaultValue={d.title ?? ""} />
      <div className="flex items-end pb-2">
        <CheckboxField name="isClinician" label="Can be assigned patients (clinician)" defaultChecked={d.isClinician} />
      </div>
      {wards && (
        <fieldset className="sm:col-span-2">
          <legend className="mb-1 text-[0.8rem] font-medium text-ink-soft">Ward assignments (nursing access)</legend>
          <div className="grid gap-1.5 sm:grid-cols-3">
            {wards.map((w) => (
              <CheckboxField key={w.value} name="wardIds[]" value={w.value} label={w.label} defaultChecked={d.wardIds?.includes(w.value)} />
            ))}
          </div>
        </fieldset>
      )}
    </>
  );
}
