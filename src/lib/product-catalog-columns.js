export function productCatalogColumnsWithAttributes(columns, attributes) {
  const vatIndex = columns.findIndex((column) => column.id === "vat");
  if (vatIndex === -1) {
    throw new Error("Product catalog columns must include VAT.");
  }

  const attributeColumns = attributes.map((attribute) => ({
    id: `extra:${attribute.attribute_key}`,
    label: attribute.label,
    defaultVisible: true,
    required: true,
    align: "right",
    attributeKey: attribute.attribute_key,
  }));

  return [
    ...columns.slice(0, vatIndex),
    ...attributeColumns,
    ...columns.slice(vatIndex),
  ];
}
