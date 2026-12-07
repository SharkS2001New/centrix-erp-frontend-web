import { beforeEach, describe, expect, it, vi } from "vitest";

const scope = vi.hoisted(() => ({ orgId: "4" }));
const memory = vi.hoisted(() => new Map());

vi.mock("@/lib/organization-scope", () => ({
  activeOrganizationId: () => scope.orgId,
}));

const sessionStorage = {
  getItem: (key) => (memory.has(key) ? memory.get(key) : null),
  setItem: (key, value) => memory.set(key, value),
  removeItem: (key) => memory.delete(key),
};
vi.stubGlobal("window", { sessionStorage });
vi.stubGlobal("sessionStorage", sessionStorage);

import {
  clearPosLastReceipt,
  readPosLastReceipt,
  rememberPosLastReceipt,
} from "./pos-last-receipt";

describe("POS last receipt organization scope", () => {
  beforeEach(() => {
    scope.orgId = "4";
    memory.clear();
  });

  it("does not reprint a receipt stored for another organization", () => {
    rememberPosLastReceipt(7, 3, {
      id: 90,
      order_num: "S-90",
      kra_response: { invoice_number: "INV-90" },
    });

    scope.orgId = "8";
    expect(readPosLastReceipt(7, 3)).toBeNull();

    rememberPosLastReceipt(7, 3, { id: 91, order_num: "S-91" });
    expect(readPosLastReceipt(7, 3)?.id).toBe(91);

    scope.orgId = "4";
    expect(readPosLastReceipt(7, 3)?.order_num).toBe("S-90");
    clearPosLastReceipt(7, 3);
    expect(readPosLastReceipt(7, 3)).toBeNull();
    scope.orgId = "8";
    expect(readPosLastReceipt(7, 3)?.id).toBe(91);
  });
});
