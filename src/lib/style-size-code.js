export function previewStyleSizeSkuCode(styleCode, sizeLabel) {
  const style = String(styleCode ?? "").trim().toUpperCase();
  const size = String(sizeLabel ?? "")
    .replace(/[^A-Za-z0-9]+/g, "")
    .toUpperCase();
  return style && size ? `${style}-${size}` : "";
}
