import { organizationLogoFileUrl } from "@/lib/api";
import { mergeGeneralSettings } from "@/lib/general-settings";
import {
  documentLogoSizeCss,
} from "@/lib/document-logo-settings";
import {
  createOrgPrintPx,
  orgPrintFontFamilyFromSettings,
  orgPrintInkStyles,
} from "@/lib/print-typography";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export function organizationHasLogo(organization) {
  if (!organization) return false;
  if (organization.has_logo != null) return Boolean(organization.has_logo);
  if (typeof organization.logo_file_path === "string" && organization.logo_file_path.trim()) {
    return true;
  }
  const logo = organization.logo;
  // Matches backend OrganizationPublicStorage::isOrgScopedPath (legacy + orgs/{code}/…).
  return (
    typeof logo === "string" &&
    (logo.startsWith("organizations/") || logo.startsWith("orgs/"))
  );
}

export function resolveDisplay(preference, hasLogo) {
  switch (preference) {
    case "logo":
      return hasLogo ? "logo" : "name";
    case "name":
      return "name";
    case "logo_and_name":
      return hasLogo ? "logo_and_name" : "name";
    default:
      return hasLogo ? "logo" : "name";
  }
}

/** @param {{ organization?: object, generalSettings?: object, organizationNameFallback?: string }} options */
export function resolveReportBranding({
  organization,
  generalSettings,
  organizationNameFallback = "",
} = {}) {
  const settings = generalSettings ?? {};
  const showHeader = settings.show_organization_on_documents !== false;
  const preference = settings.document_header_display ?? "auto";
  const organizationName =
    organization?.organization_name ??
    organization?.company_name ??
    organization?.org_name ??
    organization?.name ??
    organizationNameFallback ??
    "";
  const hasLogo = organizationHasLogo(organization);
  const logoUrl =
    hasLogo && organization?.id
      ? organizationLogoFileUrl(organization.id, {
          filePath: organization.logo_file_path ?? undefined,
        })
      : null;

  return {
    showHeader,
    showWatermark: settings.show_watermark_on_documents === true,
    display: resolveDisplay(preference, hasLogo),
    organizationName,
    logoUrl,
    watermarkText: organizationName || "",
    documentFooterText: settings.document_footer_text?.trim?.() || "",
  };
}

/**
 * @param {ReturnType<resolveReportBranding>} branding
 * @param {{ layout?: 'thermal'|'a4', logoLayout?: { show?: boolean, position?: string, size?: string }, detailsHtml?: string }} [options]
 */
export function buildReportOrgHeaderHtml(branding, options = {}) {
  if (!branding?.showHeader) return "";

  const logoLayout = options.logoLayout ?? branding.logoLayout ?? null;
  const detailsHtml = options.detailsHtml ?? "";
  const size = logoLayout?.size ?? "medium";
  const position = logoLayout?.position ?? "center";
  const layout = options.layout ?? "a4";
  const sizeStyle = documentLogoSizeCss(size, layout === "thermal" ? "thermal" : "a4");

  const showLogo =
    logoLayout?.show !== false &&
    (branding.display === "logo" || branding.display === "logo_and_name") &&
    Boolean(branding.logoUrl);
  const showName =
    branding.display === "name" ||
    branding.display === "logo_and_name" ||
    (!showLogo && Boolean(branding.organizationName));

  const logoHtml = showLogo
    ? `<img class="org-logo" style="${sizeStyle}" src="${escapeHtml(branding.logoUrl)}" alt="${escapeHtml(branding.organizationName)}">`
    : "";
  const nameHtml =
    showName && branding.organizationName
      ? `<div class="org-name">${escapeHtml(branding.organizationName)}</div>`
      : "";

  if (!logoHtml && !nameHtml) return "";

  if (position === "left" && logoHtml) {
    return `<div class="org-header org-header--row org-header--logo-left">${logoHtml}<div class="org-header-text">${nameHtml}${detailsHtml}</div></div>`;
  }
  if (position === "right" && logoHtml) {
    return `<div class="org-header org-header--row org-header--logo-right"><div class="org-header-text">${nameHtml}${detailsHtml}</div>${logoHtml}</div>`;
  }
  if (position === "top" && logoHtml) {
    return `<div class="org-header org-header--logo-top">${logoHtml}${nameHtml}</div>`;
  }
  if (position === "bottom" && logoHtml) {
    return `<div class="org-header org-header--logo-bottom">${nameHtml}${logoHtml}</div>`;
  }

  return `<div class="org-header">${logoHtml}${nameHtml}</div>`;
}

/**
 * Shared print watermark CSS. Font size scales with `--wm-len` (character count)
 * so long org names fit inside the page after the diagonal rotate — portrait or landscape.
 */
export function reportWatermarkCss() {
  return `
  .watermark { position: fixed; inset: 0; z-index: 0; pointer-events: none; overflow: hidden; }
  .watermark-text {
    position: absolute;
    top: 50%;
    left: 50%;
    /* Fit diagonal text to page: limit by width and height after ~32° rotate */
    font-size: clamp(
      12px,
      min(
        calc(155vw / (var(--wm-len, 16) * 1)),
        calc(240vh / (var(--wm-len, 16) * 1)),
        52px
      ),
      52px
    );
    font-weight: 700;
    letter-spacing: 0.02em;
    color: rgba(15, 23, 42, 0.06);
    white-space: nowrap;
    max-width: none;
    line-height: 1;
    transform: translate(-50%, -50%) rotate(-32deg);
  }
  @media print {
    .watermark-text {
      color: rgba(15, 23, 42, 0.08);
      font-size: clamp(
        11px,
        min(
          calc(140vw / (var(--wm-len, 16) * 1)),
          calc(210vh / (var(--wm-len, 16) * 1)),
          48px
        ),
        48px
      );
    }
  }
`;
}

/** @param {ReturnType<resolveReportBranding>} branding */
export function buildReportWatermarkHtml(branding) {
  if (!branding?.showWatermark) return "";

  const text = branding?.watermarkText?.trim?.() || branding?.organizationName?.trim?.() || "";
  if (!text) return "";

  // Text-only company name — matches PDF/Manager; avoids opaque logo overlays.
  const len = Math.max(text.length, 8);

  return `<div class="watermark"><div class="watermark-text" style="--wm-len:${len}">${escapeHtml(text)}</div></div>`;
}

export function reportDocumentStyles(generalSettings = null) {
  const printPx = createOrgPrintPx(generalSettings, "report");
  const px = printPx.body;
  const hpx = printPx.header;
  const fpx = printPx.footer;
  const font = orgPrintFontFamilyFromSettings(generalSettings, "report");
  return `
  body { font-family: ${font}; padding: 24px; color: #000; font-size: ${px(11)}; position: relative; ${orgPrintInkStyles(generalSettings, "report")} }
  .org-header { text-align: center; margin-bottom: 18px; padding-bottom: 12px; border-bottom: 1px solid #000; }
  .org-header--row { display: flex; align-items: center; gap: 16px; text-align: left; }
  .org-header--logo-left { justify-content: flex-start; }
  .org-header--logo-right { justify-content: space-between; }
  .org-header--row .org-logo { margin: 0; }
  .org-header--logo-right .org-logo { margin-left: auto; }
  .org-header--logo-top .org-logo { margin-bottom: 2px; }
  .org-header--logo-bottom .org-logo { margin: 8px auto 0; }
  .org-header-text { flex: 1; min-width: 0; }
  .org-logo { display: block; margin: 0 auto 8px; max-height: 64px; max-width: 260px; object-fit: contain; }
  .org-name { font-size: ${hpx(18)}; font-weight: var(--print-w-header, 800); margin: 0; line-height: 1.25; color: #000; }
  .meta { margin-bottom: 20px; text-align: center; }
  .meta h1 { font-size: ${hpx(16)}; margin: 0 0 4px; font-weight: var(--print-w-header, 700); color: #000; }
  .meta p { margin: 2px 0; font-size: ${px(12)}; color: #000; font-weight: var(--print-w-body, 600); }
  .doc-footer { margin-top: 18px; text-align: center; font-size: ${fpx(10)}; color: #000; font-weight: var(--print-w-footer, 600); }
  table { width: 100%; border-collapse: collapse; position: relative; z-index: 1; font-size: ${px(11)}; color: #000; }
  th, td { border: 1px solid #000; padding: 6px 8px; text-align: left; }
  th { background: #f3f4f6; font-weight: var(--print-w-emphasis, 700); }
  td.num, th.num { text-align: right; }
  tfoot td { font-weight: var(--print-w-emphasis, 700); background: #f3f4f6; }
  ${reportWatermarkCss()}
  @media print {
    body { font-size: ${px(11, true)}; }
    .org-name { font-size: ${hpx(18, true)}; }
    .meta h1 { font-size: ${hpx(16, true)}; }
    .meta p { font-size: ${px(12, true)}; }
    .doc-footer { font-size: ${fpx(10, true)}; }
    table { font-size: ${px(11, true)}; }
  }
`;
}

/** @param {object} meta @param {ReturnType<resolveReportBranding>} [branding] */
export function reportDetailMetaLines(meta, branding) {
  const lines = [
    meta.organizationName,
    meta.title,
    meta.subtitle,
    meta.periodLine,
    meta.branchLine,
    ...(meta.extraLines ?? []),
    meta.printedLine,
  ].filter(Boolean);

  const organizationNameInHeader =
    branding?.showHeader &&
    (branding.display === "name" || branding.display === "logo_and_name");
  if (organizationNameInHeader && lines.length) {
    return lines.slice(1);
  }

  return lines;
}

/** @param {{ organization?: object, generalSettings?: object }} options */
export function buildReportBrandingContext(options = {}) {
  const generalSettings = options.generalSettings ?? mergeGeneralSettings({});
  return resolveReportBranding({
    organization: options.organization,
    generalSettings,
  });
}
