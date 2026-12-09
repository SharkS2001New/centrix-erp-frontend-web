import { describe, expect, it } from "vitest";
import {
  emptyReturnLineFromSaleItem,
  normalizeReturnImeiQuery,
  salesReturnSearchParams,
} from "./customer-returns-shared";

describe("customer return IMEI lookup", () => {
  it("normalizes a formatted 15-digit IMEI", () => {
    expect(normalizeReturnImeiQuery("123 456-789 012345")).toBe("123456789012345");
    expect(normalizeReturnImeiQuery("123456")).toBeNull();
  });

  it("searches sales by the IMEI and includes serialized sale lines", () => {
    expect(salesReturnSearchParams("123 456-789 012345")).toMatchObject({
      q: "123456789012345",
      with_items: 1,
    });
  });

  it("retains the serialized unit on a return line", () => {
    const serialUnit = { id: 8, imei: "123456789012345" };

    expect(emptyReturnLineFromSaleItem({
      sale_item_id: 4,
      product_code: "PHONE",
      quantity_sold: 1,
      serial_unit: serialUnit,
    }).serial_unit).toBe(serialUnit);
  });

  it("keeps the selected size on a return line", () => {
    const line = emptyReturnLineFromSaleItem({
      product_code: "DRESS-22",
      product: { product_name: "Dress", style_code: "DRESS", size_label: "22" },
    });

    expect(line).toMatchObject({
      product_name: "Dress (Size 22)",
      style_code: "DRESS",
      size_label: "22",
    });
  });
});
