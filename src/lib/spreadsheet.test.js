import ExcelJS from "exceljs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  downloadExcelFromObjects,
  downloadExcelFromRows,
  readExcelFile,
} from "@/lib/spreadsheet";

describe("Excel compatibility", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("reads imported workbook rows", async () => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Products");
    sheet.addRow(["Product", "Size"]);
    sheet.addRow(["Shirt", "M"]);
    const buffer = await workbook.xlsx.writeBuffer();

    await expect(readExcelFile({ arrayBuffer: async () => buffer })).resolves.toEqual([
      { Product: "Shirt", Size: "M" },
    ]);
  });

  it.each([
    ["objects", () => downloadExcelFromObjects("products.xlsx", "Products", [{ Product: "Shirt", Size: "M" }])],
    ["rows", () => downloadExcelFromRows("products.xlsx", "Products", [["Product", "Size"], ["Shirt", "M"]])],
  ])("exports %s as a readable workbook", async (_, download) => {
    const createUrl = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
    const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockImplementation(() => {});
    const anchor = { click: vi.fn() };
    vi.stubGlobal("document", { createElement: vi.fn(() => anchor) });

    await download();

    expect(anchor.download).toBe("products.xlsx");
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(revokeUrl).toHaveBeenCalledWith("blob:test");
    const blob = createUrl.mock.calls[0][0];
    await expect(readExcelFile(blob)).resolves.toEqual([{ Product: "Shirt", Size: "M" }]);
  });
});
