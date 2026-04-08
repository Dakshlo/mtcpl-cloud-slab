import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { SlabSizedPreview } from "@/components/stone-previews";
import { requireAuth } from "@/lib/auth";
import { colorFromGroupName, daysUntil, numValue, textValue } from "@/lib/slab";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function assignSingleVendorAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "assigner"]);
  const supabase = await createServerSupabaseClient();
  const slabId = textValue(formData, "slab_id");
  const vendorId = textValue(formData, "vendor_id");
  const outsidePrice = numValue(formData, "outside_price", 0) || null;

  if (!slabId || !vendorId) {
    redirect("/carving-assign?toast=Slab+and+vendor+are+required");
  }

  const [{ data: slab, error: slabError }, { data: vendor, error: vendorError }] = await Promise.all([
    supabase.from("slabs").select("id, status, temple_id").eq("id", slabId).single(),
    supabase.from("vendors").select("id, name").eq("id", vendorId).single()
  ]);

  if (slabError || !slab) redirect(`/carving-assign?toast=${encodeURIComponent(slabError?.message || "Slab not found")}`);
  if (vendorError || !vendor) redirect(`/carving-assign?toast=${encodeURIComponent(vendorError?.message || "Vendor not found")}`);

  if (profile.role === "assigner") {
    const { data: accessRows } = await supabase
      .from("user_temple_access")
      .select("temple_id")
      .eq("user_id", profile.id)
      .eq("temple_id", slab.temple_id);

    if (!accessRows?.length) {
      redirect("/carving-assign?toast=You+cannot+assign+for+this+temple");
    }
  }

  const { error } = await supabase
    .from("slabs")
    .update({
      assigned_vendor_id: vendor.id,
      assigned_vendor_name: vendor.name,
      outside_price: outsidePrice,
      status: "assigned",
      updated_by: profile.id,
      updated_at: new Date().toISOString()
    })
    .eq("id", slabId)
    .in("status", ["ready_for_assignment", "denied_rework"]);

  if (error) {
    redirect(`/carving-assign?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/carving-assign");
  revalidatePath("/carving");
  revalidatePath("/slab-viewer");
  revalidatePath("/dashboard");
  redirect("/carving-assign?toast=Vendor+assigned");
}

async function assignTempleBatchAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "assigner"]);
  const supabase = await createServerSupabaseClient();
  const templeId = textValue(formData, "temple_id");
  const vendorId = textValue(formData, "vendor_id");

  if (!templeId || !vendorId) {
    redirect("/carving-assign?toast=Temple+and+vendor+are+required");
  }

  if (profile.role === "assigner") {
    const { data: accessRows } = await supabase
      .from("user_temple_access")
      .select("temple_id")
      .eq("user_id", profile.id)
      .eq("temple_id", templeId);

    if (!accessRows?.length) {
      redirect("/carving-assign?toast=You+cannot+assign+for+this+temple");
    }
  }

  const { data: vendor, error: vendorError } = await supabase.from("vendors").select("id, name").eq("id", vendorId).single();
  if (vendorError || !vendor) redirect(`/carving-assign?toast=${encodeURIComponent(vendorError?.message || "Vendor not found")}`);

  const { error } = await supabase
    .from("slabs")
    .update({
      assigned_vendor_id: vendor.id,
      assigned_vendor_name: vendor.name,
      status: "assigned",
      updated_by: profile.id,
      updated_at: new Date().toISOString()
    })
    .eq("temple_id", templeId)
    .in("status", ["ready_for_assignment", "denied_rework"]);

  if (error) {
    redirect(`/carving-assign?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/carving-assign");
  revalidatePath("/carving");
  revalidatePath("/slab-viewer");
  revalidatePath("/dashboard");
  redirect("/carving-assign?toast=Temple+batch+assigned");
}

export default async function AssignVendorPage() {
  const { profile } = await requireAuth(["owner", "assigner"]);
  const supabase = await createServerSupabaseClient();
  let allowedTempleIds: string[] | null = null;

  if (profile.role === "assigner") {
    const { data: accessRows } = await supabase.from("user_temple_access").select("temple_id").eq("user_id", profile.id);
    allowedTempleIds = (accessRows ?? []).map((row) => row.temple_id);
  }

  const slabsQuery = supabase
    .from("slabs")
    .select("id, slab_code, temple_id, temple_name, component, group_name, group_color, stone_type, length_decimal_ft, width_decimal_ft, thickness_decimal_ft, cubic_ft, priority, needed_by, outside_price, status")
    .in("status", ["ready_for_assignment", "denied_rework"])
    .order("temple_name")
    .order("needed_by", { ascending: true });

  if (allowedTempleIds && allowedTempleIds.length) {
    slabsQuery.in("temple_id", allowedTempleIds);
  }

  if (allowedTempleIds && !allowedTempleIds.length) {
    return (
      <section className="page-card">
        <h1>Assign Vendor</h1>
        <div className="banner" style={{ marginTop: 18 }}>
          This assigner account does not have temple access yet. Owner needs to configure temple access in Users.
        </div>
      </section>
    );
  }

  const [{ data: slabs }, { data: vendors }, { data: temples }] = await Promise.all([
    slabsQuery,
    supabase.from("vendors").select("id, name, vendor_type").eq("is_active", true).order("name"),
    supabase.from("temples").select("id, name").eq("is_active", true).order("display_order")
  ]);

  return (
    <>
      <section className="page-card dashboard-hero">
        <div className="dashboard-hero-copy">
          <div className="dashboard-chip">Temple-wise Assignment</div>
          <h1>Assign Vendor</h1>
          <p className="muted">Assign ready slabs to the right vendor temple by temple. Temple-restricted assigners only see allowed temples.</p>
        </div>

        <form action={assignTempleBatchAction} className="dashboard-export-form">
          <label className="stack">
            <span>Temple batch</span>
            <select defaultValue="" name="temple_id" required>
              <option value="">Select temple</option>
              {(temples ?? []).map((temple) => (
                <option key={temple.id} value={temple.id}>
                  {temple.name}
                </option>
              ))}
            </select>
          </label>
          <label className="stack">
            <span>Vendor</span>
            <select defaultValue="" name="vendor_id" required>
              <option value="">Select vendor</option>
              {(vendors ?? []).map((vendor) => (
                <option key={vendor.id} value={vendor.id}>
                  {vendor.name} ({vendor.vendor_type})
                </option>
              ))}
            </select>
          </label>
          <div className="record-actions" style={{ alignItems: "end" }}>
            <button className="secondary-button" type="submit">
              Assign All Ready Slabs for Temple
            </button>
          </div>
        </form>
      </section>

      <div className="records-stack" style={{ marginTop: 16 }}>
        {(slabs ?? []).map((slab) => {
          const accent = slab.group_color || colorFromGroupName(slab.group_name);
          const dueDays = daysUntil(slab.needed_by);
          return (
            <form action={assignSingleVendorAction} className="record-card" key={slab.id}>
              <input name="slab_id" type="hidden" value={slab.id} />

              <div className="record-head">
                <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <SlabSizedPreview
                    accent={accent}
                    lengthFt={Number(slab.length_decimal_ft)}
                    stone={slab.stone_type}
                    thicknessFt={Number(slab.thickness_decimal_ft)}
                    widthFt={Number(slab.width_decimal_ft)}
                  />
                  <div>
                    <strong>{slab.slab_code}</strong>
                    <p className="muted">
                      {slab.temple_name} · {slab.component} · {slab.group_name || "No group"}
                    </p>
                  </div>
                </div>
                <span className="role-pill">{slab.status.replaceAll("_", " ")}</span>
              </div>

              <div className="inventory-chip-row">
                <span className="role-pill">{slab.priority}</span>
                <span className="role-pill">{Number(slab.cubic_ft).toFixed(3)} cft</span>
                <span className="role-pill">
                  {Number(slab.length_decimal_ft).toFixed(2)} x {Number(slab.width_decimal_ft).toFixed(2)} x {Number(slab.thickness_decimal_ft).toFixed(2)} ft
                </span>
                {slab.needed_by ? <span className="role-pill">Need by {slab.needed_by}</span> : null}
                {dueDays !== null ? <span className="role-pill">{dueDays} day{dueDays === 1 ? "" : "s"} left</span> : null}
              </div>

              <div className="inventory-row" style={{ marginTop: 14 }}>
                <label className="stack">
                  <span>Vendor</span>
                  <select defaultValue="" name="vendor_id" required>
                    <option value="">Select vendor</option>
                    {(vendors ?? []).map((vendor) => (
                      <option key={vendor.id} value={vendor.id}>
                        {vendor.name} ({vendor.vendor_type})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="stack">
                  <span>Outside price</span>
                  <input defaultValue={slab.outside_price || ""} min="0" name="outside_price" placeholder="Optional" step="0.01" type="number" />
                </label>
              </div>

              <div className="record-actions" style={{ marginTop: 14 }}>
                <button className="primary-button" type="submit">
                  Assign Vendor
                </button>
              </div>
            </form>
          );
        })}
      </div>

      {!(slabs ?? []).length ? (
        <div className="page-card" style={{ marginTop: 16 }}>
          <div className="banner">No slabs are currently ready for assignment.</div>
        </div>
      ) : null}
    </>
  );
}
