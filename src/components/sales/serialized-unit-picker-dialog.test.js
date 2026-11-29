import { describe, expect, it } from "vitest";
import { filterSerializedUnitsByImei } from "./serialized-unit-picker-dialog";

describe("filterSerializedUnitsByImei", () => {
  const units = [
    { id: 1, imei: "356789012345678", imei_2: "867530900000001" },
    { id: 2, imei: "356789012345679" },
  ];

  it("matches primary or secondary IMEI digits", () => {
    expect(filterSerializedUnitsByImei(units, "356 789 012345679")).toEqual([
      units[1],
    ]);
    expect(filterSerializedUnitsByImei(units, "867530900000001")).toEqual([
      units[0],
    ]);
  });

  it("shows all units for an empty query and none for non-IMEI text", () => {
    expect(filterSerializedUnitsByImei(units, "")).toEqual(units);
    expect(filterSerializedUnitsByImei(units, "not-an-imei")).toEqual([]);
  });
});
