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

export function matchingStyleSizeLabel(label, options) {
  const normalized = String(label ?? "").trim().toLowerCase();
  if (!normalized) return null;
  return options.find((option) => String(option).trim().toLowerCase() === normalized) ?? null;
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
  const [customSizeError, setCustomSizeError] = useState("");
  const [addingCustom, setAddingCustom] = useState(false);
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
    if (addingCustom) return;
    if (label.length > 40) {
      setCustomSizeError("Size must be at most 40 characters.");
      return;
    }

    const alreadySelected = matchingStyleSizeLabel(label, [...selected]);
    const existingOption = matchingStyleSizeLabel(label, chipOptions);
    const canonicalLabel = existingOption ?? alreadySelected;
    if (canonicalLabel) {
      if (!alreadySelected) {
        onChange?.([...selected, canonicalLabel].sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b))));
      }
      setCustomSize("");
      setCustomSizeError("");
      return;
    }

    setAddingCustom(true);
    setCustomSizeError("");
    try {
      if (typeof onCustomSizeAdded === "function") {
        await onCustomSizeAdded(label);
      }
      onChange?.([...selected, label].sort((a, b) => Number(a) - Number(b) || String(a).localeCompare(String(b))));
      setCustomSize("");
    } catch (error) {
      setCustomSizeError(error instanceof Error ? error.message : "Could not add this size.");
    } finally {
      setAddingCustom(false);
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
          maxLength={40}
          onChange={(e) => {
            setCustomSize(e.target.value);
            setCustomSizeError("");
          }}
          placeholder="Custom size"
          aria-label="Custom size"
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void addCustom();
            }
          }}
        />
        <button type="button" onClick={() => void addCustom()} disabled={addingCustom} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50">
          {addingCustom ? "Adding…" : "Add size"}
        </button>
      </div>
      {customSizeError ? <p role="alert" className="text-xs text-red-700">{customSizeError}</p> : null}
      <p className="text-xs text-slate-500">
        Selected: {sizes.length ? sizes.join(", ") : "none yet"}
      </p>
    </div>
  );
}

/** Optional single size for Add/Edit single product. */
export function OptionalSingleSizeFields({
  sizeLabel = "",
  onChange,
  sizeOptions = null,
  onCustomSizeAdded = null,
  locked = false,
  idPrefix = "single-product-size",
}) {
  const [customSize, setCustomSize] = useState("");
  const [customSizeError, setCustomSizeError] = useState("");
  const [addingCustom, setAddingCustom] = useState(false);
  const chipOptions = useMemo(() => resolveStyleSizeChipOptions(sizeOptions), [sizeOptions]);
  const selected = String(sizeLabel ?? "").trim();

  function selectSize(size) {
    if (locked) return;
    const next = matchingStyleSizeLabel(size, chipOptions) ?? String(size ?? "").trim();
    onChange?.(selected && matchingStyleSizeLabel(selected, [next]) ? "" : next);
  }

  async function addCustom() {
    const label = String(customSize || "").trim();
    if (!label || addingCustom || locked) return;
    if (label.length > 40) {
      setCustomSizeError("Size must be at most 40 characters.");
      return;
    }
    const existingOption = matchingStyleSizeLabel(label, chipOptions);
    const canonicalLabel = existingOption ?? label;
    setAddingCustom(true);
    setCustomSizeError("");
    try {
      if (!existingOption && typeof onCustomSizeAdded === "function") {
        await onCustomSizeAdded(canonicalLabel);
      }
      onChange?.(canonicalLabel);
      setCustomSize("");
    } catch (error) {
      setCustomSizeError(error instanceof Error ? error.message : "Could not add this size.");
    } finally {
      setAddingCustom(false);
    }
  }

  return (
    <div className="md:col-span-2 xl:col-span-3 space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-900">Size (optional)</h3>
        <p className="mt-1 text-xs text-slate-500">
          Leave blank for a product without sizes. Choose one size to create this as a sized SKU.
          You can add more sizes later from the product list.
        </p>
      </div>
      {locked ? (
        <p className="text-sm text-slate-700">
          Size {selected || "—"}
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {chipOptions.map((size) => {
              const active = matchingStyleSizeLabel(selected, [size]) != null;
              return (
                <button
                  key={size}
                  type="button"
                  className={`rounded-lg border px-3 py-1.5 text-sm font-medium ${
                    active
                      ? "border-[#185FA5] bg-[#185FA5] text-white"
                      : "border-slate-200 bg-white text-slate-700 hover:border-slate-300"
                  }`}
                  onClick={() => selectSize(size)}
                >
                  {size}
                </button>
              );
            })}
            {selected && !matchingStyleSizeLabel(selected, chipOptions) ? (
              <button
                type="button"
                className="rounded-lg border border-[#185FA5] bg-[#185FA5] px-3 py-1.5 text-sm font-medium text-white"
                onClick={() => onChange?.("")}
              >
                {selected} ×
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              id={`${idPrefix}-custom`}
              className={`${inputClassName()} max-w-[10rem]`}
              value={customSize}
              maxLength={40}
              onChange={(e) => {
                setCustomSize(e.target.value);
                setCustomSizeError("");
              }}
              placeholder="Custom size"
              aria-label="Custom size"
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  void addCustom();
                }
              }}
            />
            <button
              type="button"
              onClick={() => void addCustom()}
              disabled={addingCustom}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 disabled:opacity-50"
            >
              {addingCustom ? "Adding…" : "Use custom size"}
            </button>
          </div>
          {customSizeError ? <p role="alert" className="text-xs text-red-700">{customSizeError}</p> : null}
          <p className="text-xs text-slate-500">Selected: {selected || "none"}</p>
        </>
      )}
    </div>
  );
}
