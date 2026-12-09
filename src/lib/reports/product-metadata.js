import { fetchProductsByCodesCached } from "@/lib/catalog-cache";
import { reportProductLabel } from "@/lib/catalog-mode";

function productCodeForRow(row) {
  const nested = row?.product && typeof row.product === "object" ? row.product : null;
  return String(row?.product_code ?? nested?.product_code ?? "").trim();
}

export function mergeReportProductMetadata(rows, products) {
  const productByCode = new Map(
    (products ?? []).map((product) => [String(product.product_code ?? ""), product]),
  );

  return (rows ?? []).map((row) => {
    const nested = row?.product && typeof row.product === "object" ? row.product : null;
    const product = productByCode.get(productCodeForRow(row));
    if (!product) return row;

    const productName =
      row.product_name || nested?.product_name || product.product_name;
    const sizeLabel = row.size_label || nested?.size_label || product.size_label;
    const styleCode = row.style_code || nested?.style_code || product.style_code;

    return {
      ...row,
      ...(productName ? { product_name: productName } : {}),
      ...(sizeLabel ? { size_label: sizeLabel } : {}),
      ...(styleCode ? { style_code: styleCode } : {}),
    };
  });
}

export async function enrichReportProductRows(rows, organizationId) {
  const productCodes = [...new Set((rows ?? []).map(productCodeForRow).filter(Boolean))];
  if (!productCodes.length) return rows ?? [];

  const products = await fetchProductsByCodesCached(organizationId, productCodes, {
    status: "all",
  });
  return mergeReportProductMetadata(rows, products);
}

export function reportRowsWithDisplayProductNames(rows) {
  return (rows ?? []).map((row) =>
    row && typeof row === "object" && (row.product_name || row.product_code || row.size_label)
      ? { ...row, product_name: reportProductLabel(row) }
      : row,
  );
}
