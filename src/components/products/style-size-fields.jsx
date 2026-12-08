"use client";

import { useMemo, useState } from "react";
import { DEFAULT_STYLE_SIZE_OPTIONS } from "@/lib/catalog-mode";
import { Field, inputClassName } from "@/components/catalog/catalog-shared";

/** Prefer org catalogue sizes; fall back to hardcoded defaults. */
export function resolveStyleSizeChipOptions(sizeOptions) {
  const source =
    Array.isArray(sizeOptions) && sizeOptions.length > 0
      ? sizeOptions
      : DEFAULT_STYLE_SIZE_OPTIONS;
  return [
    ...new Set(
      source
        .map((s) => {
          if (s == null) return "";
          if (typeof s === "string" || typeof s === "number") return String(s).trim();
          if (typeof s === "object") {
            return String(s.size_label ?? s.label ?? s.name ?? "").trim();
          }
          return String(s).trim();
        })
        .filter(Boolean),
    ),
  ];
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

  async function addCustom() {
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
      <div className="flex flex-wrap gap-2">
        <input
          className={`${inputClassName()} max-w-[10rem]`}
          value={customSize}
          onChange={(e) => setCustomSize(e.target.value)}
          placeholder="Custom size"
          aria-label="Custom size"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void addCustom();
            }
          }}
        />
        <button type="button" onClick={() => void addCustom()} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700">
          Add size
        </button>
      </div>
      <p className="text-xs text-slate-500">
        Selected: {sizes.length ? sizes.join(", ") : "none yet"}
      </p>
    </div>
  );
}
