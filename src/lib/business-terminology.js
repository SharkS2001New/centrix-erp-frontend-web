export function businessTerminology(capabilities) {
  const isShop = capabilities?.business_category === "shop";

  return {
    salesPerson: isShop ? "Cashier" : "Sales Person",
    salesPersonLower: isShop ? "cashier" : "sales person",
    allSalesPeople: isShop ? "All cashiers" : "All Sales People",
    selectSalesPerson: isShop ? "Select cashier" : "Select sales person",
    salesPersonFilter: isShop ? "Cashier / user" : "Sales person / user",
    clearSalesPersonFilter: isShop
      ? "Clear cashier filter"
      : "Clear sales person filter",
    salesByPeople: isShop ? "Cashier sales" : "Sales by sales person",
    customerBalances: isShop ? "Shop Debtors" : "Customer Balances",
    customerBalancesSentence: isShop ? "shop debtors" : "customer balances",
    salesPersonMaths: isShop ? "Cashier maths" : "Sales summary",
    noSalesPersonActivity: isShop
      ? "No cashier activity"
      : "No sales person activity",
    noSalesByPerson: isShop
      ? "No cashier sales for this date."
      : "No sales by sales person for this date.",
  };
}
