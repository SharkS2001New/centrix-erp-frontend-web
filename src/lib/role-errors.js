export function isRoleAssignedDeletionError(error) {
  const body = error?.body;
  const details = [
    error?.message,
    error?.exception_message,
    typeof body === "string" ? body : null,
    body?.message,
    body?.detail,
    body?.exception_message,
  ]
    .filter(Boolean)
    .join("\n");

  return /SQLSTATE\[23000\].*1451|users_ibfk_3|cannot delete or update a parent row/i.test(
    details,
  );
}
