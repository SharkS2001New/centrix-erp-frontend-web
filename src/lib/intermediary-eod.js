export function resolveIntermediaryEodMode({
  featureEnabled,
  isOrgAdmin,
  cashierId,
  isIntermediary,
}) {
  return Boolean(
    featureEnabled &&
      (!isOrgAdmin || !cashierId || isIntermediary),
  );
}
