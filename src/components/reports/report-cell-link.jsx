"use client";

import { isValidElement } from "react";
import Link from "next/link";
import { formatReportCell } from "@/lib/reports/format";
import { reportCellHref } from "@/lib/reports/report-entity-links";
import { reportProductLabel } from "@/lib/catalog-mode";

/**
 * @param {{
 *   columnKey: string,
 *   row: Record<string, unknown>,
 *   value: unknown,
 *   link?: import("@/lib/reports/report-entity-links").ReportEntityLink,
 * }} props
 */
export function ReportCellLink({ columnKey, row, value, link }) {
  if (isValidElement(value)) {
    return value;
  }

  const href = reportCellHref(columnKey, row, link);
  const displayValue =
    columnKey === "product_name" ? reportProductLabel(row) : value;
  const display = formatReportCell(columnKey, displayValue, undefined, row);

  if (!href || display === "—") {
    return display;
  }

  return (
    <Link href={href} className="font-medium text-[#185FA5] hover:underline">
      {display}
    </Link>
  );
}
