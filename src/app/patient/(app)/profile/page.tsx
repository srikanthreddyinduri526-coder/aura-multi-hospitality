import { requirePatient } from "@/server/actor";
import { myProfile } from "@/server/services/portal";
import { formatCalendarDate, sexShort } from "@/lib/format";
import { Card, DL } from "@/components/ui";
import { ActionForm, SubmitButton, TextField } from "@/components/forms";
import { updateContactAction } from "../../actions";
import { changePasswordAction } from "@/app/actions/auth";

export const metadata = { title: "My profile" };

export default async function Profile() {
  const actor = await requirePatient();
  const p = await myProfile(actor);
  return (
    <>
      <h1 className="mb-4 text-2xl font-semibold">Profile</h1>
      <div className="grid gap-4 md:grid-cols-2">
        <Card title="Your hospital record" description="To correct your name or date of birth, please ask at reception with ID.">
          <DL cols={2} items={[["Name", `${p.firstName} ${p.lastName}`], ["Hospital number", <span key="m" className="id-mono">{p.mrn}</span>], ["Date of birth", formatCalendarDate(p.dateOfBirth)], ["Sex", sexShort(p.sex)], ["ABHA Number", p.abhaNumber ?? "Not linked"], ["ABHA Address", p.abhaAddress ?? "Not linked"]]} />
        </Card>
        <Card title="Contact details">
          <ActionForm action={updateContactAction} className="grid gap-3 sm:grid-cols-2">
            <TextField name="phone" label="Phone" type="tel" defaultValue={p.phone} required />
            <TextField name="email" label="E-mail for contact" type="email" defaultValue={p.email ?? ""} hint="Does not change your sign-in e-mail." />
            <TextField name="addressLine" label="Address" defaultValue={p.addressLine ?? ""} wrapperClassName="sm:col-span-2" />
            <TextField name="city" label="City" defaultValue={p.city ?? ""} />
            <span className="hidden sm:block" />
            <TextField name="emergencyContactName" label="Emergency contact name" defaultValue={p.emergencyContactName ?? ""} />
            <TextField name="emergencyContactPhone" label="Emergency contact phone" type="tel" defaultValue={p.emergencyContactPhone ?? ""} />
            <div className="sm:col-span-2"><SubmitButton>Save contact details</SubmitButton></div>
          </ActionForm>
        </Card>
        <Card title="Change password" description="Your other sessions are signed out when you change it.">
          <ActionForm action={changePasswordAction} className="space-y-3" resetOnSuccess>
            <TextField name="currentPassword" type="password" label="Current password" autoComplete="current-password" required />
            <TextField name="newPassword" type="password" label="New password" autoComplete="new-password" hint="At least 10 characters with letters and a number." required />
            <TextField name="confirm" type="password" label="Confirm new password" autoComplete="new-password" required />
            <SubmitButton>Change password</SubmitButton>
          </ActionForm>
        </Card>
      </div>
    </>
  );
}
