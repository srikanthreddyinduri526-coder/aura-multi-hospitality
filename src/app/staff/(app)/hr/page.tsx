import { requireStaff } from "@/server/actor";
import { hrDashboard } from "@/server/services/hr";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDate, formatMoney, humanize } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, Pill, StatusBadge, Table, Tabs, Td, Th, qs } from "@/components/ui";
import { ActionButton, ActionForm, SelectField, SubmitButton, TextField } from "@/components/forms";
import { advancePayrollRunAction, assignShiftAction, generatePayrollRunAction, markAttendanceAction, saveEmployeeRecordAction } from "../../actions/finance";

export const metadata = { title: "HR, roster, attendance & payroll" };

const EMP_TYPES = ["FULL_TIME", "PART_TIME", "CONSULTANT", "CONTRACT"].map((v) => ({ value: v, label: humanize(v) }));
const SHIFTS = ["MORNING", "EVENING", "NIGHT", "ON_CALL"].map((v) => ({ value: v, label: humanize(v) }));
const ATT_STATUSES = ["PRESENT", "HALF_DAY", "ON_LEAVE", "ABSENT"].map((v) => ({ value: v, label: humanize(v) }));

export default async function HrPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(["hr.manage", "hr.payroll_view"]);
  const sp = await searchParams;
  const tab = one(sp.tab) ?? "employees";
  const [data, loc] = await Promise.all([load(() => hrDashboard(actor)), getLocale()]);
  const canManage = actor.perms.has("hr.manage");
  const allStaffOpts = data.employees.map((e) => ({ value: e.staffId, label: `${e.employeeCode} — ${e.staff.displayName}` }));
  const now = new Date();

  return (
    <>
      <PageHeader
        eyebrow="Human Resources"
        title="Staff directory, roster, attendance & payroll"
        subtitle="Manage employee compensation records, shift schedules, daily attendance, and monthly payroll runs."
      />

      <Tabs
        current={tab}
        hrefFor={(k) => qs("/staff/hr", { tab: k })}
        tabs={[
          { key: "employees", label: "Employees", count: data.employees.length },
          { key: "roster", label: "Shift roster", count: data.rosters.length },
          { key: "attendance", label: "Attendance", count: data.attendanceToday.length },
          { key: "payroll", label: "Payroll", count: data.payrollRuns.length },
        ]}
      />

      {tab === "employees" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className={canManage ? "xl:col-span-2" : "xl:col-span-3"}>
            <Card title="Employee compensation directory" bodyClassName="p-0">
              {data.employees.length === 0 ? (
                <EmptyState title="No employee HR records yet" />
              ) : (
                <Table caption="Employees">
                  <thead>
                    <tr>
                      <Th>Code</Th>
                      <Th>Name & Designation</Th>
                      <Th>Department</Th>
                      <Th>Type</Th>
                      <Th align="right">Base + Allow</Th>
                      <Th align="right">Net monthly</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.employees.map((e) => {
                      const net = e.baseSalaryMinor + e.allowancesMinor - e.deductionsMinor;
                      return (
                        <tr key={e.id}>
                          <Td><IdText>{e.employeeCode}</IdText></Td>
                          <Td className="font-medium">
                            {e.staff.displayName}
                            <div className="text-xs font-normal text-muted">{e.designation}</div>
                          </Td>
                          <Td>{e.staff.department?.name ?? "—"}</Td>
                          <Td><Pill>{humanize(e.employmentType)}</Pill></Td>
                          <Td align="right" className="tabular-nums text-xs">
                            {formatMoney(e.baseSalaryMinor, loc)} + {formatMoney(e.allowancesMinor, loc)}
                          </Td>
                          <Td align="right" className="font-medium tabular-nums">{formatMoney(net, loc)}</Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          {canManage && data.staffWithoutHr.length > 0 && (
            <Card title="Onboard staff to HR & payroll">
              <ActionForm action={saveEmployeeRecordAction} resetOnSuccess className="space-y-3">
                <SelectField
                  name="staffId"
                  label="Staff profile"
                  options={data.staffWithoutHr.map((s) => ({ value: s.id, label: `${s.displayName}${s.title ? ` (${s.title})` : ""}` }))}
                  placeholder="Choose…"
                  required
                />
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="employeeCode" label="Emp code" placeholder="EMP-025" required />
                  <SelectField name="employmentType" label="Type" options={EMP_TYPES} required />
                </div>
                <TextField name="designation" label="Designation" required />
                <TextField name="joiningDate" type="date" label="Joining date" defaultValue={data.todayKey} required />
                <div className="grid grid-cols-3 gap-2">
                  <TextField name="baseSalary" label="Base" required />
                  <TextField name="allowances" label="Allowances" defaultValue="0" />
                  <TextField name="deductions" label="Deductions" defaultValue="0" />
                </div>
                <SubmitButton>Save HR record</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
      )}

      {tab === "roster" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className={canManage ? "xl:col-span-2" : "xl:col-span-3"}>
            <Card title="Shift schedule" bodyClassName="p-0">
              {data.rosters.length === 0 ? (
                <EmptyState title="No shifts scheduled" />
              ) : (
                <Table caption="Shift roster">
                  <thead><tr><Th>Date</Th><Th>Staff</Th><Th>Department</Th><Th>Shift</Th><Th>Notes</Th></tr></thead>
                  <tbody>
                    {data.rosters.map((r) => (
                      <tr key={r.id}>
                        <Td className="whitespace-nowrap">{formatDate(r.shiftDate, loc)}</Td>
                        <Td className="font-medium">{r.staff.displayName}</Td>
                        <Td>{r.department?.name ?? "—"}</Td>
                        <Td><Pill tone="info">{humanize(r.shiftType)}</Pill></Td>
                        <Td className="text-xs text-ink-soft">{r.notes ?? "—"}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          {canManage && (
            <Card title="Assign shift">
              <ActionForm action={assignShiftAction} resetOnSuccess className="space-y-3">
                <SelectField name="staffId" label="Staff member" options={allStaffOpts} placeholder="Choose…" required />
                <SelectField name="departmentId" label="Department" options={data.departments.map((d) => ({ value: d.id, label: d.name }))} placeholder="Assigned dept" />
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="shiftDate" type="date" label="Date" defaultValue={data.todayKey} required />
                  <SelectField name="shiftType" label="Shift" options={SHIFTS} required />
                </div>
                <TextField name="notes" label="Notes" />
                <SubmitButton>Assign shift</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
      )}

      {tab === "attendance" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className={canManage ? "xl:col-span-2" : "xl:col-span-3"}>
            <Card title={`Attendance register (${data.todayKey})`} bodyClassName="p-0">
              {data.attendanceToday.length === 0 ? (
                <EmptyState title="No attendance logged for today" />
              ) : (
                <Table caption="Attendance">
                  <thead><tr><Th>Staff</Th><Th>Status</Th><Th>Note</Th></tr></thead>
                  <tbody>
                    {data.attendanceToday.map((a) => (
                      <tr key={a.id}>
                        <Td className="font-medium">{a.staff.displayName}</Td>
                        <Td><StatusBadge status={a.status} kind="att" /></Td>
                        <Td className="text-xs text-ink-soft">{a.checkInNote ?? "—"}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          {canManage && (
            <Card title="Mark attendance">
              <ActionForm action={markAttendanceAction} resetOnSuccess className="space-y-3">
                <SelectField name="staffId" label="Staff member" options={allStaffOpts} placeholder="Choose…" required />
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="date" type="date" label="Date" defaultValue={data.todayKey} required />
                  <SelectField name="status" label="Status" options={ATT_STATUSES} required />
                </div>
                <TextField name="checkInNote" label="Note / remarks" />
                <SubmitButton>Save attendance</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
      )}

      {tab === "payroll" && (
        <div className="grid gap-4 xl:grid-cols-3">
          <div className={canManage ? "xl:col-span-2" : "xl:col-span-3"}>
            <Card title="Monthly payroll runs" bodyClassName="p-0">
              {data.payrollRuns.length === 0 ? (
                <EmptyState title="No payroll runs generated" />
              ) : (
                <Table caption="Payroll runs">
                  <thead>
                    <tr>
                      <Th>Period</Th>
                      <Th align="right">Staff</Th>
                      <Th align="right">Gross</Th>
                      <Th align="right">Net payout</Th>
                      <Th>Status</Th>
                      {canManage && <Th>Actions</Th>}
                    </tr>
                  </thead>
                  <tbody>
                    {data.payrollRuns.map((run) => (
                      <tr key={run.id}>
                        <Td className="font-medium">{run.periodLabel}</Td>
                        <Td align="right" className="tabular-nums">{run.staffCount}</Td>
                        <Td align="right" className="tabular-nums">{formatMoney(run.totalGrossMinor, loc)}</Td>
                        <Td align="right" className="font-medium tabular-nums">{formatMoney(run.totalNetMinor, loc)}</Td>
                        <Td><StatusBadge status={run.status} kind="payroll" /></Td>
                        {canManage && (
                          <Td className="whitespace-nowrap">
                            {run.status === "DRAFT" && <ActionButton action={advancePayrollRunAction.bind(null, run.id, "APPROVED")} variant="secondary">Approve</ActionButton>}
                            {run.status === "APPROVED" && <ActionButton action={advancePayrollRunAction.bind(null, run.id, "PAID")} variant="primary">Mark paid</ActionButton>}
                          </Td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
          {canManage && (
            <Card title="Generate monthly payroll">
              <ActionForm action={generatePayrollRunAction} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="year" type="number" label="Year" defaultValue={String(now.getUTCFullYear())} required />
                  <TextField name="month" type="number" label="Month (1-12)" defaultValue={String(now.getUTCMonth() + 1)} min="1" max="12" required />
                </div>
                <SubmitButton>Generate payroll run</SubmitButton>
              </ActionForm>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
