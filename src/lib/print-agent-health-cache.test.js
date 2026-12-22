import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkPrintAgentHealth,
  clearPrintAgentHealthCache,
  invalidatePrintAgentHealth,
  isPrintAgentRecentlyHealthy,
  markPrintAgentHealthy,
} from "@/lib/print-agent";

const config = {
  enabled: true,
  baseUrl: "http://127.0.0.1:9247",
  printerName: "",
  requireAgent: false,
  fallbackToBrowser: true,
  copies: 1,
};

describe("print agent health cache", () => {
  beforeEach(() => {
    clearPrintAgentHealthCache();
    vi.unstubAllGlobals();
  });

  it("treats a recent healthy mark as warm", () => {
    expect(isPrintAgentRecentlyHealthy(config)).toBe(false);
    markPrintAgentHealthy(config, { ok: true, version: "1" });
    expect(isPrintAgentRecentlyHealthy(config)).toBe(true);
  });

  it("invalidates after a failed print path", () => {
    markPrintAgentHealthy(config);
    invalidatePrintAgentHealth(config);
    expect(isPrintAgentRecentlyHealthy(config)).toBe(false);
  });

  it("reports when renderers or printers are missing from the health response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        text: async () =>
          JSON.stringify({
            ok: true,
            wkhtmltopdf_available: true,
            wkhtmltopdf_path: "C:\\PrintAgent\\tools\\wkhtmltopdf\\bin\\wkhtmltopdf.exe",
            sumatra_available: true,
            sumatra_path: "C:\\PrintAgent\\tools\\SumatraPDF\\SumatraPDF.exe",
            printer_count: 0,
            print_ready: false,
            printers: [],
          }),
      })),
    );

    const health = await checkPrintAgentHealth(config, { bypassCache: true });

    expect(health).toMatchObject({
      ok: true,
      wkhtmltopdfAvailable: true,
      wkhtmltopdfPath: "C:\\PrintAgent\\tools\\wkhtmltopdf\\bin\\wkhtmltopdf.exe",
      sumatraAvailable: true,
      printReady: false,
      printers: [],
    });
  });

  it("maps a selected Bluetooth printer from health", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        text: async () =>
          JSON.stringify({
            ok: true,
            wkhtmltopdf_available: true,
            sumatra_available: false,
            printer_count: 1,
            print_ready: true,
            printers: ["Bluetooth: XP-58 (00:11:22:33:44:55)"],
            bluetooth_available: true,
            bluetooth_printer: "Bluetooth: XP-58 (00:11:22:33:44:55)",
            bluetooth_address: "00:11:22:33:44:55",
            bluetooth_paper_width_mm: 58,
            bluetooth_printable_dots: 384,
            wkhtmltoimage_available: true,
          }),
      })),
    );

    const health = await checkPrintAgentHealth(config, { bypassCache: true });
    expect(health).toMatchObject({
      printReady: true,
      bluetoothAvailable: true,
      bluetoothPrinter: "Bluetooth: XP-58 (00:11:22:33:44:55)",
      bluetoothAddress: "00:11:22:33:44:55",
      bluetoothPaperWidthMm: 58,
      bluetoothPrintableDots: 384,
      wkhtmltoimageAvailable: true,
    });
  });
});
