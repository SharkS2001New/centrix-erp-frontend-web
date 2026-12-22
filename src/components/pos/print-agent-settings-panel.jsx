"use client";

import { useCallback, useEffect, useState } from "react";
import { DEFAULT_PRINT_ORG_NAME } from "@/lib/branding";
import {
  Field,
  PrimaryButton,
  SearchableSelect,
  inputClassName,
} from "@/components/catalog/catalog-shared";
import { useAuth } from "@/contexts/auth-context";
import {
  LOCAL_PRINT_PROVIDERS,
  getLocalPrintProvider,
} from "@/lib/local-print-provider";
import {
  agentConfigFromLocalPrinting,
  fetchLocalPrintingSettings,
  localPrintingFromProviderForm,
  saveLocalPrintingSettings,
  syncLocalPrintingFromCapabilities,
} from "@/lib/local-printing-settings";
import { applyLocalPrintProviderSelection } from "@/lib/print-dispatch";
import {
  checkPrintAgentHealth,
  forgetPrintAgentBluetoothDevice,
  listPrintAgentBluetoothDevices,
  normalizePrintAgentConfig,
  printAgentHealthUrl,
  printViaAgent,
  selectPrintAgentBluetoothDevice,
  testPrintAgentBluetooth,
} from "@/lib/print-agent";
import {
  checkPrintAgentDotnetAvailable,
  checkPrintAgentSourceAvailable,
  downloadPrintAgentDotnet,
  downloadPrintAgentSource,
} from "@/lib/print-agent-installer-download";
import {
  PRINT_AGENT_DOTNET_SDK_URL,
  PRINT_AGENT_SUMATRA_PDF_URL,
  PRINT_AGENT_WKHTMLTOPDF_URL,
} from "@/lib/print-agent-download-links";
import { LOCAL_PRINTING_ADMIN_LABEL } from "@/lib/local-printing";
import { notifyError, notifySuccess } from "@/lib/notify";
import { P } from "@/lib/permission-codes";

function ExternalDownloadLink({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="font-medium text-[var(--theme-accent)] underline">
      {children}
    </a>
  );
}

/** Organization local printing — browser or Centrix Print Agent. */
export function PrintAgentSettingsPanel({ compact = false }) {
  const { capabilities, refreshCapabilities, hasPermission } = useAuth();
  const canEdit = hasPermission?.(P.admin.till_printing.edit) ?? true;

  const [ready, setReady] = useState(false);
  const [provider, setProvider] = useState("browser");
  const [agentForm, setAgentForm] = useState(() => normalizePrintAgentConfig());
  const [health, setHealth] = useState(null);
  const [healthDetailJson, setHealthDetailJson] = useState(null);
  const [checking, setChecking] = useState(false);
  const [testPrinting, setTestPrinting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [dotnetAvailable, setDotnetAvailable] = useState(false);
  const [sourceAvailable, setSourceAvailable] = useState(true);
  const [downloadingDotnet, setDownloadingDotnet] = useState(false);
  const [downloadingSource, setDownloadingSource] = useState(false);
  const [bluetoothDevices, setBluetoothDevices] = useState([]);
  const [bluetoothBusy, setBluetoothBusy] = useState(false);
  const [bluetoothPaperWidth, setBluetoothPaperWidth] = useState(80);
  const [bluetoothPrintableDots, setBluetoothPrintableDots] = useState(576);
  const [bluetoothError, setBluetoothError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        syncLocalPrintingFromCapabilities(capabilities);
        const settings = await fetchLocalPrintingSettings();
        if (cancelled) return;
        setProvider(settings.provider);
        setAgentForm(agentConfigFromLocalPrinting(settings));
        applyLocalPrintProviderSelection(settings.provider);
      } catch {
        if (cancelled) return;
        syncLocalPrintingFromCapabilities(capabilities);
        const providerFallback = getLocalPrintProvider();
        setProvider(providerFallback);
        setAgentForm(agentConfigFromLocalPrinting());
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
    // Load org settings once when opening this screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only fetch
  }, []);

  useEffect(() => {
    let cancelled = false;
    void Promise.all([checkPrintAgentDotnetAvailable(), checkPrintAgentSourceAvailable()]).then(
      ([dotnet, source]) => {
        if (cancelled) return;
        setDotnetAvailable(Boolean(dotnet?.available));
        setSourceAvailable(Boolean(source?.available));
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshHealth = useCallback(async () => {
    setChecking(true);
    try {
      if (provider !== "agent") {
        setHealth(null);
        return null;
      }
      const status = await checkPrintAgentHealth({ ...agentForm, enabled: true }, { bypassCache: true });
      if (!status) {
        const result = {
          ok: false,
          printers: [],
          error: "Print agent is not reachable from this browser. Open http://127.0.0.1:9247/v1/health on this PC, then update the agent if Centrix still shows offline.",
        };
        setHealth(result);
        return result;
      }
      const result = { ...status, ok: Boolean(status.ok), error: undefined };
      setHealth(result);
      return result;
    } finally {
      setChecking(false);
    }
  }, [provider, agentForm]);

  useEffect(() => {
    if (!ready || provider !== "agent") return undefined;
    const timer = window.setTimeout(() => {
      void refreshHealth();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [ready, provider, agentForm.printerName, refreshHealth]);

  useEffect(() => {
    if (!health?.ok) return undefined;
    void refreshBluetoothDevices({ scan: false });
    return undefined;
    // Load paired Bluetooth printers once the agent is reachable.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- health.ok gate
  }, [health?.ok]);

  function selectProvider(next) {
    if (!canEdit) return;
    setSaved(false);
    setProvider(next);
    setHealth(null);
    setHealthDetailJson(null);
    applyLocalPrintProviderSelection(next);
    if (next === "agent") setAgentForm((prev) => ({ ...prev, enabled: true }));
  }

  function updateAgent(key, value) {
    if (!canEdit) return;
    setSaved(false);
    setAgentForm((prev) => normalizePrintAgentConfig({ ...prev, [key]: value }));
  }

  async function handleSave(e) {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    try {
      const form =
        provider === "agent"
          ? { ...agentForm, enabled: true }
          : {
              printerName: "",
              kitchenPrinterName: agentForm.kitchenPrinterName,
              secondCopyEnabled: agentForm.secondCopyEnabled,
              copies: 1,
              useSigning: false,
            };
      const payload = localPrintingFromProviderForm(provider, form);
      const savedSettings = await saveLocalPrintingSettings(payload);
      setProvider(savedSettings.provider);
      setAgentForm(agentConfigFromLocalPrinting(savedSettings));
      applyLocalPrintProviderSelection(savedSettings.provider);
      await refreshCapabilities?.({ force: true });
    setSaved(true);
      notifySuccess("Local print settings saved for this organization.");
      if (savedSettings.provider === "agent") {
        await refreshHealth();
      }
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not save local print settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    const result = await refreshHealth();
    if (result?.ok) {
      if (!result.printDiagnosticsAvailable) {
        notifyError(
          "Print Agent is reachable but outdated. Reinstall the latest Windows print-agent package, then check health again.",
        );
        return;
      }
      if (result.printReady === false) {
        const missing = [
          !result.wkhtmltopdfAvailable && "wkhtmltopdf",
          !result.bluetoothPrinter && !result.sumatraAvailable && "SumatraPDF",
          !result.printers?.length && "a printer visible to the agent account",
        ].filter(Boolean);
        notifyError(
          `Agent is reachable, but print setup is incomplete: ${missing.join(", ")}. Check the health details below and run the test print.`,
        );
        return;
      }

      notifySuccess(
        result.defaultPrinter
          ? `Connected and print-ready. Default printer: ${result.defaultPrinter}.`
          : "Connected and print-ready.",
      );
    } else {
      notifyError(
        result?.error ||
          "Print agent is not reachable. Install Centrix Print Agent on this PC and leave it running.",
      );
    }
  }

  async function handleCheckHealth() {
    setChecking(true);
    setHealthDetailJson(null);
    try {
      const config = { ...agentForm, enabled: true };
      const status = await checkPrintAgentHealth(config, { bypassCache: true });
      if (!status) {
        const offline = {
          ok: false,
          error: "Print agent is not reachable from this browser (check 127.0.0.1:9247).",
          url: printAgentHealthUrl(config),
        };
        setHealth({ ok: false, printers: [], error: offline.error });
        setHealthDetailJson(JSON.stringify(offline, null, 2));
        notifyError(offline.error);
        return;
      }

      setHealth(status);
      setHealthDetailJson(JSON.stringify(status.raw ?? status, null, 2));

      if (status.ok && !status.printDiagnosticsAvailable) {
        notifyError("Print Agent is outdated. Reinstall the latest Windows print-agent package.");
      } else if (status.ok && status.printReady === false) {
        const missing = [
          !status.wkhtmltopdfAvailable && "wkhtmltopdf",
          !status.bluetoothPrinter && !status.sumatraAvailable && "SumatraPDF",
          !status.printers?.length && "a printer visible to the agent account",
        ].filter(Boolean);
        notifyError(`Agent is online but not ready to print: ${missing.join(", ")}.`);
      } else if (status.ok) {
        notifySuccess("Print agent health check passed.");
      } else {
        notifyError("Print agent returned an unhealthy status.");
      }
    } finally {
      setChecking(false);
    }
  }

  async function handleTestPrint() {
    setTestPrinting(true);
    try {
      let status = health;
      if (!status?.ok) {
        status = await refreshHealth();
      }
      if (!status?.ok) {
        notifyError(
          "Print agent is not reachable from this browser. Confirm http://127.0.0.1:9247/v1/health opens on this PC. If the agent is running but Centrix still shows offline, update/reinstall the print agent (Chrome blocks HTTPS → localhost without the latest agent).",
        );
        return;
      }

      const [{ buildSaleReceiptHtml }, { sampleReceiptPreviewSale }] = await Promise.all([
        import("@/components/sales/sale-receipt-print"),
        import("@/lib/print-preview-samples"),
      ]);

      const html = buildSaleReceiptHtml(sampleReceiptPreviewSale(), {
        organizationName: DEFAULT_PRINT_ORG_NAME,
        customerNameEnabled: true,
        productDiscountsEnabled: true,
      });

      await printViaAgent({
        html,
        copies: 1,
        jobType: "receipt",
        wait: true,
        config: { ...agentForm, enabled: true },
      });
      notifySuccess(
        `Test receipt printed via Centrix Print Agent${agentForm.printerName ? ` → ${agentForm.printerName}` : ""}.`,
      );
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Test print failed.");
    } finally {
      setTestPrinting(false);
    }
  }

  async function refreshBluetoothDevices({ scan = false } = {}) {
    setBluetoothBusy(true);
    setBluetoothError(null);
    try {
      const result = await listPrintAgentBluetoothDevices(
        { ...agentForm, enabled: true },
        { scan },
      );
      setBluetoothDevices(Array.isArray(result.devices) ? result.devices : []);
      if (result.paper_width_mm) setBluetoothPaperWidth(Number(result.paper_width_mm) || 80);
      if (result.printable_dots) setBluetoothPrintableDots(Number(result.printable_dots) || 576);
      if (result.available === false) {
        setBluetoothError("This PC has no Bluetooth radio, or Bluetooth is turned off.");
      } else if (scan && (!result.devices || result.devices.length === 0)) {
        setBluetoothError("No Bluetooth devices found. Turn the printer on, pair it in Windows if needed, then scan again.");
      }
    } catch (error) {
      setBluetoothError(error instanceof Error ? error.message : "Could not list Bluetooth printers.");
    } finally {
      setBluetoothBusy(false);
    }
  }

  async function persistBluetoothPaperSettings(paperWidthMm, printableDots) {
    const address = health?.bluetoothAddress;
    if (!canEdit || !address) return;
    const selected = bluetoothDevices.find((device) => device.address === address);
    try {
      await selectPrintAgentBluetoothDevice(
        {
          address,
          name: selected?.name || health?.bluetoothPrinter || address,
          paperWidthMm,
          printableDots,
        },
        { ...agentForm, enabled: true },
      );
    } catch (error) {
      setBluetoothError(error instanceof Error ? error.message : "Could not save Bluetooth paper settings.");
    }
  }

  async function handleSelectBluetooth(device) {
    if (!canEdit) return;
    setBluetoothBusy(true);
    setBluetoothError(null);
    try {
      const result = await selectPrintAgentBluetoothDevice(
        {
          address: device.address,
          name: device.name,
          paperWidthMm: bluetoothPaperWidth,
          printableDots: bluetoothPrintableDots,
        },
        { ...agentForm, enabled: true },
      );
      updateAgent("printerName", result.printer_name || device.printer_name || "");
      notifySuccess(`Bluetooth printer selected: ${device.name}.`);
      await refreshHealth();
    } catch (error) {
      setBluetoothError(error instanceof Error ? error.message : "Could not select Bluetooth printer.");
    } finally {
      setBluetoothBusy(false);
    }
  }

  async function handleBluetoothTestPrint() {
    setBluetoothBusy(true);
    setBluetoothError(null);
    try {
      await testPrintAgentBluetooth({ ...agentForm, enabled: true });
      notifySuccess("Bluetooth test page sent to the selected printer.");
    } catch (error) {
      setBluetoothError(error instanceof Error ? error.message : "Bluetooth test print failed.");
    } finally {
      setBluetoothBusy(false);
    }
  }

  async function handleForgetBluetooth() {
    if (!canEdit) return;
    setBluetoothBusy(true);
    setBluetoothError(null);
    try {
      await forgetPrintAgentBluetoothDevice({ ...agentForm, enabled: true });
      if (String(agentForm.printerName || "").startsWith("Bluetooth: ")) {
        updateAgent("printerName", "");
      }
      notifySuccess("Bluetooth printer forgotten. Windows printers will be used again.");
      await refreshHealth();
    } catch (error) {
      setBluetoothError(error instanceof Error ? error.message : "Could not forget Bluetooth printer.");
    } finally {
      setBluetoothBusy(false);
    }
  }

  async function handleDownloadDotnet() {
    setDownloadingDotnet(true);
    try {
      const result = await downloadPrintAgentDotnet({ allowSourceFallback: true });
      const isSource = result.source === "dotnet-source";
      notifySuccess(
        isSource
          ? `Ready installer is not on the server yet — downloaded ${result.filename} (build package). Unzip and follow BUILD.md on a Windows PC.`
          : `Downloaded ${result.filename}. Unzip on the till PC and run install-windows-service.ps1 as Administrator.`,
        { duration: 12000 },
      );
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not download Windows print service.");
    } finally {
      setDownloadingDotnet(false);
    }
  }

  async function handleDownloadSource() {
    setDownloadingSource(true);
    try {
      const result = await downloadPrintAgentSource();
      notifySuccess(
        `Downloaded ${result.filename}. Unzip it and open BUILD.md — follow the numbered steps on a Windows PC.`,
        { duration: 12000 },
      );
    } catch (error) {
      notifyError(error instanceof Error ? error.message : "Could not download build package.");
    } finally {
      setDownloadingSource(false);
    }
  }

  const shellClass = compact
    ? "theme-panel rounded-xl border p-4 shadow-sm"
    : "theme-panel rounded-xl border p-6 shadow-sm";

  if (!ready) {
    return (
      <div className={shellClass} aria-busy="true">
        <p className="theme-subtext text-sm">Loading local printing settings…</p>
      </div>
    );
  }

  const statusLabel = checking
    ? "Checking…"
    : provider === "browser"
      ? "Browser print"
    : health?.ok
        ? "Print agent connected"
        : "Print agent offline";

  return (
    <form onSubmit={handleSave} className={shellClass}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="theme-heading text-lg font-medium">{LOCAL_PRINTING_ADMIN_LABEL}</h2>
          <p className="theme-subtext mt-1 text-sm">
            Organization-wide print method for this company. Choose browser print or the Centrix
            Print Agent for silent Windows printing of till receipts and all ERP documents.
          </p>
        </div>
        <span
          className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ${
            health?.ok
              ? "bg-emerald-100 text-emerald-800"
              : provider === "agent"
                ? "bg-amber-100 text-amber-900"
                : "bg-slate-100 text-slate-600"
          }`}
        >
          {statusLabel}
        </span>
      </div>

      <div className="mt-5 space-y-3">
        <p className="theme-heading text-sm font-medium">Print method</p>
        {LOCAL_PRINT_PROVIDERS.map((option) => (
          <label
            key={option.id}
            className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 ${
              provider === option.id
                ? "border-[var(--theme-accent)] bg-[var(--theme-surface-muted)]"
                : "border-[var(--theme-border)] bg-white/40"
            } ${!canEdit ? "opacity-70" : ""}`}
          >
              <input
              type="radio"
              name="local-print-provider"
              className="mt-1"
              checked={provider === option.id}
              disabled={!canEdit}
              onChange={() => selectProvider(option.id)}
            />
            <span>
              <span className="theme-heading block text-sm font-medium">{option.label}</span>
              <span className="theme-subtext mt-0.5 block text-xs">{option.description}</span>
            </span>
          </label>
        ))}
      </div>

      {provider === "agent" ? (
        <div className="mt-5 space-y-4">
          <Field label="Preferred printer">
            <SearchableSelect
              className={inputClassName()}
              value={agentForm.printerName}
              disabled={!canEdit}
              onChange={(v) => updateAgent("printerName", v)}
              placeholder="System / first available"
              options={[
                { value: "", label: "System / first available" },
                ...(health?.printers ?? []).map((name) => ({
                  value: name,
                  label: name,
                })),
              ]}
            />
          </Field>
          <label
            className={`flex cursor-pointer items-start gap-3 rounded-lg border px-4 py-3 ${
              agentForm.secondCopyEnabled
                ? "border-[var(--theme-accent)] bg-[var(--theme-surface-muted)]"
                : "border-[var(--theme-border)] bg-white/40"
            } ${!canEdit ? "cursor-not-allowed opacity-70" : ""}`}
          >
            <input
              type="checkbox"
              className="mt-1"
              checked={Boolean(agentForm.secondCopyEnabled)}
              disabled={!canEdit}
              onChange={(e) => updateAgent("secondCopyEnabled", e.target.checked)}
            />
            <span>
              <span className="theme-heading block text-sm font-medium">Print a second copy</span>
              <span className="theme-subtext mt-0.5 block text-xs">
                Optional extra copy of till receipts on another printer (office, packing bench, or
                kitchen). Off unless you tick this box.
              </span>
            </span>
          </label>
          {agentForm.secondCopyEnabled ? (
            <Field label="Second copy printer">
              <SearchableSelect
                className={inputClassName()}
                value={agentForm.kitchenPrinterName ?? ""}
                disabled={!canEdit}
                onChange={(v) => updateAgent("kitchenPrinterName", v)}
                placeholder="Select printer"
                options={[
                  { value: "", label: "Select printer" },
                  ...(health?.printers ?? []).map((name) => ({
                    value: name,
                    label: name,
                  })),
                ]}
              />
            </Field>
          ) : null}
          <p className="theme-subtext text-xs">
            {agentForm.secondCopyEnabled
              ? "Receipts print on the preferred printer, then a second copy on the printer above. Choose a different printer from the till."
              : "Only the preferred printer is used. Tick the box if you need a duplicate copy."}
          </p>
          <div className="rounded-lg border border-[var(--theme-border)] bg-white/50 px-4 py-3">
            <p className="theme-heading text-sm font-medium">Bluetooth printer</p>
            <p className="theme-subtext mt-1 text-xs">
              Pair the receipt printer in Windows Bluetooth settings, then scan here. Classic Bluetooth
              (SPP) printers are supported, same as the Centrix mobile app on Android. BLE-only printers
              still need a Windows printer driver or the phone app.
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <Field label="Paper width">
                <select
                  className={inputClassName()}
                  value={bluetoothPaperWidth}
                  disabled={!canEdit || bluetoothBusy}
                  onChange={(e) => {
                    const width = Number(e.target.value) || 80;
                    const dots = width <= 58 ? 384 : 576;
                    setBluetoothPaperWidth(width);
                    setBluetoothPrintableDots(dots);
                    void persistBluetoothPaperSettings(width, dots);
                  }}
                >
                  <option value={58}>58 mm</option>
                  <option value={80}>80 mm</option>
                </select>
              </Field>
              <Field label="Printable width">
                <select
                  className={inputClassName()}
                  value={bluetoothPrintableDots}
                  disabled={!canEdit || bluetoothBusy}
                  onChange={(e) => {
                    const dots = Number(e.target.value) || 576;
                    setBluetoothPrintableDots(dots);
                    void persistBluetoothPaperSettings(bluetoothPaperWidth, dots);
                  }}
                >
                  <option value={384}>384 dots (common 58 mm)</option>
                  <option value={512}>512 dots</option>
                  <option value={576}>576 dots (common 80 mm)</option>
                </select>
              </Field>
              <button
                type="button"
                className="theme-btn-secondary rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
                disabled={bluetoothBusy || !health?.ok}
                onClick={() => void refreshBluetoothDevices({ scan: false })}
              >
                {bluetoothBusy ? "Working…" : "List paired"}
              </button>
              <button
                type="button"
                className="theme-btn-secondary rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
                disabled={bluetoothBusy || !health?.ok}
                onClick={() => void refreshBluetoothDevices({ scan: true })}
              >
                Scan for devices
              </button>
              <button
                type="button"
                className="theme-btn-secondary rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
                disabled={bluetoothBusy || !health?.bluetoothPrinter}
                onClick={() => void handleBluetoothTestPrint()}
              >
                Print test
              </button>
              <button
                type="button"
                className="theme-btn-secondary rounded-lg border px-3 py-2 text-sm disabled:opacity-50"
                disabled={!canEdit || bluetoothBusy || !health?.bluetoothPrinter}
                onClick={() => void handleForgetBluetooth()}
              >
                Forget printer
              </button>
            </div>
            {health?.bluetoothPrinter ? (
              <p className="theme-subtext mt-2 text-xs">
                Selected: <strong>{health.bluetoothPrinter}</strong>
              </p>
            ) : (
              <p className="theme-subtext mt-2 text-xs">No Bluetooth printer selected on this PC.</p>
            )}
            {bluetoothError ? (
              <p className="mt-2 text-xs text-amber-800">{bluetoothError}</p>
            ) : null}
            {bluetoothDevices.length ? (
              <ul className="mt-3 space-y-2">
                {bluetoothDevices.map((device) => {
                  const selected = health?.bluetoothAddress === device.address;
                  return (
                    <li key={device.address}>
                      <button
                        type="button"
                        disabled={!canEdit || bluetoothBusy}
                        onClick={() => void handleSelectBluetooth(device)}
                        className={`flex w-full items-center justify-between rounded-md border px-3 py-2 text-left text-sm ${
                          selected
                            ? "border-[var(--theme-accent)] bg-[var(--theme-surface-muted)]"
                            : "border-[var(--theme-border)] bg-white"
                        }`}
                      >
                        <span>
                          <span className="theme-heading block font-medium">{device.name}</span>
                          <span className="theme-subtext text-xs">
                            {device.address}
                            {device.paired ? " · paired" : " · not paired"}
                          </span>
                        </span>
                        <span className="text-xs font-medium">{selected ? "Selected" : "Use"}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>
          {!health?.printers?.length ? (
            <p className="theme-subtext text-xs">
              Click <strong>Test connection</strong> or <strong>Check health</strong> after installing the
              Print Agent to load printers.
            </p>
          ) : null}
          {health?.ok && health.sumatraAvailable === false && !health.bluetoothPrinter ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Print Agent is online but <strong>SumatraPDF is missing</strong>. Re-run{" "}
              <code className="text-[11px]">BUILD-AND-INSTALL.bat</code> as Administrator (it bundles Sumatra).
              Then click <strong>Check health</strong> — you need{" "}
              <code className="text-[11px]">sumatra_available: true</code>.
            </p>
          ) : null}
          {health?.ok && health.wkhtmltopdfAvailable === false ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Print Agent is online but <strong>wkhtmltopdf is missing</strong>. Re-run{" "}
              <code className="text-[11px]">BUILD-AND-INSTALL.bat</code> as Administrator.
            </p>
          ) : null}
          {health?.ok && health.printers?.length === 0 ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              No printers are visible to the running agent account. Install the printer for that
              Windows user or run the service as the account that can access it.
            </p>
          ) : null}
          {health?.ok && !health.printDiagnosticsAvailable ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              This Print Agent version does not report print readiness. Reinstall the latest Windows
              print-agent package before relying on silent printing.
            </p>
          ) : null}
          {healthDetailJson ? (
            <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-subtle)] px-3 py-2">
              <p className="theme-heading text-xs font-medium">Health response</p>
              <pre className="theme-subtext mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all font-mono text-[11px] leading-relaxed">
                {healthDetailJson}
              </pre>
            </div>
          ) : null}
          <p className="theme-subtext text-xs">
            The agent listens on <code className="text-[11px]">http://127.0.0.1:9247</code>. If it is offline
            or not installed, Centrix opens the browser print dialog instead so printing still works.
          </p>
          <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface-muted)] px-4 py-3 text-sm">
            <p className="theme-heading font-medium">Install Centrix Print Agent (Windows)</p>
            <p className="theme-subtext mt-1 text-xs">
              Do this once on each till PC. The agent runs as a Windows service and prints silently to your
              thermal printer.
            </p>

            <div className="mt-3 rounded-md border border-[var(--theme-border)] bg-white/70 px-3 py-2.5">
              <p className="theme-heading text-xs font-semibold">Downloads you may need</p>
              <ul className="theme-subtext mt-2 list-disc space-y-1.5 pl-4 text-xs">
                <li>
                  <ExternalDownloadLink href={PRINT_AGENT_DOTNET_SDK_URL}>
                    .NET 8 SDK (Windows x64)
                  </ExternalDownloadLink>
                  {" — "}
                  only if you use <strong>Download build package</strong> (first build on a Windows PC). Not
                  needed when a ready installer zip is already available.
                </li>
                <li>
                  <ExternalDownloadLink href={PRINT_AGENT_WKHTMLTOPDF_URL}>
                    wkhtmltopdf (Windows x64)
                  </ExternalDownloadLink>
                  {" — "}
                  one-time install so receipts render to PDF. The build picks it up from{" "}
                  <code className="text-[11px]">Program Files\wkhtmltopdf</code> automatically.
                </li>
                <li>
                  <ExternalDownloadLink href={PRINT_AGENT_SUMATRA_PDF_URL}>
                    SumatraPDF (free)
                  </ExternalDownloadLink>
                  {" — "}
                  optional manual install. <strong>BUILD-AND-INSTALL</strong> downloads and bundles it into the
                  Print Agent folder automatically — you should not need a separate copy step.
                </li>
              </ul>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleDownloadSource()}
                disabled={downloadingSource || !sourceAvailable}
                className="theme-primary-btn rounded-lg px-4 py-2 text-sm font-medium disabled:opacity-50"
              >
                {downloadingSource ? "Downloading…" : "Download build package (source)"}
              </button>
              {dotnetAvailable ? (
                <button
                  type="button"
                  onClick={() => void handleDownloadDotnet()}
                  disabled={downloadingDotnet}
                  className="theme-btn-secondary rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50"
                >
                  {downloadingDotnet ? "Downloading…" : "Download ready installer (zip)"}
                </button>
              ) : null}
            </div>

            {!sourceAvailable ? (
              <p className="theme-subtext mt-2 text-xs text-amber-800">
                Source package is missing from this deployment. Redeploy the frontend with the{" "}
                <code className="text-[11px]">print-agent-dotnet</code> folder included.
              </p>
            ) : (
              <div className="theme-subtext mt-3 space-y-2 text-xs">
                <p className="theme-heading text-xs font-medium text-[var(--theme-heading)]">
                  Setup guide (org admin)
                </p>
                <ol className="list-decimal space-y-1.5 pl-4">
                  <li>
                    Optionally install{" "}
                    <ExternalDownloadLink href={PRINT_AGENT_WKHTMLTOPDF_URL}>wkhtmltopdf</ExternalDownloadLink>{" "}
                    once for receipt rendering (recommended before build).
                  </li>
                  <li>
                    {dotnetAvailable ? (
                      <>
                        Prefer <strong>Download ready installer (zip)</strong> when shown — unzip and run the
                        install script as Administrator (no .NET SDK). Sumatra is included in the zip.
                      </>
                    ) : (
                      <>
                        Click <strong>Download build package (source)</strong>, unzip, open{" "}
                        <code className="text-[11px]">print-agent-dotnet</code>, install the{" "}
                        <ExternalDownloadLink href={PRINT_AGENT_DOTNET_SDK_URL}>.NET 8 SDK</ExternalDownloadLink>
                        , then double‑click <code className="text-[11px]">BUILD-AND-INSTALL.bat</code> and allow
                        Administrator. Wait for <strong>SUCCESS</strong>. That step publishes the agent,{" "}
                        <strong>downloads Sumatra into the agent folder</strong>, and starts the Windows service.
                      </>
                    )}
                  </li>
                  <li>
                    Click <strong>Check health</strong> below on the till PC — the response should include{" "}
                    <code className="text-[11px]">&quot;sumatra_available&quot;: true</code> and{" "}
                    <code className="text-[11px]">&quot;version&quot;: &quot;0.5.0&quot;</code> (or newer). Or open{" "}
                    <ExternalDownloadLink href={printAgentHealthUrl(agentForm)}>
                      {printAgentHealthUrl(agentForm)}
                    </ExternalDownloadLink>{" "}
                    in a browser on that same PC.
                  </li>
                  <li>
                    Back here: choose the preferred printer → <strong>Test connection</strong> →{" "}
                    <strong>Save</strong>.
                  </li>
                </ol>
                <p className="mt-2 text-[11px] text-slate-600">
                  If health still shows Sumatra missing (rare offline/firewall tills), re-run{" "}
                  <code className="text-[11px]">BUILD-AND-INSTALL.bat</code>, or as Administrator:{" "}
                  <code className="text-[11px]">.\scripts\configure-sumatra.ps1</code>.
                </p>
                <p>
                  Full notes are in <code className="text-[11px]">BUILD.md</code> inside the zip. The agent
                  listens on <code className="text-[11px]">http://127.0.0.1:9247</code>.
                </p>
                {!dotnetAvailable ? (
                  <p>
                    After the first successful build, place{" "}
                    <code className="text-[11px]">CentrixPrintAgent-win-x64.zip</code> on the server (
                    <code className="text-[11px]">PRINT_AGENT_DOTNET_URL</code> or{" "}
                    <code className="text-[11px]">print-agent-dotnet/publish/</code>) so other tills can use{" "}
                    <strong>Download ready installer</strong> without rebuilding.
                  </p>
                ) : (
                  <p>
                    A ready installer is already on this server — use{" "}
                    <strong>Download ready installer (zip)</strong> on other tills (no .NET SDK needed).
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap gap-2">
        {canEdit ? (
          <PrimaryButton type="submit" disabled={saving}>
            {saving ? "Saving…" : saved ? "Saved" : "Save settings"}
          </PrimaryButton>
        ) : null}
        {provider === "agent" ? (
          <>
        <button
          type="button"
          onClick={() => void handleTestConnection()}
              disabled={checking}
          className="theme-btn-secondary rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
              {checking ? "Checking…" : "Test connection"}
        </button>
        <button
          type="button"
          onClick={() => void handleCheckHealth()}
          disabled={checking}
          className="theme-btn-secondary rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
          {checking ? "Checking…" : "Check health"}
        </button>
        <button
          type="button"
          onClick={() => void handleTestPrint()}
              disabled={testPrinting || checking}
          className="theme-btn-secondary rounded-lg border px-4 py-2 text-sm font-medium disabled:opacity-50"
        >
              {testPrinting ? "Printing…" : "Test print"}
        </button>
          </>
        ) : null}
      </div>
    </form>
  );
}
