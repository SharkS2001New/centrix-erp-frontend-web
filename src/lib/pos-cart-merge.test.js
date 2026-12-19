import { describe, expect, it } from "vitest";
import {
  applyCartMutationResponse,
  applyInPlaceLineSwap,
  applyOptimisticCartMutation,
  buildOptimisticCartLine,
  cartLineMatchesRef,
  cartLineRef,
  collapseCombineableCartLines,
  dedupeSkuLinesAfterInPlaceEdit,
  filterCartLinesExcludedRefs,
  filterCartLinesExcludedProductCodes,
  findMergeableCartLine,
  findCartLineForEdit,
  findModeConvertibleCartLine,
  isOptimisticAddAlreadyPainted,
  mergePreservedOptimisticLines,
  preserveUntouchedCartLines,
  preserveClientLineSkuAfterMutation,
  revertOptimisticCartMutation,
} from "@/lib/pos-cart-merge";

describe("cartLineRef", () => {
  it("falls back to id when update_code is blank", () => {
    expect(cartLineRef({ id: 42, update_code: "" })).toBe(42);
    expect(cartLineRef({ id: 42, update_code: "   " })).toBe(42);
    expect(cartLineRef({ id: 42, update_code: "CLU-X" })).toBe("CLU-X");
  });

  it("prefers client_line_id over id", () => {
    expect(
      cartLineRef({ id: "pending-1", client_line_id: "cli-9", update_code: "" }),
    ).toBe("cli-9");
  });
});

describe("findMergeableCartLine package-unit preservation", () => {
  const product = { product_code: "CARTON", sell_on_retail: true };
  const computed = {
    isRetail: true,
    retailPackageOnly: false,
    retailPackageQuantity: true,
    retailQuantityUnit: "middle",
  };

  it("does not merge retail lines with a different selected package unit", () => {
    const fullCarton = {
      id: 1,
      product_code: "CARTON",
      on_wholesale_retail: 1,
      retail_measure_level: "full",
    };
    expect(
      findMergeableCartLine(
        [fullCarton],
        "CARTON",
        computed,
        {},
        false,
        null,
        product,
      ),
    ).toBeNull();
  });

  it("merges selected package quantities only into the same unit", () => {
    const dozen = {
      id: 2,
      product_code: "CARTON",
      on_wholesale_retail: 1,
      retail_measure_level: "middle",
    };
    expect(
      findMergeableCartLine(
        [dozen],
        "CARTON",
        computed,
        {},
        false,
        null,
        product,
      ),
    ).toBe(dozen);
  });
});

describe("isOptimisticAddAlreadyPainted", () => {
  const kamande = {
    id: "pending-k",
    product_code: "KAMANDE",
    on_wholesale_retail: 0,
    _optimistic: true,
  };

  it("treats this commit as painted after pending-fresh remints the token", () => {
    expect(
      isOptimisticAddAlreadyPainted({
        paintedOptimisticLine: { ...kamande, id: "pending-old" },
        liveLines: [{ ...kamande, id: "pending-k", update_code: "CLU-K" }],
        productCode: "KAMANDE",
        onWholesaleRetail: 0,
        combineIdenticalLines: false,
      }),
    ).toBe(true);
  });

  it("allows a later same-SKU add when combine is off and this commit has not painted", () => {
    expect(
      isOptimisticAddAlreadyPainted({
        paintedOptimisticLine: null,
        liveLines: [kamande],
        productCode: "KAMANDE",
        onWholesaleRetail: 0,
        combineIdenticalLines: false,
      }),
    ).toBe(false);
  });

  it("blocks a second paint of the same add when combine is on", () => {
    expect(
      isOptimisticAddAlreadyPainted({
        paintedOptimisticLine: null,
        liveLines: [kamande],
        productCode: "KAMANDE",
        onWholesaleRetail: 0,
        combineIdenticalLines: true,
      }),
    ).toBe(true);
  });
});

describe("cartLineMatchesRef", () => {
  it("matches after optimistic id remint via client_line_id", () => {
    const live = {
      id: 99,
      update_code: "CLU-99",
      client_line_id: "cli-swap",
      product_code: "A",
    };
    expect(cartLineMatchesRef(live, "cli-swap")).toBe(true);
    expect(cartLineMatchesRef(live, "pending-old")).toBe(false);
    expect(
      cartLineMatchesRef(live, {
        id: "pending-old",
        client_line_id: "cli-swap",
        update_code: "pending-old",
      }),
    ).toBe(true);
  });

  it("matches string target against update_code", () => {
    expect(
      cartLineMatchesRef(
        { id: 1, update_code: "CLU-1", product_code: "X" },
        "CLU-1",
      ),
    ).toBe(true);
  });
});

describe("findCartLineForEdit", () => {
  it("resolves by client_line_id after remint", () => {
    const lines = [
      {
        id: 88,
        update_code: "CLU-88",
        client_line_id: "cli-kamande",
        product_code: "KAM-25",
        on_wholesale_retail: 0,
        quantity: 50,
      },
    ];
    const found = findCartLineForEdit(lines, {
      id: "pending-1",
      client_line_id: "cli-kamande",
      product_code: "KAM-25",
      on_wholesale_retail: 0,
    });
    expect(found?.id).toBe(88);
  });

  it("falls back to product_code when ids diverge", () => {
    const lines = [
      {
        id: 10,
        product_code: "KAM-25",
        on_wholesale_retail: 0,
        quantity: 50,
      },
    ];
    const found = findCartLineForEdit(lines, {
      id: "stale",
      product_code: "KAM-25",
      on_wholesale_retail: 0,
      quantity: 50,
    });
    expect(found?.id).toBe(10);
  });
});

describe("mergePreservedOptimisticLines", () => {
  it("keeps pending optimistic rows the server cart does not have yet", () => {
    const server = [{ id: 1, product_code: "A", on_wholesale_retail: 0, amount: 100 }];
    const prev = [
      { id: 1, product_code: "A", on_wholesale_retail: 0, amount: 100 },
      {
        id: "pending-2",
        product_code: "B",
        on_wholesale_retail: 0,
        amount: 250,
        _optimistic: true,
      },
    ];
    const merged = mergePreservedOptimisticLines(server, prev);
    expect(merged).toHaveLength(2);
    expect(merged[1].product_code).toBe("B");
    expect(merged[1]._optimistic).toBe(true);
  });

  it("drops optimistic once the server has the same SKU flag", () => {
    const server = [
      { id: 9, product_code: "B", on_wholesale_retail: 0, amount: 250 },
    ];
    const prev = [
      {
        id: "pending-2",
        product_code: "B",
        on_wholesale_retail: 0,
        amount: 250,
        _optimistic: true,
      },
    ];
    expect(mergePreservedOptimisticLines(server, prev)).toEqual(server);
  });

  it("drops pending optimistic when server returns the new SKU under another mode flag", () => {
    // After DELETE Banjab → add Kamande: TemporaryCart may flip retail flag on POST.
    const server = [
      { id: 9, product_code: "KAMANDE", on_wholesale_retail: 1, quantity: 4, amount: 100 },
    ];
    const prev = [
      {
        id: "pending-k",
        product_code: "KAMANDE",
        on_wholesale_retail: 0,
        quantity: 4,
        amount: 100,
        _optimistic: true,
      },
    ];
    expect(mergePreservedOptimisticLines(server, prev)).toEqual(server);
  });

  it("keeps intentional bags+kg when combine is on and SKU was already on the cart", () => {
    const server = [
      { id: 1, product_code: "SUGAR", on_wholesale_retail: 0, quantity: 1, amount: 140 },
      { id: 2, product_code: "SUGAR", on_wholesale_retail: 1, quantity: 25, amount: 3600 },
    ];
    const prev = [
      { id: 1, product_code: "SUGAR", on_wholesale_retail: 0, quantity: 1, amount: 140 },
      {
        id: "pending-kg",
        product_code: "SUGAR",
        on_wholesale_retail: 1,
        quantity: 25,
        amount: 3600,
        _optimistic: true,
      },
    ];
    const merged = mergePreservedOptimisticLines(server, prev);
    expect(merged).toHaveLength(2);
    expect(merged.every((line) => !line._optimistic)).toBe(true);
  });

  it("keeps optimistic opposite-mode SKU while its POST is still in flight", () => {
    const server = [
      { id: 1, product_code: "SUGAR", on_wholesale_retail: 0, quantity: 1, amount: 140 },
    ];
    const prev = [
      { id: 1, product_code: "SUGAR", on_wholesale_retail: 0, quantity: 1, amount: 140 },
      {
        id: "pending-kg",
        product_code: "SUGAR",
        on_wholesale_retail: 1,
        quantity: 25,
        amount: 3600,
        _optimistic: true,
      },
    ];
    const merged = mergePreservedOptimisticLines(server, prev);
    expect(merged).toHaveLength(2);
    expect(merged.some((line) => line._optimistic && line.on_wholesale_retail === 1)).toBe(true);
  });

  it("does not drop a recycled TemporaryCart id when exclusion is product-scoped", () => {
    const excluded = new Set(["CLU-B::BANJAB"]);
    const server = [
      { id: 1, update_code: "CLU-A", product_code: "SUGAR", on_wholesale_retail: 0, amount: 100 },
      // Same CLU as deleted Banjab, now assigned to Kamande on the server.
      { id: 2, update_code: "CLU-B", product_code: "KAMANDE", on_wholesale_retail: 0, amount: 50 },
    ];
    const prev = [
      { id: 1, update_code: "CLU-A", product_code: "SUGAR", on_wholesale_retail: 0, amount: 100 },
      {
        id: "pending-k",
        product_code: "KAMANDE",
        on_wholesale_retail: 0,
        amount: 50,
        _optimistic: true,
      },
    ];
    const merged = mergePreservedOptimisticLines(server, prev, { excludedLineRefs: excluded });
    expect(merged.map((line) => line.product_code).sort()).toEqual(["KAMANDE", "SUGAR"]);
    expect(merged.every((line) => !line._optimistic)).toBe(true);
  });

  it("keeps a second same-SKU optimistic when combine is off", () => {
    const server = [
      { id: 1, product_code: "SUGAR", quantity: 2, amount: 280, on_wholesale_retail: 0 },
    ];
    const prev = [
      { id: 1, product_code: "SUGAR", quantity: 2, amount: 280, on_wholesale_retail: 0 },
      {
        id: "pending-10",
        product_code: "SUGAR",
        quantity: 10,
        amount: 1300,
        on_wholesale_retail: 0,
        _optimistic: true,
      },
    ];
    const merged = mergePreservedOptimisticLines(server, prev, {
      combineIdenticalLines: false,
    });
    expect(merged).toHaveLength(2);
    expect(merged.map((line) => line.quantity)).toEqual([2, 10]);
    expect(merged[1]._optimistic).toBe(true);
  });

  it("drops the matching optimistic after a combine-off POST lands", () => {
    const server = [
      { id: 1, product_code: "SUGAR", quantity: 2, amount: 280, on_wholesale_retail: 0 },
      { id: 2, product_code: "SUGAR", quantity: 10, amount: 1300, on_wholesale_retail: 0 },
    ];
    const prev = [
      { id: 1, product_code: "SUGAR", quantity: 2, amount: 280, on_wholesale_retail: 0 },
      {
        id: "pending-10",
        product_code: "SUGAR",
        quantity: 10,
        amount: 1300,
        on_wholesale_retail: 0,
        _optimistic: true,
      },
    ];
    const merged = mergePreservedOptimisticLines(server, prev, {
      combineIdenticalLines: false,
    });
    expect(merged).toHaveLength(2);
    expect(merged.every((line) => !line._optimistic)).toBe(true);
    expect(merged.map((line) => line.quantity)).toEqual([2, 10]);
  });

  it("collapses duplicate server rows for the same SKU", () => {
    const server = [
      { id: 1, product_code: "BANJAB", quantity: 2, amount: 7000, on_wholesale_retail: 0 },
      { id: 2, product_code: "BANJAB", quantity: 2, amount: 7000, on_wholesale_retail: 0 },
    ];
    const merged = mergePreservedOptimisticLines(server, []);
    expect(merged).toHaveLength(1);
    expect(merged[0].quantity).toBe(4);
    expect(merged[0].amount).toBe(14000);
  });

  it("drops server rows excluded while DELETE is still in flight", () => {
    const excluded = new Set(["CLU-B"]);
    const server = [
      { id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 },
      { id: 2, update_code: "CLU-B", product_code: "B", on_wholesale_retail: 0, amount: 50 },
    ];
    const prev = [{ id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 }];
    const merged = mergePreservedOptimisticLines(server, prev, { excludedLineRefs: excluded });
    expect(merged.map((line) => line.product_code)).toEqual(["A"]);
  });
});

describe("applyInPlaceLineSwap", () => {
  it("replaces the target row and removes an exact duplicate SKU", () => {
    const lines = [
      {
        id: 1,
        update_code: "L1",
        product_code: "OLD",
        on_wholesale_retail: 0,
        quantity: 2,
        unit_price: 10,
        amount: 20,
      },
      {
        id: 2,
        update_code: "L2",
        product_code: "NEW",
        on_wholesale_retail: 0,
        quantity: 3,
        unit_price: 15,
        amount: 45,
      },
    ];
    const nextLine = {
      id: 1,
      update_code: "L1",
      product_code: "NEW",
      on_wholesale_retail: 0,
      quantity: 2,
      unit_price: 15,
      amount: 30,
    };
    const { lines: result, idx } = applyInPlaceLineSwap(lines, {
      targetLine: lines[0],
      nextLine,
    });
    expect(idx).toBe(0);
    expect(result).toHaveLength(1);
    expect(result[0].product_code).toBe("NEW");
    expect(Number(result[0].quantity)).toBe(2);
  });

  it("keeps an existing same-SKU sibling when combine is off", () => {
    const lines = [
      {
        id: 1,
        update_code: "L1",
        product_code: "RICE",
        on_wholesale_retail: 0,
        quantity: 1,
        unit_price: 10,
        amount: 10,
      },
      {
        id: 2,
        update_code: "L2",
        product_code: "SUGAR",
        on_wholesale_retail: 0,
        quantity: 2,
        unit_price: 100,
        amount: 200,
      },
    ];
    const nextLine = {
      id: 1,
      update_code: "L1",
      product_code: "SUGAR",
      on_wholesale_retail: 0,
      quantity: 10,
      unit_price: 130,
      amount: 1300,
    };
    const { lines: result } = applyInPlaceLineSwap(lines, {
      targetLine: lines[0],
      nextLine,
      combineIdenticalLines: false,
    });
    expect(result).toHaveLength(2);
    expect(result.map((line) => line.quantity).sort((a, b) => a - b)).toEqual([2, 10]);
  });
});

describe("filterCartLinesExcludedRefs", () => {
  it("removes lines matching any identity key in the exclusion set", () => {
    const excluded = new Set(["CLU-B", "cli-9"]);
    const lines = [
      { id: 1, update_code: "CLU-A", product_code: "A" },
      { id: 2, update_code: "CLU-B", client_line_id: "cli-9", product_code: "B" },
      { id: 3, update_code: "CLU-C", product_code: "C" },
    ];
    expect(filterCartLinesExcludedRefs(lines, excluded).map((line) => line.product_code)).toEqual([
      "A",
      "C",
    ]);
  });

  it("scopes product-coded exclusions so recycled TemporaryCart ids stay", () => {
    const excluded = new Set(["CLU-B::BANJAB"]);
    const lines = [
      { id: 1, update_code: "CLU-A", product_code: "SUGAR" },
      { id: 2, update_code: "CLU-B", product_code: "KAMANDE" },
    ];
    expect(filterCartLinesExcludedRefs(lines, excluded).map((line) => line.product_code)).toEqual([
      "SUGAR",
      "KAMANDE",
    ]);
  });
});

describe("collapseCombineableCartLines", () => {
  it("merges duplicate SKU rows and sums qty/amount", () => {
    const lines = [
      { product_code: "BANJAB", quantity: 2, amount: 7000, on_wholesale_retail: 0 },
      { product_code: "BANJAB", quantity: 2, amount: 7000, on_wholesale_retail: 0 },
      { product_code: "SUGAR", quantity: 1, amount: 140, on_wholesale_retail: 0 },
    ];
    const collapsed = collapseCombineableCartLines(lines);
    expect(collapsed).toHaveLength(2);
    const banjab = collapsed.find((line) => line.product_code === "BANJAB");
    expect(banjab.quantity).toBe(4);
    expect(banjab.amount).toBe(14000);
  });

  it("keeps mixture components separate from each other and ordinary lines", () => {
    const lines = [
      { product_code: "PERFUME", quantity: 1, amount: 50, on_wholesale_retail: 1 },
      {
        product_code: "PERFUME",
        quantity: 0.5,
        amount: 50,
        on_wholesale_retail: 1,
        mixture_group_id: "mix-one",
      },
      {
        product_code: "PERFUME",
        quantity: 0.25,
        amount: 25,
        on_wholesale_retail: 1,
        mixture_group_id: "mix-two",
      },
    ];

    expect(collapseCombineableCartLines(lines)).toHaveLength(3);
    expect(
      findMergeableCartLine(
        [lines[1]],
        "PERFUME",
        { isRetail: true },
        {},
        false,
        null,
        { sell_on_retail: true, sell_by_amount: true },
      ),
    ).toBeNull();
  });

  it("does not merge service lines assigned to different labourers", () => {
    const lines = [
      {
        product_code: "CAR-WRAP",
        quantity: 1,
        amount: 100,
        on_wholesale_retail: 0,
        service_laborer_id: 11,
      },
      {
        product_code: "CAR-WRAP",
        quantity: 1,
        amount: 100,
        on_wholesale_retail: 0,
        service_laborer_id: 22,
      },
      {
        product_code: "CAR-WRAP",
        quantity: 1,
        amount: 100,
        on_wholesale_retail: 0,
        service_laborer_id: 11,
      },
    ];

    const collapsed = collapseCombineableCartLines(lines);
    expect(collapsed).toHaveLength(2);
    expect(
      collapsed.find((line) => line.service_laborer_id === 11).quantity,
    ).toBe(2);
  });

  it("keeps service lines with different material usage separate", () => {
    const lines = [
      {
        product_code: "HAIR-WASH",
        quantity: 1,
        amount: 100,
        on_wholesale_retail: 0,
        service_components_used: [{ product_code: "SHAMPOO", quantity: 0.1 }],
      },
      {
        product_code: "HAIR-WASH",
        quantity: 1,
        amount: 100,
        on_wholesale_retail: 0,
        service_components_used: [{ product_code: "SHAMPOO", quantity: 0.2 }],
      },
    ];

    expect(collapseCombineableCartLines(lines)).toHaveLength(2);
    expect(
      findMergeableCartLine(
        lines,
        "HAIR-WASH",
        { isRetail: false },
        {},
        false,
        null,
        { is_service: true },
        {
          serviceComponentsUsed: [
            { product_code: "SHAMPOO", quantity: 0.3 },
          ],
        },
      ),
    ).toBeNull();
  });

  it("keeps service lines with different expenses separate", () => {
    const lines = [
      {
        product_code: "SPA-TREATMENT",
        quantity: 1,
        amount: 100,
        on_wholesale_retail: 0,
        service_expenses: [{ description: "Oil", amount: 20 }],
      },
      {
        product_code: "SPA-TREATMENT",
        quantity: 1,
        amount: 100,
        on_wholesale_retail: 0,
        service_expenses: [{ description: "Towel", amount: 10 }],
      },
    ];

    expect(collapseCombineableCartLines(lines)).toHaveLength(2);
    expect(
      findMergeableCartLine(
        lines,
        "SPA-TREATMENT",
        { isRetail: false },
        {},
        false,
        null,
        { is_service: true },
        { serviceExpenses: [{ description: "Transport", amount: 5 }] },
      ),
    ).toBeNull();
  });
});

describe("applyCartMutationResponse", () => {
  it("preserves other optimistic lines when a full cart is returned", () => {
    const prev = {
      id: 10,
      lines: [
        { id: 1, product_code: "A", on_wholesale_retail: 0, amount: 100 },
        {
          id: "pending-b",
          product_code: "B",
          on_wholesale_retail: 0,
          amount: 50,
          _optimistic: true,
        },
      ],
    };
    const res = {
      id: 10,
      lines: [
        { id: 1, product_code: "A", on_wholesale_retail: 0, amount: 100 },
        { id: 2, product_code: "C", on_wholesale_retail: 0, amount: 75 },
      ],
    };
    const next = applyCartMutationResponse(prev, res);
    expect(next.lines.map((l) => l.product_code).sort()).toEqual(["A", "B", "C"]);
  });

  it("never lowers next_pos_order_num when the server watermark lags local", () => {
    const prev = { id: 10, next_pos_order_num: 42, lines: [{ id: 1, product_code: "A" }] };
    const res = {
      id: 10,
      next_pos_order_num: 39,
      lines: [
        { id: 1, product_code: "A" },
        { id: 2, product_code: "B" },
      ],
    };
    const next = applyCartMutationResponse(prev, res, { extraPosTickets: ["42"] });
    expect(next.next_pos_order_num).toBe(42);
  });

  it("keeps held_order_num and superseded_sale_id when the server response nulls them", () => {
    const prev = {
      id: 10,
      held_order_num: 120,
      superseded_sale_id: 55,
      lines: [{ id: 1, product_code: "A", quantity: 2 }],
    };
    const res = {
      id: 10,
      held_order_num: null,
      superseded_sale_id: null,
      lines: [{ id: 1, product_code: "A", quantity: 1 }],
    };
    const next = applyCartMutationResponse(prev, res);
    expect(next.held_order_num).toBe(120);
    expect(next.superseded_sale_id).toBe(55);
    expect(next.lines[0].quantity).toBe(1);
  });

  it("never resurrects lines excluded by an in-flight DELETE", () => {
    const excluded = new Set(["CLU-B", "2"]);
    const prev = {
      id: 10,
      lines: [{ id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 }],
    };
    const res = {
      id: 10,
      lines: [
        { id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 },
        { id: 2, update_code: "CLU-B", product_code: "B", on_wholesale_retail: 0, amount: 50 },
      ],
    };
    const next = applyCartMutationResponse(prev, res, { excludedLineRefs: excluded });
    expect(next.lines.map((line) => line.product_code)).toEqual(["A"]);
    // Keep exclusion even if a stale POST still lists B — otherwise add-after-delete
    // resurrects the removed row.
    expect(excluded.size).toBe(2);
  });

  it("delete→add does not resurrect removed SKU or twin the new line (product exclusion)", () => {
    // Add 1,2,3 → delete 2 (B) while still pending-* → add Kamande.
    // TemporaryCart POST still returns B under a reminted CLU; product exclusion
    // must drop B and absorb optimistic Kamande (no twin).
    const excludedProductCodes = new Set(["B"]);
    const prev = {
      id: 10,
      update_no: 4,
      lines: [
        { id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 },
        { id: 3, update_code: "CLU-C", product_code: "C", on_wholesale_retail: 0, amount: 40 },
        {
          id: "pending-k",
          product_code: "KAMANDE",
          on_wholesale_retail: 0,
          quantity: 1,
          amount: 140,
          _optimistic: true,
        },
      ],
    };
    const afterKamandePost = {
      id: 10,
      update_no: 5,
      lines: [
        { id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 },
        // Deleted B reminted — must stay excluded by product_code.
        { id: 99, update_code: "CLU-B2", product_code: "B", on_wholesale_retail: 0, amount: 50 },
        { id: 3, update_code: "CLU-C", product_code: "C", on_wholesale_retail: 0, amount: 40 },
        { id: 40, update_code: "CLU-K", product_code: "KAMANDE", on_wholesale_retail: 1, amount: 140 },
      ],
    };
    const next = applyCartMutationResponse(prev, afterKamandePost, {
      excludedProductCodes,
    });
    expect(next.lines.map((l) => l.product_code).sort()).toEqual(["A", "C", "KAMANDE"]);
    expect(next.lines.filter((l) => l.product_code === "KAMANDE")).toHaveLength(1);
    // Product exclusion must survive (stale POSTs) until intentional re-add / F8.
    expect(excludedProductCodes.has("B")).toBe(true);
  });

  it("keeps delete exclusions after the server cart no longer has the deleted line", () => {
    const excluded = new Set(["CLU-B", "2"]);
    const prev = {
      id: 10,
      update_no: 5,
      lines: [{ id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 }],
    };
    const res = {
      id: 10,
      update_no: 6,
      lines: [{ id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 }],
    };
    applyCartMutationResponse(prev, res, { excludedLineRefs: excluded });
    expect(excluded.size).toBe(2);
  });

  it("ignores TemporaryCart payloads with an older update_no", () => {
    const prev = {
      id: 10,
      update_no: 8,
      lines: [
        { id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 },
        { id: 3, update_code: "CLU-C", product_code: "C", on_wholesale_retail: 0, amount: 40 },
      ],
    };
    const stale = {
      id: 10,
      update_no: 7,
      lines: [
        { id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 },
        { id: 2, update_code: "CLU-B", product_code: "B", on_wholesale_retail: 0, amount: 50 },
      ],
    };
    const next = applyCartMutationResponse(prev, stale);
    expect(next.lines.map((line) => line.product_code)).toEqual(["A", "C"]);
    expect(next.update_no).toBe(8);
  });

  it("blocks a stale add from resurrecting a deleted line after DELETE advanced update_no", () => {
    const excluded = new Set(["CLU-B", "2"]);
    const afterDelete = {
      id: 10,
      update_no: 6,
      lines: [{ id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 }],
    };
    const staleAdd = {
      id: 10,
      update_no: 5,
      lines: [
        { id: 1, update_code: "CLU-A", product_code: "A", on_wholesale_retail: 0, amount: 100 },
        { id: 2, update_code: "CLU-B", product_code: "B", on_wholesale_retail: 0, amount: 50 },
        { id: 9, update_code: "CLU-NEW", product_code: "NEW", on_wholesale_retail: 0, amount: 20 },
      ],
    };
    const next = applyCartMutationResponse(afterDelete, staleAdd, {
      excludedLineRefs: excluded,
    });
    expect(next.lines.map((line) => line.product_code)).toEqual(["A"]);
    expect(next.update_no).toBe(6);
  });

  it("keeps separate lines for the same SKU when combine is off (Sugar 2kg vs 10kg)", () => {
    const prev = {
      id: 10,
      lines: [
        {
          id: 1,
          product_code: "SUGAR",
          quantity: 2,
          amount: 280,
          on_wholesale_retail: 0,
        },
      ],
    };
    const res = {
      id: 10,
      lines: [
        { id: 1, product_code: "SUGAR", quantity: 2, amount: 280, on_wholesale_retail: 0 },
        { id: 2, product_code: "SUGAR", quantity: 10, amount: 1300, on_wholesale_retail: 0 },
      ],
    };
    const next = applyCartMutationResponse(prev, res, { combineIdenticalLines: false });
    expect(next.lines).toHaveLength(2);
    expect(next.lines.map((line) => line.quantity)).toEqual([2, 10]);
  });
});

describe("applyOptimisticCartMutation (swap / edit)", () => {
  it("adds a second row for the same SKU when combine is off", () => {
    const prev = {
      id: 10,
      lines: [
        {
          id: 1,
          product_code: "SUGAR",
          quantity: 2,
          amount: 280,
          on_wholesale_retail: 0,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "SUGAR", product_name: "Sugar" },
      {
        product_code: "SUGAR",
        quantity: 10,
        unit_price: 130,
        display_unit_price: 130,
        uom: "KG",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 1300 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, {
      combineIdenticalLines: false,
    });
    expect(optimistic.client_line_id).toBe(optimistic.id);
    expect(next.lines).toHaveLength(2);
    expect(next.lines.map((line) => line.quantity)).toEqual([2, 10]);
  });

  it("replaces the edited row in place without bumping update_no", () => {
    const prev = {
      id: 10,
      update_no: 4,
      lines: [
        {
          id: 1,
          update_code: "u1",
          product_code: "ITEM1",
          product_name: "Item 1",
          quantity: 1,
          amount: 100,
          on_wholesale_retail: 0,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "ITEM2", product_name: "Item 2" },
      {
        product_code: "ITEM2",
        quantity: 1,
        unit_price: 200,
        display_unit_price: 200,
        uom: "PCS",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 200 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, { editingRef: "u1" });
    expect(next.update_no).toBe(4);
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].product_code).toBe("ITEM2");
    expect(next.lines[0].id).toBe(1);
    expect(next.lines[0].update_code).toBe("u1");
    expect(next.lines[0]._optimistic).toBe(true);
  });

  it("does not drop a same-SKU sibling when editing with combine off", () => {
    const prev = {
      id: 10,
      update_no: 4,
      lines: [
        {
          id: 1,
          update_code: "u1",
          product_code: "SUGAR",
          quantity: 2,
          amount: 280,
          on_wholesale_retail: 0,
        },
        {
          id: 2,
          update_code: "u2",
          product_code: "SUGAR",
          quantity: 10,
          amount: 1300,
          on_wholesale_retail: 0,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "SUGAR", product_name: "Sugar" },
      {
        product_code: "SUGAR",
        quantity: 3,
        unit_price: 140,
        display_unit_price: 140,
        uom: "KG",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 420 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, {
      editingRef: "u1",
      combineIdenticalLines: false,
    });
    expect(next.lines).toHaveLength(2);
    expect(next.lines.map((line) => line.quantity).sort((a, b) => a - b)).toEqual([3, 10]);
  });

  it("falls back to editingId when update_code no longer matches (previous-order restore)", () => {
    const prev = {
      id: "edit:9",
      update_no: 1,
      lines: [
        {
          id: 55,
          update_code: "CLU-NEW",
          product_code: "OLD",
          product_name: "Old",
          quantity: 2,
          amount: 20,
          on_wholesale_retail: 0,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "NEW", product_name: "New" },
      {
        product_code: "NEW",
        quantity: 2,
        unit_price: 15,
        display_unit_price: 15,
        uom: "PCS",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 30 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, {
      editingRef: "sale-item-99",
      editingId: 55,
    });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].product_code).toBe("NEW");
    expect(next.lines[0].id).toBe(55);
    expect(next.lines[0].update_code).toBe("CLU-NEW");
  });

  it("updates qty in place and never duplicates when edit target resolves by id", () => {
    const prev = {
      id: 10,
      update_no: 2,
      lines: [
        {
          id: 42,
          update_code: "",
          product_code: "SOAP",
          quantity: 2,
          amount: 200,
          on_wholesale_retail: 0,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "SOAP", product_name: "Soap" },
      {
        product_code: "SOAP",
        quantity: 6,
        unit_price: 100,
        display_unit_price: 100,
        uom: "PCS",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 600 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, { editingRef: 42 });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].id).toBe(42);
    expect(next.lines[0].quantity).toBe(6);
  });

  it("F12 mode flip drops a same-mode twin instead of showing two bag rows", () => {
    const prev = {
      id: 10,
      update_no: 2,
      lines: [
        {
          id: 1,
          update_code: "CLU-A",
          product_code: "ZULLY",
          quantity: 50,
          amount: 1910,
          on_wholesale_retail: 0,
          uom: "Bags",
        },
        {
          id: 2,
          update_code: "CLU-B",
          product_code: "ZULLY",
          quantity: 1,
          amount: 38.2,
          on_wholesale_retail: 1,
          uom: "KG",
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "ZULLY", product_name: "ZULLY HB 2KG" },
      {
        product_code: "ZULLY",
        quantity: 50,
        unit_price: 38.2,
        display_unit_price: 1910,
        uom: "Bags",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 1910 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, {
      editingRef: "CLU-B",
      editingId: 2,
    });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].on_wholesale_retail).toBe(0);
    expect(next.lines[0].product_code).toBe("ZULLY");
  });

  it("qty edit with combine off does not leave an identity-cloned twin", () => {
    const prev = {
      id: 10,
      lines: [
        {
          id: 5,
          update_code: "CLU-Z",
          client_line_id: "CLU-Z",
          product_code: "ZULLY",
          quantity: 1,
          amount: 1910,
          on_wholesale_retail: 0,
        },
        {
          id: 5,
          update_code: "CLU-Z",
          client_line_id: "CLU-Z",
          product_code: "ZULLY",
          quantity: 1,
          amount: 1910,
          on_wholesale_retail: 0,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "ZULLY", product_name: "ZULLY HB 2KG" },
      {
        product_code: "ZULLY",
        quantity: 2,
        unit_price: 38.2,
        display_unit_price: 1910,
        uom: "Bags",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 3820 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, {
      editingRef: "CLU-Z",
      editingId: 5,
      combineIdenticalLines: false,
    });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].quantity).toBe(2);
  });

  it("dedupeSkuLinesAfterInPlaceEdit keeps one row after Sugar kg→bag F12", () => {
    const keep = {
      id: 1,
      update_code: "CLU-1",
      product_code: "SUGAR",
      quantity: 50,
      on_wholesale_retail: 0,
    };
    const lines = [
      keep,
      {
        id: "pending-dup",
        update_code: "pending-dup",
        product_code: "SUGAR",
        quantity: 50,
        on_wholesale_retail: 0,
        _optimistic: true,
      },
    ];
    const next = dedupeSkuLinesAfterInPlaceEdit(lines, {
      productCode: "SUGAR",
      keepLine: keep,
      modeFlipped: true,
      skuLineCountBefore: 1,
    });
    expect(next).toHaveLength(1);
    expect(next[0].id).toBe(1);
    expect(next[0].on_wholesale_retail).toBe(0);
  });

  it("applyCartMutationResponse after F12 edit does not revive a kg twin", () => {
    const prev = {
      id: 10,
      update_no: 3,
      lines: [
        {
          id: 1,
          update_code: "CLU-1",
          product_code: "SUGAR",
          quantity: 50,
          amount: 2500,
          on_wholesale_retail: 0,
        },
      ],
    };
    const server = {
      id: 10,
      update_no: 4,
      lines: [
        {
          id: 1,
          update_code: "CLU-1",
          product_code: "SUGAR",
          quantity: 50,
          amount: 2500,
          on_wholesale_retail: 0,
        },
      ],
    };
    const next = applyCartMutationResponse(prev, server, {
      targetLineRef: "CLU-1",
      combineIdenticalLines: false,
    });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].on_wholesale_retail).toBe(0);
    expect(next.lines[0].quantity).toBe(50);
  });

  it("dedupeSkuLinesAfterInPlaceEdit keeps one row after F12 when SKU was alone", () => {
    const lines = [
      {
        id: 1,
        update_code: "CLU-1",
        product_code: "ZULLY",
        quantity: 50,
        on_wholesale_retail: 0,
      },
      {
        id: 99,
        update_code: "pending-x",
        product_code: "ZULLY",
        quantity: 50,
        on_wholesale_retail: 0,
      },
    ];
    const next = dedupeSkuLinesAfterInPlaceEdit(lines, {
      productCode: "ZULLY",
      keepLine: lines[0],
      modeFlipped: true,
      skuLineCountBefore: 1,
    });
    expect(next).toHaveLength(1);
    expect(next[0].id).toBe(1);
  });

  it("dedupeSkuLinesAfterInPlaceEdit keeps intentional bags+kg when combine off", () => {
    const lines = [
      {
        id: 1,
        update_code: "A",
        product_code: "SUGAR",
        quantity: 1,
        on_wholesale_retail: 0,
      },
      {
        id: 2,
        update_code: "B",
        product_code: "SUGAR",
        quantity: 10,
        on_wholesale_retail: 1,
      },
    ];
    const next = dedupeSkuLinesAfterInPlaceEdit(lines, {
      productCode: "SUGAR",
      keepLine: lines[1],
      modeFlipped: true,
      skuLineCountBefore: 2,
    });
    expect(next).toHaveLength(2);
  });

  it("merges into an existing SKU row instead of pushing a second optimistic line", () => {
    const prev = {
      id: 10,
      lines: [
        {
          id: "pending-1",
          product_code: "BANJAB",
          quantity: 2,
          amount: 7000,
          on_wholesale_retail: 0,
          _optimistic: true,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "BANJAB", product_name: "BanjaB" },
      {
        product_code: "BANJAB",
        quantity: 2,
        unit_price: 3500,
        display_unit_price: 3500,
        uom: "BAG",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 7000 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic);
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].product_code).toBe("BANJAB");
    expect(next.lines[0].id).toBe("pending-1");
  });

  it("does not push a duplicate row when the edit target is missing", () => {
    const prev = {
      id: 10,
      update_no: 2,
      lines: [
        {
          id: 1,
          update_code: "u1",
          product_code: "A",
          quantity: 1,
          amount: 10,
          on_wholesale_retail: 0,
        },
      ],
    };
    const optimistic = buildOptimisticCartLine(
      { product_code: "A", product_name: "A" },
      {
        product_code: "A",
        quantity: 3,
        unit_price: 10,
        display_unit_price: 10,
        uom: "PCS",
        product_vat: 0,
        discount_given: 0,
        on_wholesale_retail: 0,
      },
      { lineAmount: 30 },
    );
    const next = applyOptimisticCartMutation(prev, optimistic, { editingRef: "missing" });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].quantity).toBe(1);
  });

  it("reverts a failed swap back to the previous SKU without changing update_no", () => {
    const previous = {
      id: 1,
      update_code: "u1",
      product_code: "ITEM1",
      product_name: "Item 1",
      quantity: 1,
      amount: 100,
      on_wholesale_retail: 0,
    };
    const painted = {
      id: 10,
      update_no: 4,
      lines: [
        {
          ...previous,
          product_code: "ITEM2",
          product_name: "Item 2",
          amount: 200,
          _optimistic: true,
        },
      ],
    };
    const reverted = revertOptimisticCartMutation(painted, {
      previousLineSnapshot: previous,
    });
    expect(reverted.update_no).toBe(4);
    expect(reverted.lines[0].product_code).toBe("ITEM1");
    expect(reverted.lines[0]._optimistic).toBeUndefined();
  });
});

describe("preserveClientLineSkuAfterMutation", () => {
  it("keeps the swapped SKU when TemporaryCart PATCH returns the old product", () => {
    const prevCart = {
      id: 1,
      lines: [
        {
          id: 10,
          update_code: "CLU-A",
          product_code: "NEW-SKU",
          product_name: "New item",
          quantity: 2,
          unit_price: 100,
          amount: 200,
          on_wholesale_retail: 0,
        },
      ],
    };
    const serverCart = {
      id: 1,
      update_no: 3,
      lines: [
        {
          id: 10,
          update_code: "CLU-A",
          product_code: "OLD-SKU",
          product_name: "Old item",
          quantity: 2,
          unit_price: 50,
          amount: 100,
          on_wholesale_retail: 0,
        },
      ],
    };
    const next = preserveClientLineSkuAfterMutation(prevCart, serverCart, {
      targetLineRef: "CLU-A",
      expectedProductCode: "NEW-SKU",
    });
    expect(next.lines[0].product_code).toBe("NEW-SKU");
    expect(next.lines[0].product_name).toBe("New item");
    expect(next.lines[0].amount).toBe(200);
  });

  it("does nothing when the server already has the new SKU", () => {
    const prevCart = {
      id: 1,
      lines: [{ id: 10, update_code: "CLU-A", product_code: "NEW-SKU", amount: 200 }],
    };
    const serverCart = {
      id: 1,
      lines: [{ id: 10, update_code: "CLU-A", product_code: "NEW-SKU", amount: 200 }],
    };
    const next = preserveClientLineSkuAfterMutation(prevCart, serverCart, {
      targetLineRef: "CLU-A",
      expectedProductCode: "NEW-SKU",
    });
    expect(next).toBe(serverCart);
  });

  it("restores swapped SKU after a full TemporaryCart PATCH payload", () => {
    const swapSyncSnapshot = {
      id: 1,
      lines: [
        {
          id: 10,
          update_code: "CLU-A",
          product_code: "NEW-SKU",
          product_name: "New item",
          quantity: 2,
          amount: 200,
          on_wholesale_retail: 0,
        },
      ],
    };
    const serverCart = {
      id: 1,
      update_no: 4,
      lines: [
        {
          id: 10,
          update_code: "CLU-A",
          product_code: "OLD-SKU",
          product_name: "Old item",
          quantity: 2,
          amount: 100,
          on_wholesale_retail: 0,
        },
      ],
    };
    let next = applyCartMutationResponse(swapSyncSnapshot, serverCart, {
      targetLineRef: "CLU-A",
    });
    next = preserveClientLineSkuAfterMutation(swapSyncSnapshot, next, {
      targetLineRef: "CLU-A",
      expectedProductCode: "NEW-SKU",
      replacedProductCode: "OLD-SKU",
    });
    expect(next.lines).toHaveLength(1);
    expect(next.lines[0].product_code).toBe("NEW-SKU");
    expect(next.lines[0].product_name).toBe("New item");
    expect(next.lines[0].amount).toBe(200);
  });

  it("drops the swapped-away SKU when TemporaryCart keeps it beside the new line", () => {
    const swapSyncSnapshot = {
      id: 1,
      lines: [
        {
          id: 20,
          update_code: "CLU-B",
          product_code: "SUGAR",
          product_name: "SUGAR 50 KG",
          quantity: 12.5,
          amount: 1595,
          on_wholesale_retail: 1,
        },
      ],
    };
    const afterKamandeAdd = {
      id: 1,
      update_no: 6,
      lines: [
        {
          id: 10,
          update_code: "CLU-A",
          product_code: "BANJAB",
          product_name: "BANJAB RICE 25KG",
          quantity: 1,
          amount: 160,
          on_wholesale_retail: 1,
        },
        {
          id: 20,
          update_code: "CLU-B",
          product_code: "SUGAR",
          product_name: "SUGAR 50 KG",
          quantity: 12.5,
          amount: 1595,
          on_wholesale_retail: 1,
        },
        {
          id: 30,
          update_code: "CLU-C",
          product_code: "KAMANDE",
          product_name: "KAMANDE LARGE 50KG",
          quantity: 1,
          amount: 140,
          on_wholesale_retail: 1,
        },
      ],
    };
    const excludedProductCodes = new Set(["BANJAB"]);
    const next = applyCartMutationResponse(swapSyncSnapshot, afterKamandeAdd, {
      excludedProductCodes,
    });
    expect(next.lines.map((l) => l.product_code).sort()).toEqual([
      "KAMANDE",
      "SUGAR",
    ]);
    expect(
      filterCartLinesExcludedProductCodes(
        afterKamandeAdd.lines,
        excludedProductCodes,
      ).map((l) => l.product_code),
    ).toEqual(["SUGAR", "KAMANDE"]);
  });
});

describe("preserveUntouchedCartLines", () => {
  const mixedCart = {
    id: 1,
    update_no: 3,
    lines: [
      {
        id: 11,
        update_code: "CLU-SUGAR",
        product_code: "SUGAR",
        quantity: 500,
        unit_price: 120,
        display_unit_price: 6000,
        amount: 60000,
        on_wholesale_retail: 0,
        uom: "BAG",
      },
      {
        id: 12,
        update_code: "CLU-KAMANDE",
        product_code: "KAMANDE",
        quantity: 5,
        unit_price: 200,
        display_unit_price: 200,
        amount: 1000,
        on_wholesale_retail: 0,
        uom: "KG",
      },
      {
        id: 13,
        update_code: "CLU-ITEM3",
        product_code: "ITEM3",
        quantity: 2,
        unit_price: 80,
        display_unit_price: 80,
        amount: 160,
        on_wholesale_retail: 1,
        uom: "KG",
      },
      {
        id: 14,
        update_code: "CLU-ITEM4",
        product_code: "ITEM4",
        quantity: 3,
        unit_price: 50,
        display_unit_price: 50,
        amount: 150,
        on_wholesale_retail: 1,
        uom: "KG",
      },
    ],
  };

  it("keeps sibling retail/wholesale prices when one line is F12-repriced", () => {
    const serverCart = {
      ...mixedCart,
      update_no: 4,
      lines: mixedCart.lines.map((line) =>
        line.update_code === "CLU-ITEM3"
          ? {
              ...line,
              on_wholesale_retail: 0,
              unit_price: 4000,
              display_unit_price: 4000,
              amount: 8000,
              uom: "BAG",
            }
          : {
              ...line,
              unit_price: 1,
              display_unit_price: 1,
              amount: 1,
              on_wholesale_retail: 0,
            },
      ),
    };
    const next = preserveUntouchedCartLines(mixedCart, serverCart, {
      targetLineRef: "CLU-ITEM3",
    });
    expect(next.lines[2].on_wholesale_retail).toBe(0);
    expect(next.lines[2].amount).toBe(8000);
    expect(next.lines[0].amount).toBe(60000);
    expect(next.lines[0].on_wholesale_retail).toBe(0);
    expect(next.lines[1].amount).toBe(1000);
    expect(next.lines[3].on_wholesale_retail).toBe(1);
    expect(next.lines[3].amount).toBe(150);
  });

  it("restores sibling flags from a full TemporaryCart PATCH response", () => {
    const serverCart = {
      id: 1,
      update_no: 4,
      next_order_num: 88,
      lines: mixedCart.lines.map((line) => ({
        ...line,
        unit_price: 9,
        amount: 9,
        on_wholesale_retail: 0,
      })),
    };
    const next = applyCartMutationResponse(mixedCart, serverCart, {
      targetLineRef: "CLU-ITEM3",
    });
    expect(next.lines[2].amount).toBe(9);
    expect(next.lines[2].on_wholesale_retail).toBe(0);
    expect(next.lines[0].amount).toBe(60000);
    expect(next.lines[1].on_wholesale_retail).toBe(0);
    expect(next.lines[3].on_wholesale_retail).toBe(1);
    expect(next.lines[3].amount).toBe(150);
  });

  it("does not let an unscoped POST rewrite a different SKU sibling", () => {
    const serverCart = {
      ...mixedCart,
      update_no: 5,
      lines: [
        {
          ...mixedCart.lines[0],
          quantity: 2,
          unit_price: 134,
          amount: 270,
          on_wholesale_retail: 1,
          uom: "kg",
        },
        ...mixedCart.lines.slice(1),
        {
          id: 99,
          update_code: "CLU-SHIBE",
          product_code: "SHIBE",
          quantity: 1,
          unit_price: 1470,
          display_unit_price: 1470,
          amount: 1470,
          on_wholesale_retail: 0,
          uom: "Bales",
        },
      ],
    };
    const next = preserveUntouchedCartLines(mixedCart, serverCart, {
      targetProductCode: "SHIBE",
      targetOnWholesaleRetailFlag: 0,
    });
    const sugar = next.lines.find((l) => l.product_code === "SUGAR");
    const shibe = next.lines.find((l) => l.product_code === "SHIBE");
    expect(sugar?.quantity).toBe(500);
    expect(Number(sugar?.on_wholesale_retail)).toBe(0);
    expect(sugar?.amount).toBe(60000);
    expect(shibe?.quantity).toBe(1);
    expect(shibe?.amount).toBe(1470);
  });
});

describe("findModeConvertibleCartLine", () => {
  it("returns the sole opposite-mode row for F12 convert", () => {
    const lines = [
      {
        id: 1,
        product_code: "SUGAR",
        quantity: 50,
        on_wholesale_retail: 0,
      },
    ];
    expect(findModeConvertibleCartLine(lines, "SUGAR", true)?.id).toBe(1);
    expect(findModeConvertibleCartLine(lines, "SUGAR", false)).toBeNull();
  });

  it("does not convert when the SKU already has two modes on the cart", () => {
    const lines = [
      { id: 1, product_code: "SUGAR", quantity: 50, on_wholesale_retail: 0 },
      { id: 2, product_code: "SUGAR", quantity: 1, on_wholesale_retail: 1 },
    ];
    expect(findModeConvertibleCartLine(lines, "SUGAR", true)).toBeNull();
  });

  it("converts the sole opposite-mode row even when combine-identical is off", () => {
    const lines = [
      {
        id: 1,
        product_code: "SUGAR",
        quantity: 1,
        on_wholesale_retail: 1,
      },
    ];
    expect(
      findModeConvertibleCartLine(lines, "SUGAR", false, {
        combineIdenticalLines: false,
      })?.id,
    ).toBe(1);
  });

  it("does not convert when combine is off and the SKU already has two modes", () => {
    const lines = [
      { id: 1, product_code: "SUGAR", quantity: 50, on_wholesale_retail: 0 },
      { id: 2, product_code: "SUGAR", quantity: 1, on_wholesale_retail: 1 },
    ];
    expect(
      findModeConvertibleCartLine(lines, "SUGAR", false, {
        combineIdenticalLines: false,
      }),
    ).toBeNull();
  });
});
