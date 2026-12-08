import { requireStaff } from "@/server/actor";
import { procurementDashboard } from "@/server/services/procurement";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDate, formatMoney } from "@/lib/format";
import { Card, EmptyState, IdText, PageHeader, Pill, StatusBadge, Table, Tabs, Td, Th, qs } from "@/components/ui";
import { ActionButton, ActionForm, SelectField, SubmitButton, TextField } from "@/components/forms";
import { createPurchaseOrderAction, createVendorAction, transitionPurchaseOrderAction } from "../../actions/supply";

export const metadata = { title: "Procurement & vendors" };

export default async function ProcurementPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(["procurement.view", "procurement.manage"]);
  const sp = await searchParams;
  const status = one(sp.status) ?? "ALL";
  const [data, loc] = await Promise.all([load(() => procurementDashboard(actor, { status: status === "ALL" ? undefined : status })), getLocale()]);
  const canManage = actor.perms.has("procurement.manage");

  return (
    <>
      <PageHeader
        eyebrow="Supply Chain"
        title="Procurement & vendor management"
        subtitle="Manage approved hospital suppliers, purchase orders, and goods receipt into inventory."
      />

      <Tabs
        current={status}
        hrefFor={(k) => qs("/staff/procurement", { status: k })}
        tabs={[
          { key: "ALL", label: "All POs" },
          { key: "DRAFT", label: "Draft" },
          { key: "SUBMITTED", label: "Submitted" },
          { key: "APPROVED", label: "Approved" },
          { key: "ORDERED", label: "Ordered" },
          { key: "RECEIVED", label: "Received" },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Purchase orders" bodyClassName="p-0">
            {data.orders.length === 0 ? (
              <EmptyState title="No purchase orders found" />
            ) : (
              <Table caption="Purchase orders">
                <thead>
                  <tr>
                    <Th>PO #</Th>
                    <Th>Vendor</Th>
                    <Th>Items</Th>
                    <Th align="right">Total</Th>
                    <Th>Status</Th>
                    {canManage && <Th>Actions</Th>}
                  </tr>
                </thead>
                <tbody>
                  {data.orders.map((po) => (
                    <tr key={po.id} className="align-top">
                      <Td>
                        <IdText>{po.number}</IdText>
                        <div className="text-xs text-muted">{formatDate(po.createdAt, loc)}</div>
                      </Td>
                      <Td className="font-medium">
                        {po.vendor.name}
                        {po.department && <div className="text-xs text-muted">{po.department.name}</div>}
                      </Td>
                      <Td className="text-xs">
                        {po.items.map((it) => (
                          <div key={it.id}>
                            {it.description} × {it.quantity}
                            {it.inventoryItem && <span className="text-muted"> ({it.inventoryItem.sku})</span>}
                          </div>
                        ))}
                      </Td>
                      <Td align="right" className="font-medium tabular-nums">{formatMoney(po.totalMinor, loc)}</Td>
                      <Td><StatusBadge status={po.status} kind="po" /></Td>
                      {canManage && (
                        <Td className="whitespace-nowrap">
                          <div className="flex flex-wrap gap-1">
                            {po.status === "DRAFT" && <ActionButton action={transitionPurchaseOrderAction.bind(null, po.id, "SUBMITTED")} variant="secondary">Submit</ActionButton>}
                            {(po.status === "DRAFT" || po.status === "SUBMITTED") && <ActionButton action={transitionPurchaseOrderAction.bind(null, po.id, "APPROVED")} variant="secondary">Approve</ActionButton>}
                            {po.status === "APPROVED" && <ActionButton action={transitionPurchaseOrderAction.bind(null, po.id, "ORDERED")} variant="secondary">Mark ordered</ActionButton>}
                            {(po.status === "APPROVED" || po.status === "ORDERED") && <ActionButton action={transitionPurchaseOrderAction.bind(null, po.id, "RECEIVED")} variant="primary">Receive (GRN)</ActionButton>}
                          </div>
                        </Td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="Approved vendors" bodyClassName="p-0">
            <Table caption="Vendors">
              <thead>
                <tr>
                  <Th>Code</Th>
                  <Th>Vendor</Th>
                  <Th>Category</Th>
                  <Th>Contact</Th>
                  <Th>Terms</Th>
                  <Th align="right">Rating</Th>
                </tr>
              </thead>
              <tbody>
                {data.vendors.map((v) => (
                  <tr key={v.id}>
                    <Td><IdText>{v.code}</IdText></Td>
                    <Td className="font-medium">
                      {v.name}
                      {v.gstin && <div className="text-xs text-muted">GSTIN: {v.gstin}</div>}
                    </Td>
                    <Td><Pill>{v.category}</Pill></Td>
                    <Td className="text-xs">
                      {v.contactName}
                      <div className="text-muted">{v.phone}</div>
                    </Td>
                    <Td className="text-xs">{v.paymentTerms}</Td>
                    <Td align="right" className="tabular-nums">{v.rating}/5</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </Card>
        </div>

        {canManage && (
          <div className="space-y-4">
            <Card title="Create purchase order">
              <ActionForm action={createPurchaseOrderAction} resetOnSuccess className="space-y-3">
                <SelectField
                  name="vendorId"
                  label="Vendor"
                  options={data.vendors.filter((v) => v.active).map((v) => ({ value: v.id, label: `${v.code} — ${v.name}` }))}
                  placeholder="Choose vendor…"
                  required
                />
                <SelectField
                  name="departmentId"
                  label="Requesting department"
                  options={data.departments.map((d) => ({ value: d.id, label: d.name }))}
                  placeholder="Central store"
                />
                <SelectField
                  name="inventoryItemId"
                  label="Link to inventory item (auto-GRN)"
                  options={data.inventoryItems.map((i) => ({ value: i.id, label: `${i.sku} — ${i.name}` }))}
                  placeholder="Non-stock / custom"
                />
                <TextField name="description" label="Line description" required />
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="quantity" type="number" label="Quantity" min="1" required />
                  <TextField name="unitCost" label={`Unit cost (${loc.currency})`} required />
                </div>
                <TextField name="expectedDate" type="date" label="Expected delivery" />
                <TextField name="notes" label="Notes" />
                <SubmitButton>Create PO</SubmitButton>
              </ActionForm>
            </Card>

            <Card title="Register vendor">
              <ActionForm action={createVendorAction} resetOnSuccess className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="code" label="Code" placeholder="VND-MED" required />
                  <TextField name="gstin" label="GSTIN" />
                </div>
                <TextField name="name" label="Vendor name" required />
                <TextField name="category" label="Category" placeholder="Surgical & PPE" required />
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="contactName" label="Contact person" required />
                  <TextField name="phone" type="tel" label="Phone" required />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="paymentTerms" label="Terms" defaultValue="Net 30" />
                  <TextField name="rating" type="number" label="Rating (1-5)" defaultValue="4" min="1" max="5" />
                </div>
                <SubmitButton variant="secondary">Add vendor</SubmitButton>
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
