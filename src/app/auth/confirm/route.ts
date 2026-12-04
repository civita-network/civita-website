import { suspendedAccountResponse, websiteAuthenticationSuspended } from "@/lib/website-suspension";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { authConfiguration, safeNextPath } from "@/lib/auth/config.mjs";
import { createSupabase } from "@/lib/auth/server";

// Magic-link sign-in ("email", "magiclink") is not offered: CIVITA signs in with a password.
const TYPES = new Set<EmailOtpType>(["signup", "recovery", "email_change", "invite"]);

// Verification target for Supabase email links: signup confirmation, password
// recovery, and email change. The email templates must link here with
// token_hash and type (see the website README).
export async function GET(request: NextRequest) {
  if (websiteAuthenticationSuspended) return suspendedAccountResponse();
  const config = authConfiguration();
  if (!config) return new NextResponse(null, { status: 404 });

  const params = request.nextUrl.searchParams;
  const tokenHash = params.get("token_hash");
  const type = params.get("type") as EmailOtpType | null;
  const defaultNext = type === "recovery" ? "/account/password" : "/account";
  const next = safeNextPath(params.get("next"), defaultNext);

  if (tokenHash && type && TYPES.has(type)) {
    const supabase = await createSupabase(config);
    const { error } = await supabase.auth.verifyOtp({ type, token_hash: tokenHash });
    if (!error) return NextResponse.redirect(new URL(next, config.siteOrigin), { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.redirect(new URL("/login?link=invalid", config.siteOrigin), { headers: { "Cache-Control": "no-store" } });
}
