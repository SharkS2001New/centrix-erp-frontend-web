"use client";

import { formatPackagingLabel, packageNameFromUom } from "@/components/lpo/lpo-product-utils";
import { SearchableSelect } from "@/components/catalog/catalog-shared";
import { availableStockLocations } from "@/lib/inventory-settings";

export const REASON_SCOPE = {
  ORDER: "order",
  PER_PRODUCT: "per_product",
};

export const STOCK_LOCATION = {
  SHOP: "shop",
  STORE: "store",
};

import { RETURN_REASONS } from "@/components/sales/customer-returns-shared";

export const DEFAULT_RETURN_DRAFT = {
  quantity: "1",
  package_type: "full_package",
  stock_location: STOCK_LOCATION.STORE,
  reasonPreset: RETURN_REASONS[0],
  reasonOther: "",
};

/** UOM label for package dropdown, e.g. "Carton (20)". */
export function packagingLabelFromProduct(product, uomById) {
  if (!product) return "package";
  if (product.packaging_label) return product.packaging_label;
  const uom = product.uom ?? uomById?.get?.(product.unit_id);
  return formatPackagingLabel(uom) || packageNameFromUom(uom);
}

export function packageTypeOptions(packagingLabel) {
  const pack = packagingLabel && packagingLabel !== "—" ? packagingLabel : "per product UOM";

  return [
    {
      value: "full_package",
      label: `Full package (${pack})`,
      hint: "Return whole selling units exactly as stocked (bag, carton, dozen, etc.).",
    },
    {
      value: "pieces",
      label: "Pieces / loose",
      hint: "Return individual units not in a full package (loose pieces, kg, litres, etc.).",
    },
  ];
}

/**
 * Map UI / stock-take measure keys to API package_type values.
 * Stock-take levels use full|middle|small; the API expects full_package|partial|pieces.
 */
export function normalizeSupplierReturnPackageType(value) {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "full_package" || v === "full") return "full_package";
  if (v === "pieces" || v === "small" || v === "partial") return "pieces";
  if (v === "middle") return "partial";
  return "full_package";
}

export function PackageTypeField({ value, onChange, packagingLabel, idPrefix = "pkg" }) {
  const options = packageTypeOptions(packagingLabel);
  const normalized = normalizeSupplierReturnPackageType(value);
  // UI only offers full package vs pieces; treat partial/middle as pieces in the select.
  const selectValue = normalized === "partial" ? "pieces" : normalized;

  return (
    <div>
      <span className="theme-accent-label mb-1 block text-xs font-bold uppercase tracking-wide">
        How are you returning?
      </span>
      <SearchableSelect
        value={selectValue}
        onChange={onChange}
        options={options}
      />
      <p className="theme-subtext mt-1 text-[11px] leading-snug">
        {options.find((o) => o.value === selectValue)?.hint ??
          "Full package = whole UOM unit. Pieces / loose = individual units."}
      </p>
    </div>
  );
}

/** LPO line receive locations from API summary. */
export function lpoReceivedLocationMeta(line, stockSettings = null) {
  const allowedLocations = availableStockLocations(stockSettings);
  const byLoc = line?.received_qty_by_location ?? {};
  const shop = allowedLocations.includes(STOCK_LOCATION.SHOP) ? Number(byLoc.shop ?? 0) : 0;
  const store = allowedLocations.includes(STOCK_LOCATION.STORE) ? Number(byLoc.store ?? 0) : 0;
  const receivedLocations = [];
  if (shop > 0) receivedLocations.push(STOCK_LOCATION.SHOP);
  if (store > 0) receivedLocations.push(STOCK_LOCATION.STORE);
  const options = receivedLocations.length > 0 ? receivedLocations : allowedLocations;

  const preferredPrimary =
    (line?.received_location_options?.length === 1
      ? line.received_location_options[0]
      : null) ??
    line?.received_stock_location ??
    (options.length === 1 ? options[0] : STOCK_LOCATION.STORE);
  const primary = options.includes(preferredPrimary) ? preferredPrimary : options[0];

  return { options, primary, shop, store, locked: options.length === 1 };
}

export function formatStockLocationLabel(location) {
  if (location === STOCK_LOCATION.SHOP) return "Shop";
  if (location === STOCK_LOCATION.STORE) return "Store";
  return location ?? "—";
}

export function stockLocationSelectOptions({
  mode,
  lpoLine,
  manual = false,
  stockSettings = null,
} = {}) {
  const allowedLocations = availableStockLocations(stockSettings);
  if (manual || mode !== "lpo" || !lpoLine) {
    return allowedLocations.map((location) => ({
      value: location,
      label: formatStockLocationLabel(location),
    }));
  }

  const { options, primary } = lpoReceivedLocationMeta(lpoLine, stockSettings);
  const receivedLocations = options.filter((location) => allowedLocations.includes(location));
  const visibleLocations = receivedLocations.length > 0 ? receivedLocations : allowedLocations;
  const selectedLocation = visibleLocations.includes(primary) ? primary : visibleLocations[0];

  return visibleLocations.map((value) => ({
    value,
    label: formatStockLocationLabel(value),
    selected: value === selectedLocation,
  }));
}

/** Map UI lines to API payload — one line per product, single location. */
export function expandLinesForSubmit(lines, reasonScope, docNotes) {
  return lines.flatMap((l) => {
    const reason =
      reasonScope === REASON_SCOPE.PER_PRODUCT ? (l.reason ?? "").trim() : docNotes;
    const qty = Number(l.quantity);
    if (!qty || qty <= 0) return [];

    return [
      {
        product_code: l.product_code,
        package_type: normalizeSupplierReturnPackageType(l.package_type),
        uom_label: l.uom_label,
        reason,
        stock_location: l.stock_location,
        quantity: qty,
        ...(l.track_imei
          ? { serial_unit_ids: (l.serial_units ?? []).map((unit) => Number(unit.id)) }
          : {}),
      },
    ];
  });
}

export function formatReturnQty(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return "—";
  return Number.isInteger(v) ? String(v) : v.toLocaleString("en-KE", { maximumFractionDigits: 3 });
}

export function statusBadgeClass(status) {
  if (status === "approved") return "bg-emerald-50 text-emerald-800";
  if (status === "rejected") return "bg-red-50 text-red-800";
  return "bg-amber-50 text-amber-900";
}
