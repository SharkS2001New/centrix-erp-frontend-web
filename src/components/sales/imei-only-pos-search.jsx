"use client";

export function ImeiOnlyPosSearch({
  query,
  inputRef,
  onQueryChange,
  products = [],
  serializedUnits = [],
  productSearching = false,
  serializedSearching = false,
  serializedSearchError = "",
  onSerializedUnitSelect,
  onProductSelect,
  canSellSerializedUnits = true,
}) {
  const hasQuery = Boolean(String(query ?? "").trim());
  const searching = productSearching || serializedSearching;
  const hasResults = products.length > 0 || serializedUnits.length > 0;
  const quantityProducts = products.filter((product) => !product?.track_imei);
  const imeiProducts = products.filter((product) => Boolean(product?.track_imei));

  return (
    <div className="relative space-y-1">
      <label className="block text-[10px] font-bold uppercase tracking-wide text-[var(--theme-accent-text)]">
        Search by IMEI or product
      </label>
      <input
        ref={inputRef}
        aria-label="Search by IMEI or product"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        className="w-full rounded-lg border border-[var(--theme-border)] bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-[var(--theme-primary)] focus:ring-2 focus:ring-[var(--theme-primary-subtle)]"
        onChange={(event) => onQueryChange?.(event.target.value)}
        placeholder="IMEI (4+ digits) or product name/code…"
        type="search"
        value={query}
      />
      {hasQuery ? (
        <div className="theme-panel max-h-[min(55vh,400px)] overflow-auto rounded-lg border shadow-lg">
          {searching ? (
            <p className="theme-subtext px-3 py-4 text-center text-xs">
              Searching…
            </p>
          ) : null}
          {serializedSearchError ? (
            <p className="px-3 py-2 text-xs text-red-700">
              IMEI search: {serializedSearchError}
            </p>
          ) : null}
          {!canSellSerializedUnits ? (
            <p className="px-3 py-2 text-xs text-amber-800">
              IMEI device sales must use the standard POS.
            </p>
          ) : null}
          {serializedUnits.length > 0 ? (
            <section aria-label="Available devices by IMEI">
              <h3 className="border-b border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
                Available devices by IMEI
              </h3>
              <ul className="divide-y divide-slate-100">
                {serializedUnits.map((unit) => (
                  <li key={unit.id}>
                    <button
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[var(--theme-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                      disabled={!canSellSerializedUnits}
                      onClick={() => onSerializedUnitSelect?.(unit)}
                      type="button"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-xs font-semibold text-slate-900">
                          {unit.product_name ?? unit.product_code ?? "IMEI device"}
                        </span>
                        <span className="block font-mono text-[11px] text-slate-600">
                          {unit.imei ?? ""}
                          {unit.imei_2 || unit.imei2
                            ? ` · IMEI 2: ${unit.imei_2 ?? unit.imei2}`
                            : ""}
                        </span>
                        <span className="block text-[10px] text-slate-500">
                          {unit.stock_location ?? ""}
                          {unit.assigned_user?.name
                            ? ` · Assigned to ${unit.assigned_user.name}`
                            : ""}
                        </span>
                      </span>
                      <span aria-hidden="true" className="shrink-0 text-xs font-semibold text-[var(--theme-accent-text)]">
                        {canSellSerializedUnits ? "Add" : "Standard POS only"}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {quantityProducts.length > 0 ? (
            <section aria-label="Quantity products">
              <h3 className="border-y border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
                Accessories &amp; quantity products
              </h3>
              <ul className="divide-y divide-slate-100">
                {quantityProducts.map((product) => (
                  <li key={product.product_code}>
                    <button
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs hover:bg-[var(--theme-hover)]"
                      onClick={() => onProductSelect?.(product)}
                      type="button"
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-slate-900">
                          {product.product_name}
                        </span>
                        <span className="block font-mono text-[10px] text-slate-600">
                          {product.product_code}
                        </span>
                      </span>
                      <span className="shrink-0 text-xs font-semibold text-[var(--theme-accent-text)]">
                        Add
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {imeiProducts.length > 0 ? (
            <section aria-label="IMEI-tracked product matches">
              <h3 className="border-y border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700">
                IMEI-tracked products · search by device IMEI to add
              </h3>
              <ul className="divide-y divide-slate-100">
                {imeiProducts.map((product) => (
                  <li
                    className="flex items-center justify-between gap-3 px-3 py-2 text-xs text-slate-600"
                    key={product.product_code}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-slate-900">
                        {product.product_name}
                      </span>
                      <span className="block font-mono text-[10px]">
                        {product.product_code}
                      </span>
                    </span>
                    <span className="shrink-0">IMEI required</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {!searching && !hasResults && !serializedSearchError ? (
            <p className="theme-subtext px-3 py-4 text-center text-xs">
              {canSellSerializedUnits
                ? "No matching products or sellable IMEI devices found."
                : "Product matches are view-only. IMEI device sales must use the standard POS."}
            </p>
          ) : null}
          {searching && products.length === 0 && serializedUnits.length === 0 ? (
            <p className="theme-subtext px-3 pb-3 text-center text-[10px]">
              Enter at least four IMEI digits for devices, or a product name/code for accessories.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
