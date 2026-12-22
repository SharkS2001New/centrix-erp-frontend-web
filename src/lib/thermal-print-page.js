import { THERMAL_PAPER_WIDTH_MM } from "@/lib/thermal-receipt-layout";

/** Extra millimetres so the cutter clears the last printed line / QR. */
export const THERMAL_PAGE_HEIGHT_PAD_MM = 4;

export function isThermalPrintDocument(doc) {
  if (!doc) return false;
  return Boolean(
    doc.body?.classList?.contains("centrix-print-thermal") ||
      doc.body?.classList?.contains("centrix-print-thermal-batch"),
  );
}

export function pxToMm(px) {
  return (Number(px) || 0) * (25.4 / 96);
}

/**
 * Height of one thermal page. Multi-receipt KRA batches keep a per-slip page
 * so each fiscal receipt can still break onto its own cut.
 */
export function measureThermalPageHeightMm(doc) {
  if (!doc) return 80;
  const blocks = [
    ...doc.querySelectorAll(".receipt, .kra-fiscal-receipt, .sheet"),
  ];
  const heightsPx = (blocks.length ? blocks : [doc.body])
    .filter(Boolean)
    .map((el) =>
      Math.max(
        el.getBoundingClientRect?.().height ?? 0,
        el.scrollHeight ?? 0,
        el.offsetHeight ?? 0,
      ),
    );
  const contentPx = Math.max(1, ...heightsPx);
  return Math.max(40, Math.ceil(pxToMm(contentPx)) + THERMAL_PAGE_HEIGHT_PAD_MM);
}

export function thermalPageSizeCss(heightMm) {
  const height = Math.max(40, Math.ceil(Number(heightMm) || 0));
  return `
    @page { size: ${THERMAL_PAPER_WIDTH_MM}mm ${height}mm !important; margin: 0 !important; }
    @page centrix-thermal { size: ${THERMAL_PAPER_WIDTH_MM}mm ${height}mm !important; margin: 0 !important; }
  `;
}

/** Apply a content-sized 80mm page so Chrome/wkhtml do not paginate at Letter/driver length. */
export function applyThermalPageSize(doc) {
  if (!isThermalPrintDocument(doc)) return null;
  const heightMm = measureThermalPageHeightMm(doc);
  let style = doc.getElementById("centrix-thermal-page-size");
  if (!style) {
    style = doc.createElement("style");
    style.id = "centrix-thermal-page-size";
    (doc.head || doc.documentElement).appendChild(style);
  }
  style.textContent = thermalPageSizeCss(heightMm);
  return heightMm;
}

export function waitForPrintDocumentImages(doc, timeoutMs = 2500) {
  if (!doc) return Promise.resolve();
  const images = [...(doc.images ?? [])];
  if (!images.length) return Promise.resolve();

  return Promise.race([
    Promise.all(
      images.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          img.addEventListener("load", resolve, { once: true });
          img.addEventListener("error", resolve, { once: true });
        });
      }),
    ),
    new Promise((resolve) => {
      setTimeout(resolve, timeoutMs);
    }),
  ]);
}

/**
 * Runs inside receipt HTML (Print Agent / QZ). Browser print strips scripts, so
 * fillPrintWindow applies the same sizing from the parent after iframe load.
 */
export const THERMAL_PAGE_SIZE_SCRIPT = `
<script id="centrix-thermal-page-size-script">
(function () {
  function pxToMm(px) { return (Number(px) || 0) * (25.4 / 96); }
  function apply() {
    var doc = document;
    if (!doc.body) return;
    if (!doc.body.classList.contains("centrix-print-thermal") &&
        !doc.body.classList.contains("centrix-print-thermal-batch")) return;
    var blocks = doc.querySelectorAll(".receipt, .kra-fiscal-receipt, .sheet");
    var nodes = blocks.length ? blocks : [doc.body];
    var contentPx = 1;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var h = Math.max(el.getBoundingClientRect().height || 0, el.scrollHeight || 0, el.offsetHeight || 0);
      if (h > contentPx) contentPx = h;
    }
    var heightMm = Math.max(40, Math.ceil(pxToMm(contentPx)) + ${THERMAL_PAGE_HEIGHT_PAD_MM});
    var style = doc.getElementById("centrix-thermal-page-size");
    if (!style) {
      style = doc.createElement("style");
      style.id = "centrix-thermal-page-size";
      (doc.head || doc.documentElement).appendChild(style);
    }
    style.textContent = "@page { size: ${THERMAL_PAPER_WIDTH_MM}mm " + heightMm + "mm !important; margin: 0 !important; } @page centrix-thermal { size: ${THERMAL_PAPER_WIDTH_MM}mm " + heightMm + "mm !important; margin: 0 !important; }";
  }
  function whenReady() {
    var images = document.images || [];
    var pending = 0;
    for (var i = 0; i < images.length; i++) {
      if (!images[i].complete) pending++;
    }
    if (!pending) { apply(); return; }
    var left = pending;
    var done = function () { left--; if (left <= 0) apply(); };
    for (var j = 0; j < images.length; j++) {
      if (images[j].complete) continue;
      images[j].addEventListener("load", done);
      images[j].addEventListener("error", done);
    }
    setTimeout(apply, 2500);
  }
  if (document.readyState === "complete") whenReady();
  else window.addEventListener("load", whenReady);
})();
</script>`;

export function injectThermalPageSize(htmlContent) {
  const html = String(htmlContent ?? "");
  if (!html || html.includes("centrix-thermal-page-size-script")) return html;
  if (html.includes("</head>")) {
    return html.replace("</head>", `${THERMAL_PAGE_SIZE_SCRIPT}</head>`);
  }
  if (/<html[\s>]/i.test(html)) {
    return html.replace(/<html([^>]*)>/i, `<html$1><head>${THERMAL_PAGE_SIZE_SCRIPT}</head>`);
  }
  return `${THERMAL_PAGE_SIZE_SCRIPT}${html}`;
}

/** Measure prepared thermal HTML in a hidden iframe (QZ paper height). */
export async function measureThermalHtmlHeightMm(html) {
  if (typeof document === "undefined") return null;
  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText =
    "position:fixed;left:-10000px;top:0;width:320px;height:1200px;border:0;visibility:hidden;";
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    if (!doc) return null;
    doc.open();
    doc.write(String(html ?? "").replace(/<script[\s\S]*?<\/script>/gi, ""));
    doc.close();
    await waitForPrintDocumentImages(doc);
    return applyThermalPageSize(doc) ?? measureThermalPageHeightMm(doc);
  } catch {
    return null;
  } finally {
    frame.remove();
  }
}
