import { suspendedAccountResponse, websiteAuthenticationSuspended } from "@/lib/website-suspension";
import { authConfiguration } from "@/lib/auth/config.mjs";
import { contributionAccess } from "@/lib/auth/contributor.mjs";
import { createSupabase } from "@/lib/auth/server";

export async function GET() {
  if (websiteAuthenticationSuspended) return suspendedAccountResponse();
  const config = authConfiguration();
  if (!config) return new Response(null, { status: 404 });
  return contributionAccess(await createSupabase(config));
}
