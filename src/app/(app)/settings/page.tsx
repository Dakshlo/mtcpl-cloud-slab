import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAuth } from "@/lib/auth";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function updateDimensionModeAction(formData: FormData) {
  "use server";

  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();
  const dimensionMode = String(formData.get("dimension_mode") || "ft_inch");

  const { error } = await supabase.from("system_settings").upsert(
    {
      id: true,
      dimension_mode: dimensionMode,
      updated_at: new Date().toISOString()
    },
    { onConflict: "id" }
  );

  if (error) redirect(`/settings?toast=${encodeURIComponent(error.message)}`);

  revalidatePath("/settings");
  revalidatePath("/slabs");
  redirect("/settings?toast=Dimension+mode+updated");
}

async function addTempleAction(formData: FormData) {
  "use server";

  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();
  const name = String(formData.get("name") || "").trim();
  const codePrefix = String(formData.get("code_prefix") || "").trim().toUpperCase();
  const displayOrder = Number(formData.get("display_order") || 100);
  const isActive = formData.get("is_active") !== "false";

  if (!name || !codePrefix) {
    redirect("/settings?toast=Temple+name+and+prefix+are+required");
  }

  const { error } = await supabase.from("temples").insert({
    name,
    code_prefix: codePrefix,
    display_order: Number.isFinite(displayOrder) ? displayOrder : 100,
    is_active: isActive
  });

  if (error) redirect(`/settings?toast=${encodeURIComponent(error.message)}`);

  revalidatePath("/settings");
  revalidatePath("/slabs");
  revalidatePath("/carving-assign");
  redirect("/settings?toast=Temple+added");
}

async function updateTempleAction(formData: FormData) {
  "use server";

  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();
  const id = String(formData.get("id") || "").trim();
  const name = String(formData.get("name") || "").trim();
  const codePrefix = String(formData.get("code_prefix") || "").trim().toUpperCase();
  const displayOrder = Number(formData.get("display_order") || 100);
  const isActive = formData.get("is_active") === "true";

  if (!id || !name || !codePrefix) {
    redirect("/settings?toast=Temple+details+are+missing");
  }

  const { error } = await supabase
    .from("temples")
    .update({
      name,
      code_prefix: codePrefix,
      display_order: Number.isFinite(displayOrder) ? displayOrder : 100,
      is_active: isActive
    })
    .eq("id", id);

  if (error) redirect(`/settings?toast=${encodeURIComponent(error.message)}`);

  revalidatePath("/settings");
  revalidatePath("/slabs");
  revalidatePath("/carving-assign");
  redirect("/settings?toast=Temple+updated");
}

export default async function SettingsPage() {
  await requireAuth(["owner"]);
  const supabase = await createServerSupabaseClient();
  const [{ data: settings }, { data: temples }] = await Promise.all([
    supabase.from("system_settings").select("dimension_mode").limit(1).single(),
    supabase.from("temples").select("id, name, code_prefix, display_order, is_active, created_at").order("display_order")
  ]);

  return (
    <>
      <section className="page-card">
        <div className="topbar" style={{ marginBottom: 12 }}>
          <div>
            <h1>Settings</h1>
            <p className="muted">Manage slab dimension entry mode and temple master data from one place.</p>
          </div>
        </div>

        <form action={updateDimensionModeAction} className="block-edit-form">
          <div className="inventory-row">
            <label className="stack">
              <span>Dimension input mode</span>
              <select defaultValue={settings?.dimension_mode || "ft_inch"} name="dimension_mode">
                <option value="ft_inch">Feet + inches</option>
                <option value="decimal_ft">Decimal feet</option>
              </select>
            </label>
          </div>
          <div className="block-edit-footer">
            <p className="muted" style={{ fontSize: 12, flex: 1 }}>
              Slab Entry will switch its input layout based on this owner-level setting.
            </p>
            <button className="secondary-button" type="submit">
              Save Setting
            </button>
          </div>
        </form>
      </section>

      <section className="page-card" style={{ marginTop: 16 }}>
        <div className="topbar" style={{ marginBottom: 12 }}>
          <div>
            <h2 style={{ margin: 0 }}>Temple Master</h2>
            <p className="muted">Temple prefixes control the generated slab code format.</p>
          </div>
          <span className="role-pill">{temples?.length ?? 0} temples</span>
        </div>

        <form action={addTempleAction} className="block-edit-form" style={{ marginBottom: 16 }}>
          <div className="inventory-row">
            <label className="stack">
              <span>Temple name</span>
              <input name="name" placeholder="Umia Mata" required />
            </label>
            <label className="stack">
              <span>Code prefix</span>
              <input maxLength={5} name="code_prefix" placeholder="UM" required />
            </label>
            <label className="stack">
              <span>Display order</span>
              <input defaultValue="100" min="1" name="display_order" type="number" />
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
              Newly added temples appear immediately in Slab Entry and temple-scoped assignment.
            </p>
            <button className="secondary-button" type="submit">
              Add Temple
            </button>
          </div>
        </form>

        <div className="block-compact-list">
          {(temples ?? []).map((temple) => (
            <details className="block-compact-item" key={temple.id}>
              <summary className="block-compact-summary">
                <span className="mini-cube" style={{ background: temple.is_active ? "#4a7c59" : "#b0a090" }} />
                <strong>{temple.name}</strong>
                <span className="role-pill">{temple.code_prefix}</span>
                <span className={`role-pill ${temple.is_active ? "" : "pending-pill"}`}>{temple.is_active ? "Active" : "Inactive"}</span>
              </summary>
              <form action={updateTempleAction} className="block-edit-form">
                <input name="id" type="hidden" value={temple.id} />
                <div className="inventory-row">
                  <label className="stack">
                    <span>Temple name</span>
                    <input defaultValue={temple.name} name="name" required />
                  </label>
                  <label className="stack">
                    <span>Code prefix</span>
                    <input defaultValue={temple.code_prefix} maxLength={5} name="code_prefix" required />
                  </label>
                  <label className="stack">
                    <span>Display order</span>
                    <input defaultValue={temple.display_order} min="1" name="display_order" type="number" />
                  </label>
                  <label className="stack">
                    <span>Status</span>
                    <select defaultValue={String(temple.is_active)} name="is_active">
                      <option value="true">Active</option>
                      <option value="false">Inactive</option>
                    </select>
                  </label>
                </div>
                <div className="block-edit-footer">
                  <p className="muted" style={{ fontSize: 12, flex: 1 }}>
                    Temple created on {new Date(temple.created_at).toLocaleDateString("en-IN")}
                  </p>
                  <button className="secondary-button" type="submit">
                    Save Temple
                  </button>
                </div>
              </form>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
