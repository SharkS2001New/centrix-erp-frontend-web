"use client";

import { useMemo, useState } from "react";
import { DEFAULT_STYLE_SIZE_OPTIONS } from "@/lib/catalog-mode";
import { Field, inputClassName } from "@/components/catalog/catalog-shared";

function declaredOrganizationId(entry) {
  if (!entry || typeof entry !== "object") return null;
  return entry.organization_id ?? entry.organization?.id ?? null;
}

function matchesOrganization(declared, organizationId) {
  if (organizationId == null || organizationId === "") return true;
  if (declared == null || declared === "") return true;
  return String(declared) === String(organizationId);
}

function styleSizeLabel(entry, organizationId) {
  if (typeof entry === "string" || typeof entry === "number") return String(entry).trim();
  if (entry && typeof entry === "object") {
    if (!matchesOrganization(declaredOrganizationId(entry), organizationId)) return "";
    return String(entry.size_label ?? entry.label ?? "").trim();
  }
  return "";
}

/**
 * Size labels from the style-options payload.
 * Only label text is kept. A payload that names another organization yields nothing
 * so that catalogue's custom sizes are not shown as chips.
 */
export function sizeLabelsFromStyleOptions(optionData, organizationId) {
  const data =
    optionData && typeof optionData === "object" && !Array.isArray(optionData) ? optionData : {};
  if (!matchesOrganization(declaredOrganizationId(data), organizationId)) return [];
  const preferred = Array.isArray(data.sizes) && data.sizes.length > 0 ? data.sizes : null;
  const raw = preferred ?? (Array.isArray(data.default_sizes) ? data.default_sizes : []);
  return [...new Set(raw.map((entry) => styleSizeLabel(entry, organizationId)).filter(Boolean))];
}

/** Prefer org catalogue sizes; fall back to hardcoded defaults. */
export function resolveStyleSizeChipOptions(sizeOptions) {
  const source =
    Array.isArray(sizeOptions) && sizeOptions.length > 0
      ? sizeOptions
      : DEFAULT_STYLE_SIZE_OPTIONS;
  return [...new Set(source.map((s) => String(s).trim()).filter(Boolean))];
}

/**
 * Shared size chips + custom size entry for style & size catalogue create/edit.
 */
export function StyleSizeFields({
  sizes = [],
  onChange,
  styleCode = "",
  onStyleCodeChange,
  idPrefix = "style-size",
  sizeOptions = null,
  onCustomSizeAdded = null,
}) {
  const [customSize, setCustomSize] = useState("");
  const chipOptions = useMemo(() => resolveStyleSizeChipOptions(sizeOptions), [sizeOptions]);
  const selected = useMemo(() => new Set((sizes || []).map((s) => String(s))), [sizes]);

  function toggle(size) {
    const next = new Set(selected);
    if (next.has(size)) next.delete(size);
    else next.add(size);
    onChange?.([...next].sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b))));
  }

  async function addCustom(event) {
    event.preventDefault();
    const label = String(customSize || "").trim();
    if (!label) return;
    if (!selected.has(label)) {
      onChange?.([...selected, label].sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b))));
    }
    setCustomSize("");
    if (typeof onCustomSizeAdded === "function") {
      try {
        await onCustomSizeAdded(label);
      } catch {
        // Best-effort: style form still keeps the local chip.
      }
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Sizes</h3>
        <p className="mt-1 text-xs text-slate-500">
          One product name and price. Each size becomes its own stock SKU (e.g. FLEECE-24).
        </p>
      </div>
      {onStyleCodeChange ? (
        <Field label="Style code (optional)">
          <input
            id={`${idPrefix}-style-code`}
            className={inputClassName()}
            value={styleCode}
            onChange={(e) => onStyleCodeChange(e.target.value.toUpperCase())}
            placeholder="Auto from name"
          />
        </Field>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {chipOptions.map((size) => {
          const active = selected.has(size);
          return (
            <button
              key={size}
              type="button"
              className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                active
                  ? "border-[#185FA5] bg-[#185FA5] text-white"
                  : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
              }`}
              onClick={() => toggle(size)}
            >
              {size}
            </button>
          );
        })}
        {[...selected]
          .filter((size) => !chipOptions.includes(size))
          .map((size) => (
            <button
              key={size}
              type="button"
              className="rounded-lg border border-[#185FA5] bg-[#185FA5] px-3 py-1.5 text-sm font-medium text-white"
              onClick={() => toggle(size)}
            >
              {size} ×
            </button>
          ))}
      </div>
      <form className="flex flex-wrap gap-2" onSubmit={addCustom}>
        <input
          className={`${inputClassName()} max-w-[10rem]`}
          value={customSize}
          onChange={(e) => setCustomSize(e.target.value)}
          placeholder="Custom size"
          aria-label="Custom size"
        />
        <button type="submit" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700">
          Add size
        </button>
      </form>
      <p className="text-xs text-slate-500">
        Selected: {sizes.length ? sizes.join(", ") : "none yet"}
      </p>
    </div>
  );
}
