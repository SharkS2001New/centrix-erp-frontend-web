export function summarizeSpaEndOfDay(report) {
  const staff = Array.isArray(report?.staff) ? report.staff : [];
  const rows = staff.map((person) => {
    const services = Number(person.services) || 0;
    const products = Number(person.products) || 0;
    const tips = Number(person.tips) || 0;
    const commission = Number(person.commission) || 0;

    return {
      ...person,
      services,
      products,
      tips,
      commission,
      shopKeeps: services + products - commission,
      personKeeps: commission + tips,
    };
  });

  return {
    takings: Number(report?.takings) || 0,
    services: Number(report?.service_revenue) || 0,
    products: Number(report?.product_extras) || 0,
    commission: rows.reduce((total, person) => total + person.commission, 0),
    unassigned: Number(report?.unassigned) || 0,
    tips: Number(report?.tips) || 0,
    staff: rows,
  };
}
