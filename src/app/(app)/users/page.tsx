import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const ROLES = ["owner", "office", "assigner", "vendor", "dispatch"] as const;

async function updateUserAction(formData: FormData) {
  "use server";

  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();
  const id = String(formData.get("id") || "");
  const role = String(formData.get("role") || "");
  const fullName = String(formData.get("full_name") || "");
  const isActive = formData.get("is_active") === "true";
  const vendorId = String(formData.get("vendor_id") || "") || null;
  const templeIds = formData.getAll("temple_ids").map((value) => String(value));

  if (!id || !role) {
    redirect("/users?toast=User+ID+and+role+are+required");
  }

  const { error } = await supabase
    .from("profiles")
    .update({
      role,
      full_name: fullName,
      is_active: isActive,
      vendor_id: role === "vendor" ? vendorId : null,
      updated_at: new Date().toISOString()
    })
    .eq("id", id);

  if (error) {
    redirect(`/users?toast=${encodeURIComponent(error.message)}`);
  }

  await supabase.from("user_temple_access").delete().eq("user_id", id);

  if (role === "assigner" && templeIds.length) {
    const { error: templeError } = await supabase.from("user_temple_access").insert(
      templeIds.map((templeId) => ({
        user_id: id,
        temple_id: templeId
      }))
    );

    if (templeError) {
      redirect(`/users?toast=${encodeURIComponent(templeError.message)}`);
    }
  }

  revalidatePath("/users");
  revalidatePath("/carving-assign");
  redirect("/users?toast=User+updated+successfully");
}

export default async function UsersPage() {
  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();
  const [{ data: profiles, error }, { data: vendors }, { data: temples }, { data: accessRows }] = await Promise.all([
    supabase.from("profiles").select("id, full_name, phone, role, vendor_id, is_active, created_at").order("created_at", { ascending: false }),
    supabase.from("vendors").select("id, name").eq("is_active", true).order("name"),
    supabase.from("temples").select("id, name").eq("is_active", true).order("display_order"),
    supabase.from("user_temple_access").select("user_id, temple_id")
  ]);

  if (error) throw new Error(error.message);

  const accessMap = (accessRows ?? []).reduce<Record<string, string[]>>((acc, row) => {
    if (!acc[row.user_id]) acc[row.user_id] = [];
    acc[row.user_id].push(row.temple_id);
    return acc;
  }, {});

  return (
    <section className="page-card">
      <div className="topbar" style={{ marginBottom: 0 }}>
        <div>
          <h1>User Management</h1>
          <p className="muted">Activate users, assign their slab-system role, and control assigner temple access from here.</p>
        </div>
        <span className="role-pill">{profiles?.length ?? 0} users</span>
      </div>

      <div className="block-compact-list" style={{ marginTop: 18 }}>
        {(profiles ?? []).map((user) => (
          <details className="block-compact-item" key={user.id}>
            <summary className="block-compact-summary">
              <span className="mini-cube" style={{ background: user.is_active ? "#4a7c59" : "#b0a090" }} />
              <strong>{user.full_name || "Unnamed user"}</strong>
              <span className="role-pill">{user.role}</span>
              {user.phone ? <span className="block-summary-stone">{user.phone}</span> : null}
              <span className={`role-pill ${user.is_active ? "" : "pending-pill"}`}>{user.is_active ? "Active" : "Pending approval"}</span>
              <span className="block-summary-date muted">{new Date(user.created_at).toLocaleDateString("en-IN")}</span>
            </summary>

            <form action={updateUserAction} className="block-edit-form">
              <input name="id" type="hidden" value={user.id} />

              <div className="inventory-row">
                <label className="stack">
                  <span>Full name</span>
                  <input defaultValue={user.full_name ?? ""} name="full_name" />
                </label>

                <label className="stack">
                  <span>Role</span>
                  <select defaultValue={user.role} name="role">
                    {ROLES.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="stack">
                  <span>Access</span>
                  <select defaultValue={String(user.is_active)} name="is_active">
                    <option value="true">Approved and active</option>
                    <option value="false">Pending approval</option>
                  </select>
                </label>

                <label className="stack">
                  <span>Vendor link</span>
                  <select defaultValue={user.vendor_id ?? ""} name="vendor_id">
                    <option value="">Not a vendor</option>
                    {(vendors ?? []).map((vendor) => (
                      <option key={vendor.id} value={vendor.id}>
                        {vendor.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="stack" style={{ marginTop: 12 }}>
                <span>Assigner temple access</span>
                <div className="inventory-chip-row">
                  {(temples ?? []).map((temple) => {
                    const checked = accessMap[user.id]?.includes(temple.id);
                    return (
                      <label className="role-pill" key={temple.id} style={{ display: "flex", gap: 8, alignItems: "center" }}>
                        <input defaultChecked={checked} name="temple_ids" type="checkbox" value={temple.id} />
                        {temple.name}
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="block-edit-footer">
                <p className="muted" style={{ fontSize: 12, flex: 1 }}>
                  User ID: {user.id}
                </p>
                <button className="secondary-button" type="submit">
                  Save Changes
                </button>
              </div>
            </form>
          </details>
        ))}
      </div>
    </section>
  );
}
