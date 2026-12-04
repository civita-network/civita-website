// Reactivation requires a reviewed code change and owner approval.
export const websiteAuthenticationSuspended = true;
export const websiteGeometryIntakeSuspended = true;

export function suspendedAccountResponse() {
  return new Response(null, { status: 404, headers: { "Cache-Control": "private, no-store" } });
}
