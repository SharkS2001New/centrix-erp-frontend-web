export const SERVICE_PAYMENT_TEMPLATES = [
  {
    id: "take_away",
    label: "Take away stickers",
    keywords: ["take away"],
    calc_type: "price_band",
    lines: [
      { min_price: 0, max_price: 1500, amount: 100 },
      { min_price: 1500.01, max_price: 3000, amount: 200 },
      { min_price: 3000.01, amount: 400 },
    ],
  },
  {
    id: "tyre_psv",
    label: "Tyre weight and PSV",
    keywords: ["psv"],
    calc_type: "flat",
    lines: [{ amount: 150 }],
  },
  {
    id: "sticking_range",
    label: "Sticking stickers by range",
    keywords: ["sticking"],
    calc_type: "price_band",
    lines: [
      { min_price: 500, max_price: 1700, amount: 200 },
      { min_price: 1800, max_price: 2500, amount: 300 },
      { min_price: 2600, max_price: 5000, amount: 500 },
      { min_price: 5100, max_price: 10000, amount: 1000 },
      { min_price: 10000.01, amount: 1500 },
    ],
  },
  {
    id: "chameleon_front_back",
    label: "Front and back chameleon tint",
    keywords: ["chameleon", "front"],
    calc_type: "per_unit",
    unit_label: "mirror",
    lines: [
      { level_name: "Pro", amount: 900 },
      { level_name: "Installer", amount: 800 },
      { level_name: "Intern", amount: 100 },
    ],
  },
  {
    id: "chameleon_side",
    label: "Side chameleon tint",
    keywords: ["chameleon", "side"],
    calc_type: "per_unit",
    unit_label: "mirror",
    lines: [
      { level_name: "Pro", amount: 150 },
      { level_name: "Intern", amount: 50 },
    ],
  },
  {
    id: "ceramic_front_back",
    label: "Front and back ceramic tint",
    keywords: ["ceramic", "front"],
    calc_type: "per_unit",
    unit_label: "mirror",
    lines: [
      { level_name: "Pro", amount: 400 },
      { level_name: "Intern", amount: 100 },
    ],
  },
  {
    id: "ceramic_side",
    label: "Side ceramic tint",
    keywords: ["ceramic", "side"],
    calc_type: "per_unit",
    unit_label: "mirror",
    lines: [
      { level_name: "Pro", amount: 100 },
      { level_name: "Intern", amount: 50 },
    ],
  },
  {
    id: "3m_front_back",
    label: "Front and back 3M tint",
    keywords: ["3m", "front"],
    calc_type: "per_unit",
    unit_label: "mirror",
    lines: [
      { level_name: "Pro", amount: 900 },
      { level_name: "Installer", amount: 800 },
      { level_name: "Intern", amount: 100 },
    ],
  },
  {
    id: "3m_side",
    label: "Side 3M tint",
    keywords: ["3m", "side"],
    calc_type: "per_unit",
    unit_label: "mirror",
    lines: [
      { level_name: "Pro", amount: 100 },
      { level_name: "Intern", amount: 50 },
    ],
  },
  {
    id: "wrap",
    label: "Wrap labour",
    keywords: ["wrap"],
    calc_type: "flat",
    pay_now: true,
    lines: [{ amount: 10000 }],
  },
];

export function matchingServicePaymentTemplate(productName) {
  const name = String(productName || "").toLowerCase();
  return SERVICE_PAYMENT_TEMPLATES.find((template) =>
    template.keywords.every((keyword) => name.includes(keyword)),
  ) || null;
}
