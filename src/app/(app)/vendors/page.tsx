import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const VENDOR_TYPES = ["CNC", "Manual"] as const;

async function addVendorAction(formData: FormData) {
  "use server";

  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();

  const name = String(formData.get("name") || "").trim();
  const vendor_type = String(formData.get("vendor_type") || "Manual");
  const is_active = formData.get("is_active") !== "false";

  if (!name) {
    redirect("/vendors?toast=Vendor+name+is+required");
  }

  const { error } = await supabase.from("vendors").insert({
    name,
    vendor_type,
    is_active
  });

  if (error) {
    redirect(`/vendors?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/vendors");
  revalidatePath("/users");
  revalidatePath("/carving-assign");
  redirect("/vendors?toast=Vendor+added+successfully");
}

async function updateVendorAction(formData: FormData) {
  "use server";

  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();

  const id = String(formData.get("id") || "").trim();
  const name = String(formData.get("name") || "").trim();
  const vendor_type = String(formData.get("vendor_type") || "Manual");
  const is_active = formData.get("is_active") === "true";

  if (!id || !name) {
    redirect("/vendors?toast=Vendor+details+are+missing");
  }

  const { error } = await supabase
    .from("vendors")
    .update({
      name,
      vendor_type,
      is_active
    })
    .eq("id", id);

  if (error) {
    redirect(`/vendors?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/vendors");
  revalidatePath("/users");
  revalidatePath("/carving-assign");
  revalidatePath("/carving");
  redirect("/vendors?toast=Vendor+updated+successfully");
}

export default async function VendorsPage() {
  await requireAuth(["owner"]);

  const supabase = await createServerSupabaseClient();
  const { data: vendors, error } = await supabase
    .from("vendors")
    .select("id, name, vendor_type, is_active, created_at")
    .order("name");

  if (error) throw new Error(error.message);

  return (
    <section className="page-card">
      <div className="topbar" style={{ marginBottom: 12 }}>
        <div>
          <h1>Add Vendor</h1>
          <p className="muted">Manage the vendor list here. Active vendors appear automatically in Carving Assign.</p>
        </div>
        <span className="role-pill">{vendors?.length ?? 0} vendors</span>
      </div>

      <form action={addVendorAction} className="block-edit-form" style={{ marginBottom: 16 }}>
        <div className="inventory-row">
          <label className="stack">
            <span>Vendor name</span>
            <input name="name" placeholder="Mohit, New CNC Vendor..." required />
          </label>

          <label className="stack">
            <span>Type</span>
            <select defaultValue="Manual" name="vendor_type">
              {VENDOR_TYPES.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </label>

          <label className="stack">
            <span>Status</span>
            <select defaultValue="true" name="is_active">
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </label>
        </div>

        <div className="block-edit-footer">
          <p className="muted" style={{ fontSize: 12, flex: 1 }}>
            New vendors added here become available in Carving Assign immediately.
          </p>
          <button className="secondary-button" type="submit">
            Add Vendor
          </button>
        </div>
      </form>

      <div className="block-compact-list">
        {(vendors ?? []).map((vendor) => (
          <details className="block-compact-item" key={vendor.id}>
            <summary className="block-compact-summary">
              <span
                className="mini-cube"
                style={{ background: vendor.vendor_type === "CNC" ? "#5673c8" : "#8c6d43" }}
              />
              <strong>{vendor.name}</strong>
              <span className="role-pill">{vendor.vendor_type}</span>
              <span className={`role-pill ${vendor.is_active ? "" : "pending-pill"}`}>
                {vendor.is_active ? "Active" : "Inactive"}
              </span>
              <span className="block-summary-date muted">{new Date(vendor.created_at).toLocaleDateString("en-IN")}</span>
            </summary>

            <form action={updateVendorAction} className="block-edit-form">
              <input name="id" type="hidden" value={vendor.id} />

              <div className="inventory-row">
                <label className="stack">
                  <span>Vendor name</span>
                  <input defaultValue={vendor.name} name="name" required />
                </label>

                <label className="stack">
                  <span>Type</span>
                  <select defaultValue={vendor.vendor_type} name="vendor_type">
                    {VENDOR_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="stack">
                  <span>Status</span>
                  <select defaultValue={String(vendor.is_active)} name="is_active">
                    <option value="true">Active</option>
                    <option value="false">Inactive</option>
                  </select>
                </label>
              </div>

              <div className="block-edit-footer">
                <p className="muted" style={{ fontSize: 12, flex: 1 }}>
                  Vendor ID: {vendor.id}
                </p>
                <button className="secondary-button" type="submit">
                  Save Vendor
                </button>
              </div>
            </form>
          </details>
        ))}
      </div>
    </section>
  );
}
