import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { SlabSizedPreview } from "@/components/stone-previews";
import { VendorPhotoUploader } from "@/components/vendor-photo-uploader";
import { requireAuth } from "@/lib/auth";
import { colorFromGroupName, daysUntil, textValue } from "@/lib/slab";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function setVendorStatusAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "vendor"]);
  const supabase = await createServerSupabaseClient();
  const slabId = textValue(formData, "slab_id");
  const nextStatus = textValue(formData, "status");

  if (!slabId || !nextStatus) {
    redirect("/carving?toast=Slab+status+update+missing");
  }

  const query = supabase.from("slabs").update({
    status: nextStatus,
    updated_by: profile.id,
    updated_at: new Date().toISOString()
  });

  if (profile.role === "vendor") {
    query.eq("assigned_vendor_id", profile.vendor_id);
  }

  const { error } = await query.eq("id", slabId);

  if (error) {
    redirect(`/carving?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/carving");
  revalidatePath("/slab-viewer");
  revalidatePath("/dashboard");
  redirect("/carving?toast=Status+updated");
}

async function requestApprovalAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "vendor"]);
  const supabase = await createServerSupabaseClient();
  const slabId = textValue(formData, "slab_id");

  if (!slabId) {
    redirect("/carving?toast=Slab+ID+missing");
  }

  const { count } = await supabase
    .from("vendor_completion_photos")
    .select("*", { count: "exact", head: true })
    .eq("slab_id", slabId);

  if (!count) {
    redirect("/carving?toast=Upload+at+least+one+image+before+requesting+approval");
  }

  const query = supabase.from("slabs").update({
    status: "completed_pending_approval",
    updated_by: profile.id,
    updated_at: new Date().toISOString()
  });

  if (profile.role === "vendor") {
    query.eq("assigned_vendor_id", profile.vendor_id);
  }

  const { error } = await query.eq("id", slabId);

  if (error) {
    redirect(`/carving?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/carving");
  revalidatePath("/approval");
  revalidatePath("/dashboard");
  redirect("/carving?toast=Approval+requested");
}

export default async function VendorWorkPage() {
  const { profile } = await requireAuth(["owner", "vendor"]);
  const supabase = await createServerSupabaseClient();

  let slabsQuery = supabase
    .from("slabs")
    .select("id, slab_code, temple_name, component, group_name, group_color, stone_type, length_decimal_ft, width_decimal_ft, thickness_decimal_ft, cubic_ft, priority, needed_by, status, assigned_vendor_name, outside_price, notes")
    .in("status", ["assigned", "in_progress", "denied_rework", "completed_pending_approval"])
    .order("needed_by", { ascending: true });

  if (profile.role === "vendor" && profile.vendor_id) {
    slabsQuery = slabsQuery.eq("assigned_vendor_id", profile.vendor_id);
  }

  const [{ data: slabs }, { data: photos }] = await Promise.all([
    slabsQuery,
    supabase.from("vendor_completion_photos").select("id, slab_id, file_url").order("uploaded_at", { ascending: false })
  ]);

  const photosBySlab = (photos ?? []).reduce<Record<string, { id: string; slab_id: string; file_url: string }[]>>((acc, photo) => {
    if (!acc[photo.slab_id]) acc[photo.slab_id] = [];
    acc[photo.slab_id].push(photo);
    return acc;
  }, {});

  type SlabRow = NonNullable<typeof slabs>[number];
  const groupedSlabs = (slabs ?? []).reduce<Record<string, SlabRow[]>>((acc, slab) => {
    const key = slab.assigned_vendor_name || "Unassigned vendor";
    if (!acc[key]) acc[key] = [];
    acc[key].push(slab);
    return acc;
  }, {});

  return (
    <section className="page-card">
      <div className="topbar" style={{ marginBottom: 0 }}>
        <div>
          <h1>Vendor Work</h1>
          <p className="muted">Assigned slabs move through working, completed, and approval request here.</p>
        </div>
        <span className="role-pill">{slabs?.length ?? 0} slabs</span>
      </div>

      {profile.role === "vendor" && profile.vendor_name ? (
        <div className="banner vendor-identity-banner" style={{ marginTop: 18 }}>
          <strong>Logged in vendor:</strong> <span className="vendor-name-emphasis">{profile.vendor_name}</span>
        </div>
      ) : null}

      {profile.role === "vendor" && !profile.vendor_id ? (
        <div className="banner" style={{ marginTop: 18 }}>
          This vendor account is not linked to a vendor record yet. Please update <code>profiles.vendor_id</code>.
        </div>
      ) : null}

      <div className="records-stack" style={{ marginTop: 18 }}>
        {Object.entries(groupedSlabs).map(([vendorName, vendorSlabs]) => (
          <section className="page-card dashboard-panel" key={vendorName}>
            {profile.role === "owner" ? (
              <div className="section-heading">
                <h2 style={{ margin: 0 }}>{vendorName}</h2>
                <p className="muted">{vendorSlabs.length} slabs currently assigned to this vendor.</p>
              </div>
            ) : null}

            <div className="records-stack" style={{ marginTop: profile.role === "owner" ? 16 : 0 }}>
              {vendorSlabs.map((slab) => {
                const accent = slab.group_color || colorFromGroupName(slab.group_name);
                const dueDays = daysUntil(slab.needed_by);
                const slabPhotos = photosBySlab[slab.id] ?? [];
                return (
                  <article className="record-card" key={slab.id}>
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
                          <p className="muted">{slab.temple_name} · {slab.component} · {slab.group_name || "No group"}</p>
                        </div>
                      </div>
                      <span className="role-pill">{slab.status.replaceAll("_", " ")}</span>
                    </div>

                    <div className="inventory-chip-row">
                      <span className="role-pill vendor-name-pill">{slab.assigned_vendor_name || "Vendor pending"}</span>
                      <span className="role-pill">{slab.priority}</span>
                      <span className="role-pill">{Number(slab.cubic_ft).toFixed(3)} cft</span>
                      {slab.outside_price ? <span className="role-pill">Price {Number(slab.outside_price).toFixed(2)}</span> : null}
                      {slab.needed_by ? <span className="role-pill">Need by {slab.needed_by}</span> : null}
                      {dueDays !== null ? <span className="role-pill">{dueDays} days left</span> : null}
                    </div>

                    <p className="muted" style={{ marginTop: 10 }}>
                      {Number(slab.length_decimal_ft).toFixed(2)} x {Number(slab.width_decimal_ft).toFixed(2)} x {Number(slab.thickness_decimal_ft).toFixed(2)} ft
                    </p>
                    {slab.notes ? <p className="muted">{slab.notes}</p> : null}

                    <div className="record-actions carving-status-actions" style={{ marginTop: 12 }}>
                      <form action={setVendorStatusAction}>
                        <input name="slab_id" type="hidden" value={slab.id} />
                        <input name="status" type="hidden" value="in_progress" />
                        <button className={slab.status === "in_progress" ? "status-segment status-segment-active" : "status-segment"} type="submit">
                          In Progress
                        </button>
                      </form>
                      <form action={setVendorStatusAction}>
                        <input name="slab_id" type="hidden" value={slab.id} />
                        <input name="status" type="hidden" value="assigned" />
                        <button className={slab.status === "assigned" ? "status-segment status-segment-active" : "status-segment"} type="submit">
                          Working Queue
                        </button>
                      </form>
                    </div>

                    <div className="stack" style={{ marginTop: 14 }}>
                      <strong style={{ fontSize: 14 }}>Completion images</strong>
                      <VendorPhotoUploader slabId={slab.id} />
                      {slabPhotos.length ? (
                        <div className="inventory-chip-row">
                          {slabPhotos.map((photo) => (
                            <a className="role-pill" href={photo.file_url} key={photo.id} rel="noreferrer" target="_blank">
                              View image
                            </a>
                          ))}
                        </div>
                      ) : (
                        <span className="muted">No images uploaded yet.</span>
                      )}
                    </div>

                    <form action={requestApprovalAction} className="record-actions" style={{ marginTop: 14 }}>
                      <input name="slab_id" type="hidden" value={slab.id} />
                      <button className="primary-button" disabled={!slabPhotos.length} type="submit">
                        Ask for Approval
                      </button>
                    </form>
                  </article>
                );
              })}
            </div>
          </section>
        ))}
      </div>
    </section>
  );
}
