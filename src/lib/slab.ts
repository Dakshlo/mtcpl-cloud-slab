import type { SlabStatus } from "@/lib/types";

export const STONE_TYPES = ["Pinkstone", "Makrana"] as const;
export const PRIORITY_OPTIONS = ["Critical", "High", "Medium", "Low"] as const;
export const DIMENSION_MODES = ["ft_inch", "decimal_ft"] as const;
export const VENDOR_TYPES = ["CNC", "Manual"] as const;
export const SLAB_STATUS_LABELS: Record<SlabStatus, string> = {
  entered: "Entered",
  ready_for_assignment: "Ready for Assignment",
  assigned: "Assigned",
  in_progress: "In Progress",
  completed_pending_approval: "Pending Approval",
  approved_ready_to_ship: "Ready to Ship",
  denied_rework: "Denied / Rework",
  dispatched: "Dispatched"
};

export function toDecimalFeet(feet: number, inches: number) {
  return Number((Number(feet || 0) + Number(inches || 0) / 12).toFixed(2));
}

export function cubicFeet(lengthFt: number, widthFt: number, thicknessFt: number) {
  return Number((Number(lengthFt || 0) * Number(widthFt || 0) * Number(thicknessFt || 0)).toFixed(3));
}

export function textValue(formData: FormData, key: string) {
  const raw = formData.get(key);
  return typeof raw === "string" ? raw.trim() : "";
}

export function numValue(formData: FormData, key: string, fallback = 0) {
  const raw = Number(formData.get(key));
  return Number.isFinite(raw) ? raw : fallback;
}

export function makeTempleSlabCode(prefix: string, next: number) {
  return `${String(prefix || "SLB").toUpperCase()}-S${String(next).padStart(4, "0")}`;
}

export function nextTempleSequence(existingCodes: string[], prefix: string, start = 3000) {
  const safePrefix = `${String(prefix || "SLB").toUpperCase()}-S`;
  return existingCodes.reduce((highest, code) => {
    if (!String(code).startsWith(safePrefix)) return highest;
    const match = String(code).match(/(\d+)$/);
    if (!match) return highest;
    return Math.max(highest, Number(match[1]));
  }, start) + 1;
}

export function colorFromGroupName(groupName?: string | null) {
  if (!groupName) return "#d9c5a5";
  let total = 0;
  for (let index = 0; index < groupName.length; index += 1) {
    total += groupName.charCodeAt(index);
  }
  const palette = ["#c09282", "#7e9f7c", "#7f77dd", "#d08557", "#6c90c8", "#aa7d9f", "#8a7458"];
  return palette[total % palette.length];
}

export function daysUntil(dateString?: string | null) {
  if (!dateString) return null;
  const target = new Date(dateString);
  if (Number.isNaN(target.getTime())) return null;
  const diff = target.getTime() - Date.now();
  return Math.ceil(diff / (24 * 60 * 60 * 1000));
}
