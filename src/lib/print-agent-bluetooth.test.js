import http from "node:http";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkPrintAgentHealth,
  clearPrintAgentHealthCache,
  forgetPrintAgentBluetoothDevice,
  listPrintAgentBluetoothDevices,
  selectPrintAgentBluetoothDevice,
  testPrintAgentBluetooth,
} from "@/lib/print-agent";

const config = {
  enabled: true,
  baseUrl: "http://127.0.0.1:9247",
  printerName: "",
  requireAgent: false,
  fallbackToBrowser: true,
  copies: 1,
};

describe("print agent bluetooth client", () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
  });

  it("lists paired devices without a scan timeout path by default", async () => {
    const fetchMock = vi.fn(async (url) => ({
      ok: true,
      text: async () =>
        JSON.stringify({
          ok: true,
          devices: [{ address: "00:11:22:33:44:55", name: "XP-58", paired: true }],
        }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const result = await listPrintAgentBluetoothDevices(config);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:9247/v1/bluetooth/devices",
      expect.objectContaining({ method: "GET" }),
    );
    expect(result.devices[0].name).toBe("XP-58");
  });

  it("scans with scan=1", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      text: async () => JSON.stringify({ ok: true, devices: [] }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    await listPrintAgentBluetoothDevices(config, { scan: true });
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://127.0.0.1:9247/v1/bluetooth/devices?scan=1",
    );
  });

  it("selects a device and sends a test print", async () => {
    const fetchMock = vi.fn(async (url, init) => ({
      ok: true,
      text: async () =>
        JSON.stringify({
          ok: true,
          printer_name: "Bluetooth: XP-58 (00:11:22:33:44:55)",
          body: init?.body,
        }),
    }));
    vi.stubGlobal("fetch", fetchMock);

    const selected = await selectPrintAgentBluetoothDevice(
      { address: "00:11:22:33:44:55", name: "XP-58", paperWidthMm: 58, printableDots: 384 },
      config,
    );
    expect(selected.printer_name).toContain("Bluetooth:");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      address: "00:11:22:33:44:55",
      name: "XP-58",
      paper_width_mm: 58,
      printable_dots: 384,
    });

    await testPrintAgentBluetooth(config);
    expect(fetchMock.mock.calls[1][0]).toBe(
      "http://127.0.0.1:9247/v1/bluetooth/test-print",
    );
  });

  it("talks to a live mock print agent over HTTP", async () => {
    clearPrintAgentHealthCache();
    const state = {
      selected: null,
      paper: 80,
      dots: 576,
      lastTest: false,
    };
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://127.0.0.1");
      const send = (status, body) => {
        res.writeHead(status, { "Content-Type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (req.method === "GET" && url.pathname === "/v1/health") {
        send(200, {
          ok: true,
          version: "0.5.0",
          print_ready: Boolean(state.selected),
          printers: state.selected
            ? [`Bluetooth: ${state.selected.name} (${state.selected.address})`]
            : [],
          bluetooth_available: true,
          bluetooth_printer: state.selected
            ? `Bluetooth: ${state.selected.name} (${state.selected.address})`
            : null,
          bluetooth_address: state.selected?.address ?? null,
          bluetooth_paper_width_mm: state.paper,
          bluetooth_printable_dots: state.dots,
          wkhtmltopdf_available: true,
          wkhtmltoimage_available: true,
          sumatra_available: false,
        });
        return;
      }
      if (req.method === "GET" && url.pathname === "/v1/bluetooth/devices") {
        send(200, {
          ok: true,
          available: true,
          devices: [{ address: "00:11:22:33:44:55", name: "XP-58", paired: true }],
          selected_address: state.selected?.address ?? "",
          paper_width_mm: state.paper,
          printable_dots: state.dots,
        });
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/bluetooth/select") {
        let raw = "";
        req.on("data", (chunk) => {
          raw += chunk;
        });
        req.on("end", () => {
          const body = JSON.parse(raw || "{}");
          state.selected = { address: body.address, name: body.name };
          state.paper = Number(body.paper_width_mm) || 80;
          state.dots = Number(body.printable_dots) || 576;
          send(200, {
            ok: true,
            printer_name: `Bluetooth: ${body.name} (${body.address})`,
            address: body.address,
            paper_width_mm: state.paper,
            printable_dots: state.dots,
          });
        });
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/bluetooth/test-print") {
        if (!state.selected) {
          send(500, { ok: false, message: "Select a Bluetooth printer first." });
          return;
        }
        state.lastTest = true;
        send(200, { ok: true, message: "Bluetooth test page sent." });
        return;
      }
      if (req.method === "POST" && url.pathname === "/v1/bluetooth/forget") {
        state.selected = null;
        send(200, { ok: true });
        return;
      }
      send(404, { ok: false, message: "Not found" });
    });

    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { port } = server.address();
    const liveConfig = { ...config, baseUrl: `http://127.0.0.1:${port}` };

    try {
      const listed = await listPrintAgentBluetoothDevices(liveConfig, { scan: true });
      expect(listed.devices[0].name).toBe("XP-58");

      const selected = await selectPrintAgentBluetoothDevice(
        { address: "00:11:22:33:44:55", name: "XP-58", paperWidthMm: 58, printableDots: 384 },
        liveConfig,
      );
      expect(selected.printable_dots).toBe(384);

      const health = await checkPrintAgentHealth(liveConfig, { bypassCache: true });
      expect(health.bluetoothPrinter).toContain("XP-58");
      expect(health.printReady).toBe(true);

      await testPrintAgentBluetooth(liveConfig);
      expect(state.lastTest).toBe(true);

      await forgetPrintAgentBluetoothDevice(liveConfig);
      const after = await checkPrintAgentHealth(liveConfig, { bypassCache: true });
      expect(after.bluetoothPrinter).toBeNull();
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});
