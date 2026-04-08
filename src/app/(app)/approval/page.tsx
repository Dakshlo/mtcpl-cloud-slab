import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { SlabSizedPreview } from "@/components/stone-previews";
import { requireAuth } from "@/lib/auth";
import { colorFromGroupName, textValue } from "@/lib/slab";
import { createServerSupabaseClient } from "@/lib/supabase/server";

async function reviewSlabAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "office"]);
  const supabase = await createServerSupabaseClient();
  const slabId = textValue(formData, "slab_id");
  const decision = textValue(formData, "decision");
  const reviewNote = textValue(formData, "review_note") || null;

  if (!slabId || !decision) {
    redirect("/approval?toast=Approval+request+is+incomplete");
  }

  const nextStatus = decision === "approved" ? "approved_ready_to_ship" : "denied_rework";
  const { error: reviewError } = await supabase.from("approval_reviews").insert({
    slab_id: slabId,
    decision,
    review_note: reviewNote,
    reviewed_by: profile.id
  });

  if (reviewError) {
    redirect(`/approval?toast=${encodeURIComponent(reviewError.message)}`);
  }

  const { error: slabError } = await supabase
    .from("slabs")
    .update({
      status: nextStatus,
      updated_by: profile.id,
      updated_at: new Date().toISOString()
    })
    .eq("id", slabId);

  if (slabError) {
    redirect(`/approval?toast=${encodeURIComponent(slabError.message)}`);
  }

  revalidatePath("/approval");
  revalidatePath("/carving");
  revalidatePath("/dispatch");
  revalidatePath("/slab-viewer");
  revalidatePath("/dashboard");
  redirect(`/approval?toast=${encodeURIComponent(`Slab ${decision}`)}`);
}

export default async function ApprovalPage() {
  await requireAuth(["owner", "office"]);
  const supabase = await createServerSupabaseClient();
  const [{ data: slabs }, { data: photos }] = await Promise.all([
    supabase
      .from("slabs")
      .select("id, slab_code, temple_name, component, group_name, group_color, stone_type, length_decimal_ft, width_decimal_ft, thickness_decimal_ft, cubic_ft, priority, needed_by, assigned_vendor_name, notes")
      .eq("status", "completed_pending_approval")
      .order("updated_at", { ascending: false }),
    supabase.from("vendor_completion_photos").select("id, slab_id, file_url").order("uploaded_at", { ascending: false })
  ]);

  const photosBySlab = (photos ?? []).reduce<Record<string, { id: string; slab_id: string; file_url: string }[]>>((acc, photo) => {
    if (!acc[photo.slab_id]) acc[photo.slab_id] = [];
    acc[photo.slab_id].push(photo);
    return acc;
  }, {});

  return (
    <section className="page-card">
      <div className="topbar" style={{ marginBottom: 0 }}>
        <div>
          <h1>Approval Portal</h1>
          <p className="muted">Review completion images, approve slabs for shipping, or deny them for rework.</p>
        </div>
        <span className="role-pill">{slabs?.length ?? 0} pending approvals</span>
      </div>

      <div className="records-stack" style={{ marginTop: 18 }}>
        {(slabs ?? []).map((slab) => {
          const slabPhotos = photosBySlab[slab.id] ?? [];
          const accent = slab.group_color || colorFromGroupName(slab.group_name);
          return (
            <form action={reviewSlabAction} className="record-card" key={slab.id}>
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

              {slab.notes ? <p className="muted" style={{ marginTop: 10 }}>{slab.notes}</p> : null}

              <div className="inventory-chip-row" style={{ marginTop: 12 }}>
                {slabPhotos.map((photo) => (
                  <a className="role-pill" href={photo.file_url} key={photo.id} rel="noreferrer" target="_blank">
                    Open image
                  </a>
                ))}
              </div>

              <label className="stack" style={{ marginTop: 14 }}>
                <span>Review note</span>
                <textarea name="review_note" placeholder="Approved for dispatch / denied due to carving mismatch..." />
              </label>

              <div className="record-actions" style={{ marginTop: 14 }}>
                <button className="secondary-button" name="decision" type="submit" value="denied">
                  Deny and Return to Vendor
                </button>
                <button className="primary-button" name="decision" type="submit" value="approved">
                  Approve and Send to Dispatch
                </button>
              </div>
            </form>
          );
        })}
      </div>

      {!(slabs ?? []).length ? (
        <div className="banner" style={{ marginTop: 18 }}>
          No slabs are waiting for approval right now.
        </div>
      ) : null}
    </section>
  );
}
