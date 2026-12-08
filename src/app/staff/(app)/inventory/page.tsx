import { requireStaff } from "@/server/actor";
import { inventoryDashboard } from "@/server/services/inventory";
import { getLocale } from "@/server/settings";
import { load, one, type SP } from "@/server/page";
import { formatDateTime, formatMoney, humanize } from "@/lib/format";
import { Card, EmptyState, FilterBar, FilterField, IdText, PageHeader, Pill, Table, Tabs, Td, Th, inputClass, qs } from "@/components/ui";
import { ActionForm, SelectField, SubmitButton, TextField } from "@/components/forms";
import { createInventoryItemAction, recordInventoryMovementAction } from "../../actions/supply";

export const metadata = { title: "Materials & inventory" };

const CATEGORIES = ["SURGICAL_CONSUMABLE", "PPE", "LAB_REAGENT", "IMPLANT", "EQUIPMENT", "LINEN", "GENERAL"].map((v) => ({
  value: v,
  label: humanize(v),
}));

const MOVE_TYPES = [
  { value: "RECEIPT", label: "Receipt (+)" },
  { value: "ISSUE", label: "Issue to department (−)" },
  { value: "RETURN", label: "Return to store (+)" },
  { value: "ADJUSTMENT", label: "Stock adjustment (+)" },
];

export default async function InventoryPage({ searchParams }: { searchParams: SP }) {
  const actor = await requireStaff(["inventory.view", "inventory.manage"]);
  const sp = await searchParams;
  const filter = one(sp.filter) ?? "all";
  const q = one(sp.q) ?? "";
  const [data, loc] = await Promise.all([load(() => inventoryDashboard(actor, { filter, q })), getLocale()]);
  const canManage = actor.perms.has("inventory.manage");

  return (
    <>
      <PageHeader
        eyebrow="Materials & Central Store"
        title="Materials & general inventory"
        subtitle="Track surgical consumables, PPE, lab reagents, implants, and departmental stock issues."
      />
      <FilterBar action="/staff/inventory" resetHref={`/staff/inventory?filter=${filter}`}>
        <input type="hidden" name="filter" value={filter} />
        <FilterField label="Search">
          <input name="q" defaultValue={q} placeholder="SKU or item name" className={inputClass + " w-64"} />
        </FilterField>
      </FilterBar>

      <div className="mb-5 grid grid-cols-2 gap-3 md:grid-cols-3">
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Active SKUs</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{data.items.length}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Low-stock alerts</p>
          <p className={`mt-1 text-2xl font-semibold tabular-nums ${data.lowCount ? "text-brick-600" : ""}`}>{data.lowCount}</p>
        </Card>
        <Card bodyClassName="py-3">
          <p className="text-xs text-muted">Total inventory value</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums">{formatMoney(data.totalValueMinor, loc)}</p>
        </Card>
      </div>

      <Tabs
        current={filter}
        hrefFor={(k) => qs("/staff/inventory", { filter: k, q: q || undefined })}
        tabs={[
          { key: "all", label: "All items" },
          { key: "low", label: "Low stock", count: data.lowCount },
        ]}
      />

      <div className="grid gap-4 xl:grid-cols-3">
        <div className="space-y-4 xl:col-span-2">
          <Card title="Stock catalog" bodyClassName="p-0">
            {data.items.length === 0 ? (
              <EmptyState title="No inventory items found" />
            ) : (
              <Table caption="Inventory catalog">
                <thead>
                  <tr>
                    <Th>SKU</Th>
                    <Th>Item</Th>
                    <Th>Category</Th>
                    <Th align="right">On hand</Th>
                    <Th align="right">Reorder</Th>
                    <Th align="right">Unit cost</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.items.map((it) => {
                    const low = it.quantityOnHand <= it.reorderLevel;
                    return (
                      <tr key={it.id}>
                        <Td><IdText>{it.sku}</IdText></Td>
                        <Td className="font-medium">
                          {it.name}
                          {it.location && <div className="text-xs text-muted">Bin: {it.location}</div>}
                        </Td>
                        <Td><Pill>{humanize(it.category)}</Pill></Td>
                        <Td align="right" className="tabular-nums font-medium">
                          {it.quantityOnHand} {it.unit}{" "}
                          {low && <Pill tone="critical">Low</Pill>}
                        </Td>
                        <Td align="right" className="tabular-nums text-muted">{it.reorderLevel}</Td>
                        <Td align="right" className="tabular-nums">{formatMoney(it.unitCostMinor, loc)}</Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </Card>

          <Card title="Recent stock movements (append-only ledger)" bodyClassName="p-0">
            {data.movements.length === 0 ? (
              <EmptyState title="No movements recorded yet" />
            ) : (
              <Table caption="Inventory movements">
                <thead>
                  <tr>
                    <Th>When</Th>
                    <Th>Item</Th>
                    <Th>Type</Th>
                    <Th align="right">Qty</Th>
                    <Th align="right">Balance</Th>
                    <Th>Department / Reason</Th>
                  </tr>
                </thead>
                <tbody>
                  {data.movements.map((m) => (
                    <tr key={m.id}>
                      <Td className="whitespace-nowrap text-xs">{formatDateTime(m.createdAt, loc)}</Td>
                      <Td><IdText>{m.item.sku}</IdText> · {m.item.name}</Td>
                      <Td><Pill tone={m.type === "ISSUE" ? "attention" : "success"}>{humanize(m.type)}</Pill></Td>
                      <Td align="right" className="tabular-nums font-medium">{m.quantity > 0 ? `+${m.quantity}` : m.quantity}</Td>
                      <Td align="right" className="tabular-nums">{m.balanceAfter}</Td>
                      <Td className="text-xs text-ink-soft">
                        {m.department?.name ? `${m.department.name} · ` : ""}
                        {m.reason ?? m.reference ?? "—"}
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            )}
          </Card>
        </div>

        {canManage && (
          <div className="space-y-4">
            <Card title="Record stock movement">
              <ActionForm action={recordInventoryMovementAction} resetOnSuccess className="space-y-3">
                <SelectField
                  name="itemId"
                  label="Item"
                  options={data.items.map((i) => ({ value: i.id, label: `${i.sku} — ${i.name} (${i.quantityOnHand} ${i.unit})` }))}
                  placeholder="Choose item…"
                  required
                />
                <SelectField name="type" label="Movement type" options={MOVE_TYPES} required />
                <TextField name="quantity" type="number" label="Quantity" min="1" required />
                <SelectField
                  name="departmentId"
                  label="Department (for issues)"
                  options={data.departments.map((d) => ({ value: d.id, label: d.name }))}
                  placeholder="Central store / none"
                />
                <TextField name="reference" label="Reference / slip #" />
                <TextField name="reason" label="Reason" required />
                <SubmitButton>Post movement</SubmitButton>
              </ActionForm>
            </Card>

            <Card title="Add inventory item">
              <ActionForm action={createInventoryItemAction} resetOnSuccess className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <TextField name="sku" label="SKU" placeholder="SURG-GLV-M" required />
                  <TextField name="unit" label="Unit" placeholder="box" required />
                </div>
                <TextField name="name" label="Item name" required />
                <SelectField name="category" label="Category" options={CATEGORIES} required />
                <div className="grid grid-cols-3 gap-2">
                  <TextField name="unitCost" label={`Cost (${loc.currency})`} required />
                  <TextField name="openingStock" type="number" label="Opening" defaultValue="0" />
                  <TextField name="reorderLevel" type="number" label="Reorder" defaultValue="20" required />
                </div>
                <TextField name="location" label="Storage location" />
                <SubmitButton variant="secondary">Add item</SubmitButton>
              </ActionForm>
            </Card>
          </div>
        )}
      </div>
    </>
  );
}
