import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { SlabSizedPreview } from "@/components/stone-previews";
import { requireAuth } from "@/lib/auth";
import { colorFromGroupName, textValue } from "@/lib/slab";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function dispatchSlabAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "dispatch"]);
  const supabase = await createServerSupabaseClient();
  const slabId = textValue(formData, "slab_id");
  const truckNo = textValue(formData, "truck_no") || null;
  const siteName = textValue(formData, "site_name") || null;
  const dispatchNote = textValue(formData, "dispatch_note") || null;

  if (!slabId) {
    redirect("/dispatch?toast=Slab+ID+missing");
  }

  const { error: recordError } = await supabase.from("dispatch_records").upsert(
    {
      slab_id: slabId,
      truck_no: truckNo,
      site_name: siteName,
      dispatch_note: dispatchNote,
      dispatched_by: profile.id,
      loaded_at: new Date().toISOString()
    },
    { onConflict: "slab_id" }
  );

  if (recordError) {
    redirect(`/dispatch?toast=${encodeURIComponent(recordError.message)}`);
  }

  const { error: slabError } = await supabase
    .from("slabs")
    .update({
      status: "dispatched",
      updated_by: profile.id,
      updated_at: new Date().toISOString()
    })
    .eq("id", slabId);

  if (slabError) {
    redirect(`/dispatch?toast=${encodeURIComponent(slabError.message)}`);
  }

  revalidatePath("/dispatch");
  revalidatePath("/slab-viewer");
  revalidatePath("/dashboard");
  redirect("/dispatch?toast=Slab+dispatched");
}

export default async function DispatchPage() {
  await requireAuth(["owner", "dispatch"]);
  const supabase = await createServerSupabaseClient();
  const { data: slabs, error } = await supabase
    .from("slabs")
    .select("id, slab_code, temple_name, component, group_name, group_color, stone_type, length_decimal_ft, width_decimal_ft, thickness_decimal_ft, cubic_ft, priority, needed_by, assigned_vendor_name")
    .eq("status", "approved_ready_to_ship")
    .order("needed_by", { ascending: true });

  if (error) throw new Error(error.message);

  return (
    <section className="page-card">
      <div className="topbar" style={{ marginBottom: 0 }}>
        <div>
          <h1>Dispatch Station</h1>
          <p className="muted">Finalize transport details for slabs that are approved and ready to move to site.</p>
        </div>
        <span className="role-pill">{slabs?.length ?? 0} ready to ship</span>
      </div>

      <div className="records-stack" style={{ marginTop: 18 }}>
        {(slabs ?? []).map((slab) => (
          <form action={dispatchSlabAction} className="record-card" key={slab.id}>
            <input name="slab_id" type="hidden" value={slab.id} />

            <div className="record-head">
              <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                <SlabSizedPreview
                  accent={slab.group_color || colorFromGroupName(slab.group_name)}
                  lengthFt={Number(slab.length_decimal_ft)}
                  stone={slab.stone_type}
                  thicknessFt={Number(slab.thickness_decimal_ft)}
                  widthFt={Number(slab.width_decimal_ft)}
                />
                <div>
                  <strong>{slab.slab_code}</strong>
                  <p className="muted">{slab.temple_name} · {slab.component} · Vendor {slab.assigned_vendor_name || "-"}</p>
                </div>
              </div>
              <span className="role-pill">{slab.priority}</span>
            </div>

            <div className="inventory-chip-row">
              <span className="role-pill">{slab.group_name || "No group"}</span>
              <span className="role-pill">{Number(slab.cubic_ft).toFixed(3)} cft</span>
              {slab.needed_by ? <span className="role-pill">Need by {slab.needed_by}</span> : null}
            </div>

            <div className="inventory-row" style={{ marginTop: 14 }}>
              <label className="stack">
                <span>Truck no.</span>
                <input name="truck_no" placeholder="RJ14 XX 1234" />
              </label>

              <label className="stack">
                <span>Site name</span>
                <input name="site_name" placeholder={slab.temple_name} />
              </label>
            </div>

            <label className="stack" style={{ marginTop: 12 }}>
              <span>Dispatch note</span>
              <textarea name="dispatch_note" placeholder="Loading detail, route note, challan, contact..." />
            </label>

            <div className="record-actions" style={{ marginTop: 14 }}>
              <button className="primary-button" type="submit">
                Mark Dispatched
              </button>
            </div>
          </form>
        ))}
      </div>

      {!(slabs ?? []).length ? (
        <div className="banner" style={{ marginTop: 18 }}>
          No approved slabs are waiting for dispatch right now.
        </div>
      ) : null}
    </section>
  );
}
