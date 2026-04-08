import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { SlabSizedPreview } from "@/components/stone-previews";
import { requireAuth } from "@/lib/auth";
import { colorFromGroupName, cubicFeet, DIMENSION_MODES, makeTempleSlabCode, nextTempleSequence, numValue, PRIORITY_OPTIONS, textValue, toDecimalFeet } from "@/lib/slab";
import { createServerSupabaseClient } from "@/lib/supabase/server";

function splitDecimalFeet(value: number) {
  const safe = Math.max(Number(value || 0), 0);
  const feet = Math.floor(safe);
  const inches = Number(((safe - feet) * 12).toFixed(2));
  return { feet, inches };
}

function slabValuesFromForm(formData: FormData, mode: string) {
  if (mode === "decimal_ft") {
    const lengthDecimal = numValue(formData, "length_decimal_ft", 0);
    const widthDecimal = numValue(formData, "width_decimal_ft", 0);
    const thicknessDecimal = numValue(formData, "thickness_decimal_ft", 0);
    const lengthParts = splitDecimalFeet(lengthDecimal);
    const widthParts = splitDecimalFeet(widthDecimal);
    const thicknessParts = splitDecimalFeet(thicknessDecimal);
    return {
      length_ft: lengthParts.feet,
      length_in: lengthParts.inches,
      width_ft: widthParts.feet,
      width_in: widthParts.inches,
      thickness_ft: thicknessParts.feet,
      thickness_in: thicknessParts.inches,
      length_decimal_ft: Number(lengthDecimal.toFixed(2)),
      width_decimal_ft: Number(widthDecimal.toFixed(2)),
      thickness_decimal_ft: Number(thicknessDecimal.toFixed(2))
    };
  }

  const lengthFt = numValue(formData, "length_ft", 0);
  const lengthIn = numValue(formData, "length_in", 0);
  const widthFt = numValue(formData, "width_ft", 0);
  const widthIn = numValue(formData, "width_in", 0);
  const thicknessFt = numValue(formData, "thickness_ft", 0);
  const thicknessIn = numValue(formData, "thickness_in", 0);

  return {
    length_ft: Math.round(lengthFt),
    length_in: Number(lengthIn.toFixed(2)),
    width_ft: Math.round(widthFt),
    width_in: Number(widthIn.toFixed(2)),
    thickness_ft: Math.round(thicknessFt),
    thickness_in: Number(thicknessIn.toFixed(2)),
    length_decimal_ft: toDecimalFeet(lengthFt, lengthIn),
    width_decimal_ft: toDecimalFeet(widthFt, widthIn),
    thickness_decimal_ft: toDecimalFeet(thicknessFt, thicknessIn)
  };
}

function neededDateFromDays(daysText: string) {
  const days = Number(daysText);
  if (!Number.isFinite(days) || days <= 0) return null;
  const target = new Date();
  target.setHours(0, 0, 0, 0);
  target.setDate(target.getDate() + Math.round(days));
  return target.toISOString().slice(0, 10);
}

function daysUntilLabel(value: string | null) {
  if (!value) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(value);
  target.setHours(0, 0, 0, 0);
  const diff = Math.round((target.getTime() - today.getTime()) / 86400000);
  if (diff <= 0) return "Needed now";
  if (diff === 30) return "Needed in 1 month";
  if (diff % 30 === 0) return `Needed in ${diff / 30} months`;
  if (diff === 1) return "Needed in 1 day";
  return `Needed in ${diff} days`;
}

async function addSlabAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "office"]);
  const supabase = await createServerSupabaseClient();

  const templeId = textValue(formData, "temple_id");
  const mode = textValue(formData, "dimension_mode") || DIMENSION_MODES[0];
  const groupName = textValue(formData, "group_name");
  const component = textValue(formData, "component");
  const neededBy = neededDateFromDays(textValue(formData, "needed_in_days"));
  const notes = textValue(formData, "notes") || null;
  const priority = textValue(formData, "priority") || "Medium";
  const stoneType = textValue(formData, "stone_type") || "Pinkstone";

  if (!templeId || !component) {
    redirect("/slabs?toast=Temple+and+component+are+required");
  }

  const [{ data: temple, error: templeError }, { data: rows, error: rowsError }] = await Promise.all([
    supabase.from("temples").select("id, name, code_prefix").eq("id", templeId).single(),
    supabase.from("slabs").select("slab_code").eq("temple_id", templeId)
  ]);

  if (templeError || !temple) {
    redirect(`/slabs?toast=${encodeURIComponent(templeError?.message || "Temple not found")}`);
  }

  if (rowsError) {
    redirect(`/slabs?toast=${encodeURIComponent(rowsError.message)}`);
  }

  const nextSequence = nextTempleSequence(
    (rows ?? []).map((row) => row.slab_code),
    temple.code_prefix
  );
  const slabCode = makeTempleSlabCode(temple.code_prefix, nextSequence);
  const dimensions = slabValuesFromForm(formData, mode);
  const volume = cubicFeet(
    dimensions.length_decimal_ft,
    dimensions.width_decimal_ft,
    dimensions.thickness_decimal_ft
  );

  const { error } = await supabase.from("slabs").insert({
    slab_code: slabCode,
    temple_id: temple.id,
    temple_name: temple.name,
    component,
    group_name: groupName || null,
    group_color: colorFromGroupName(groupName),
    stone_type: stoneType,
    ...dimensions,
    cubic_ft: volume,
    priority,
    needed_by: neededBy,
    notes,
    status: "entered",
    created_by: profile.id,
    updated_by: profile.id
  });

  if (error) {
    redirect(`/slabs?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/slabs");
  revalidatePath("/slab-viewer");
  revalidatePath("/dashboard");
  redirect(`/slabs?toast=${encodeURIComponent(`Slab ${slabCode} added`)}`);
}

async function moveToReadyAction(formData: FormData) {
  "use server";

  const { profile } = await requireAuth(["owner", "office"]);
  const supabase = await createServerSupabaseClient();
  const slabId = textValue(formData, "slab_id");

  if (!slabId) {
    redirect("/slabs?toast=Slab+ID+missing");
  }

  const { error } = await supabase
    .from("slabs")
    .update({
      status: "ready_for_assignment",
      updated_by: profile.id,
      updated_at: new Date().toISOString()
    })
    .eq("id", slabId)
    .eq("status", "entered");

  if (error) {
    redirect(`/slabs?toast=${encodeURIComponent(error.message)}`);
  }

  revalidatePath("/slabs");
  revalidatePath("/slab-viewer");
  revalidatePath("/carving-assign");
  redirect("/slabs?toast=Slab+marked+ready+for+assignment");
}

export default async function SlabEntryPage() {
  await requireAuth(["owner", "office"]);

  const supabase = await createServerSupabaseClient();
  const [{ data: settings }, { data: temples }, { data: slabs, error }] = await Promise.all([
    supabase.from("system_settings").select("dimension_mode").limit(1).single(),
    supabase.from("temples").select("id, name, code_prefix").eq("is_active", true).order("display_order"),
    supabase
      .from("slabs")
      .select("id, slab_code, temple_name, component, group_name, group_color, stone_type, length_decimal_ft, width_decimal_ft, thickness_decimal_ft, cubic_ft, priority, needed_by, status, created_at")
      .order("created_at", { ascending: false })
      .limit(24)
  ]);

  if (error) {
    throw new Error(error.message);
  }

  const dimensionMode = settings?.dimension_mode || "ft_inch";
  const slabList = slabs ?? [];
  const enteredCount = slabList.filter((slab) => slab.status === "entered").length;
  const readyCount = slabList.filter((slab) => slab.status === "ready_for_assignment").length;

  return (
    <>
      <section className="page-card inventory-hero inventory-hero-slabs">
        <div className="inventory-hero-copy">
          <div className="dashboard-chip">Slab Intake Studio</div>
          <h1>Slab Entry</h1>
          <p className="muted">
            Enter slab demand, temple, component, grouped layers, and timeline. Codes are generated temple-wise automatically.
          </p>
          <div className="inventory-chip-row">
            <span className="role-pill">{temples?.length ?? 0} active temples</span>
            <span className="role-pill">{enteredCount} entered</span>
            <span className="role-pill">{readyCount} ready for assignment</span>
          </div>
        </div>

        <div className="inventory-hero-panel">
          <div className="inventory-hero-art">
            <SlabSizedPreview stone="Pinkstone" lengthFt={3.5} thicknessFt={0.5} widthFt={2} />
            <div>
              <strong>Default stone: Pinkstone</strong>
              <p className="muted">Dimension mode is currently set to {dimensionMode === "ft_inch" ? "Feet + inches" : "Decimal feet"} in Settings.</p>
            </div>
          </div>
        </div>
      </section>

      <section className="page-card" style={{ marginTop: 16 }}>
        <div className="section-heading">
          <h2 style={{ margin: 0 }}>Create Slab Requirement</h2>
          <p className="muted">Every slab starts as entered, then the office can mark it ready once it is physically cut and coded.</p>
        </div>

        <form action={addSlabAction} className="block-edit-form slab-entry-form" style={{ marginTop: 18 }}>
          <input name="dimension_mode" type="hidden" value={dimensionMode} />

          <div className="slab-entry-grid slab-entry-grid-three">
            <label className="stack">
              <span>Temple</span>
              <select defaultValue="" name="temple_id" required>
                <option value="">Select temple</option>
                {(temples ?? []).map((temple) => (
                  <option key={temple.id} value={temple.id}>
                    {temple.name} ({temple.code_prefix})
                  </option>
                ))}
              </select>
            </label>

            <label className="stack">
              <span>Stone type</span>
              <select defaultValue="Pinkstone" name="stone_type">
                <option value="Pinkstone">Pinkstone</option>
                <option value="Makrana">Makrana</option>
              </select>
            </label>

            <label className="stack">
              <span>Priority</span>
              <select defaultValue="Medium" name="priority">
                {PRIORITY_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="slab-entry-grid slab-entry-grid-three">
            <label className="stack">
              <span>Component</span>
              <input name="component" placeholder="Temple step, lotus border, pillar face..." required />
            </label>

            <label className="stack">
              <span>Group / layer</span>
              <input name="group_name" placeholder="Ram Mandir Layer A / Border Set 1" />
            </label>

            <label className="stack">
              <span>Needed in (days)</span>
              <input defaultValue="28" min="1" name="needed_in_days" placeholder="28" type="number" />
            </label>
          </div>

          {dimensionMode === "decimal_ft" ? (
            <div className="slab-entry-grid slab-entry-grid-three">
              <label className="stack">
                <span>Length (decimal ft)</span>
                <input min="0" name="length_decimal_ft" step="0.01" type="number" />
              </label>
              <label className="stack">
                <span>Width (decimal ft)</span>
                <input min="0" name="width_decimal_ft" step="0.01" type="number" />
              </label>
              <label className="stack">
                <span>Thickness (decimal ft)</span>
                <input min="0" name="thickness_decimal_ft" step="0.01" type="number" />
              </label>
            </div>
          ) : (
            <div className="slab-entry-grid slab-entry-grid-three">
              <label className="stack">
                <span>Length</span>
                <div className="slab-dimension-split">
                  <input min="0" name="length_ft" placeholder="ft" step="1" type="number" />
                  <input min="0" name="length_in" placeholder="in" step="0.5" type="number" />
                </div>
              </label>
              <label className="stack">
                <span>Width</span>
                <div className="slab-dimension-split">
                  <input min="0" name="width_ft" placeholder="ft" step="1" type="number" />
                  <input min="0" name="width_in" placeholder="in" step="0.5" type="number" />
                </div>
              </label>
              <label className="stack">
                <span>Thickness</span>
                <div className="slab-dimension-split">
                  <input min="0" name="thickness_ft" placeholder="ft" step="1" type="number" />
                  <input min="0" name="thickness_in" placeholder="in" step="0.25" type="number" />
                </div>
              </label>
            </div>
          )}

          <label className="stack" style={{ marginTop: 8 }}>
            <span>Notes</span>
            <textarea name="notes" placeholder="Site notes, drawing reference, or installation detail" />
          </label>

          <div className="block-edit-footer">
            <p className="muted" style={{ fontSize: 12, flex: 1 }}>
              Temple-prefixed slab code will be generated automatically when you submit.
            </p>
            <button className="primary-button" type="submit">
              Create Slab
            </button>
          </div>
        </form>
      </section>

      <section className="page-card" style={{ marginTop: 16 }}>
        <div className="section-heading">
          <h2 style={{ margin: 0 }}>Recent Slab Intake</h2>
          <p className="muted">Office can review recent entries here and promote entered slabs to the assignment queue.</p>
        </div>

        <div className="records-stack" style={{ marginTop: 18 }}>
          {slabList.map((slab) => (
            <article className="record-card" key={slab.id}>
              <div className="record-head">
                <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
                  <SlabSizedPreview
                    accent={slab.group_color}
                    lengthFt={Number(slab.length_decimal_ft)}
                    stone={slab.stone_type}
                    thicknessFt={Number(slab.thickness_decimal_ft)}
                    widthFt={Number(slab.width_decimal_ft)}
                  />
                  <div>
                    <strong>{slab.slab_code}</strong>
                    <p className="muted">
                      {slab.temple_name} · {slab.component} · {slab.priority}
                    </p>
                  </div>
                </div>
                <span className="role-pill">{slab.status.replaceAll("_", " ")}</span>
              </div>

              <div className="inventory-chip-row">
                <span className="role-pill">{slab.group_name || "No group"}</span>
                <span className="role-pill">{slab.stone_type}</span>
                <span className="role-pill">
                  {Number(slab.length_decimal_ft).toFixed(2)} x {Number(slab.width_decimal_ft).toFixed(2)} x {Number(slab.thickness_decimal_ft).toFixed(2)} ft
                </span>
                <span className="role-pill">{Number(slab.cubic_ft).toFixed(3)} cft</span>
                {slab.needed_by ? <span className="role-pill">{daysUntilLabel(slab.needed_by)}</span> : null}
              </div>

              {slab.status === "entered" ? (
                <form action={moveToReadyAction} className="record-actions" style={{ marginTop: 14 }}>
                  <input name="slab_id" type="hidden" value={slab.id} />
                  <button className="secondary-button" type="submit">
                    Mark Ready for Assignment
                  </button>
                </form>
              ) : null}
            </article>
          ))}
        </div>
      </section>
    </>
  );
}
