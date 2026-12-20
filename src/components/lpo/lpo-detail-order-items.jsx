"use client";

import Link from "next/link";
import {
  computeLpoLineTotals,
  computeLpoTotals,
  formatLpoAmount,
  formatLpoKes,
  lpoHasSupplierReturns,
  lpoIsCancelledReturned,
  lpoLineReturnedQty,
  lpoLineStatusLabel,
  LPO_STATUS,
} from "./lpo-shared";
import { formatLpoPackQtyDisplay } from "./lpo-product-utils";
import { LpoReceivedQtyCell } from "./lpo-received-qty";
import { productDisplayName } from "@/lib/catalog-mode";

function formatReturnedCell(line, uom) {
  const returned = lpoLineReturnedQty(line);
  if (returned <= 0) return "—";
  const ordered = Number(line.ordered_qty ?? 0);
  if (returned + 0.0001 >= ordered) return "Fully returned";
  return formatLpoPackQtyDisplay(returned, uom);
}

export function LpoDetailOrderItemsTable({ lines, uomById, lpo, lpoNo, supplierReturns = [] }) {
  const costPriceIncludesVat = lpo?.cost_price_includes_vat !== false;
  const totals = computeLpoTotals(lines, { costPriceIncludesVat });
  const showReturned = lpoHasSupplierReturns(lines, supplierReturns);
  const footerLabelColSpan = showReturned ? 6 : 5;

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] table-fixed border-collapse text-sm">
        <colgroup>
          <col className="w-[4%]" />
          <col className={showReturned ? "w-[24%]" : "w-[26%]"} />
          <col className={showReturned ? "w-[11%]" : "w-[12%]"} />
          <col className={showReturned ? "w-[10%]" : "w-[11%]"} />
          {showReturned ? <col className="w-[10%]" /> : null}
          <col className={showReturned ? "w-[11%]" : "w-[12%]"} />
          <col className={showReturned ? "w-[10%]" : "w-[11%]"} />
          <col className="w-[8%]" />
          <col className="w-[8%]" />
          <col className="w-[4%]" />
        </colgroup>
        <thead>
          <tr className="theme-table-head-row text-left text-xs font-medium">
            <th className="px-2 py-2">#</th>
            <th className="px-2 py-2">Product</th>
            <th className="px-2 py-2 text-right">Ordered</th>
            <th className="px-1 py-2 text-right">Received</th>
            {showReturned ? (
              <th className="px-1 py-2 text-right">Returned</th>
            ) : null}
            <th className="whitespace-nowrap px-2 py-2 text-right align-top">
              <span className="block">Cost Price</span>
              <span className="theme-subtext block font-normal">
                ({costPriceIncludesVat ? "VAT-inclusive" : "VAT-exclusive"})
              </span>
            </th>
            <th className="whitespace-nowrap px-2 py-2 text-right align-top">
              <span className="block">Amount</span>
              <span className="theme-subtext block font-normal">(Qty × cost)</span>
            </th>
            <th className="px-2 py-2 text-right align-top">VAT</th>
            <th className="px-2 py-2 align-top">Status</th>
            <th className="px-2 py-2 text-right align-top">Return</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line, i) => {
            const uom = line.unit_id ? uomById.get(line.unit_id) : null;
            const { gross: lineGross, net: lineNet, vat: lineVat } = computeLpoLineTotals(line, {
              costPriceIncludesVat,
            });
            const displayedVat = line.vat_amount == null ? lineVat : Number(line.vat_amount);
            const lineReturned = lpoLineReturnedQty(line);

            return (
              <tr key={line.id} className="theme-table-body-row">
                <td className="px-2 py-2.5 align-middle theme-subtext">{i + 1}</td>
                <td className="px-2 py-2.5 align-middle">
                  <span className="theme-heading font-medium">{productDisplayName(line)}</span>
                  <span className="theme-subtext block font-mono text-[10px]">{line.product_code}</span>
                </td>
                <td className="px-2 py-2.5 text-right align-middle tabular-nums">
                  {formatLpoPackQtyDisplay(line.ordered_qty, uom)}
                </td>
                <td className="px-1 py-2.5 text-right align-middle tabular-nums">
                  <LpoReceivedQtyCell line={line} uom={uom} />
                </td>
                {showReturned ? (
                  <td className="px-1 py-2.5 text-right align-middle tabular-nums text-[var(--theme-accent-orange)]">
                    {lineReturned > 0 ? formatReturnedCell(line, uom) : "—"}
                  </td>
                ) : null}
                <td className="whitespace-nowrap px-2 py-2.5 text-right align-middle tabular-nums">
                  <div>
                    <p>{formatLpoKes(line.cost_price)}</p>
                    {Number(line.offer_qty ?? 0) > 0.0001 ? (
                      <p className="theme-subtext mt-0.5 text-[10px]">
                        Original cost price (PO)
                      </p>
                    ) : null}
                  </div>
                </td>
                <td className="px-2 py-2.5 text-right align-middle font-medium tabular-nums">
                  {formatLpoKes(costPriceIncludesVat ? lineGross : lineNet)}
                </td>
                <td className="px-2 py-2.5 text-right align-middle tabular-nums theme-subtext">
                  {displayedVat > 0 ? formatLpoAmount(displayedVat) : "—"}
                </td>
                <td className="px-2 py-2.5 align-middle">
                  <span
                    className={
                      line.receive_status === "fully_returned"
                        ? "text-orange-700"
                        : line.receive_status === "complete"
                          ? "text-emerald-700"
                          : line.receive_status === "partial"
                            ? "text-amber-700"
                            : "text-slate-500"
                    }
                  >
                    {lpoLineStatusLabel(line)}
                  </span>
                </td>
                <td className="px-2 py-2.5 text-right align-middle">
                  {Number(line.max_return_qty) > 0 &&
                  line.receive_status !== "fully_returned" &&
                  Number(lpo.lpo_status_code) >= LPO_STATUS.AWAITING_RECEIVE &&
                  !lpoIsCancelledReturned(lpo) ? (
                    <Link
                      href={`/lpo/${lpoNo}/supplier-return?product=${encodeURIComponent(line.product_code)}`}
                      className="theme-link text-xs font-medium hover:underline"
                    >
                      Return
                    </Link>
                  ) : (
                    <span className="theme-subtext opacity-50">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
        {lines.length > 0 ? (
          <tfoot>
            <tr className="theme-table-footer text-xs">
              <td colSpan={footerLabelColSpan} className="px-2 py-2.5 text-right font-medium theme-subtext">
                Subtotal (ex-VAT)
              </td>
              <td className="px-2 py-2.5 text-right font-medium tabular-nums">
                {formatLpoKes(totals.subtotal)}
              </td>
              <td className="px-2 py-2.5 text-right font-medium tabular-nums">
                {formatLpoKes(totals.vat)}
              </td>
              <td colSpan={2} />
            </tr>
            <tr className="theme-table-footer text-xs">
              <td colSpan={footerLabelColSpan} className="px-2 py-2.5 text-right font-semibold theme-heading">
                Order total
              </td>
              <td className="theme-heading px-2 py-2.5 text-right font-semibold tabular-nums">
                {formatLpoKes(totals.total)}
              </td>
              <td />
              <td colSpan={2} />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
