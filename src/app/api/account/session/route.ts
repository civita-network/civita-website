import { suspendedAccountResponse, websiteAuthenticationSuspended } from "@/lib/website-suspension";
import { NextResponse } from "next/server";
import { authConfiguration } from "@/lib/auth/config.mjs";
import { createSupabase } from "@/lib/auth/server";

const noStore = { "Cache-Control": "private, no-store" };

// Navigation display only. It confers no authorization; protected pages and
// actions verify the session and account themselves.
export async function GET() {
  if (websiteAuthenticationSuspended) return suspendedAccountResponse();
  const config = authConfiguration();
  if (!config) return NextResponse.json({ enabled: false }, { headers: noStore });
  try {
    const supabase = await createSupabase(config);
    const { data } = await supabase.auth.getClaims();
    return NextResponse.json({ enabled: true, signedIn: Boolean(data?.claims?.sub) }, { headers: noStore });
  } catch {
    return NextResponse.json({ enabled: true, signedIn: false }, { headers: noStore });
  }
}
