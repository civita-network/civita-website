import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { websiteAuthenticationSuspended } from "@/lib/website-suspension";
import { authConfiguration } from "@/lib/auth/config.mjs";

// Account routes never render in frames, never send a Referer (email links carry
// one-time tokens), and are never cached.
export const ACCOUNT_SECURITY_HEADERS: Record<string, string> = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Content-Type-Options": "nosniff",
};

function secure(response: NextResponse) {
  for (const [key, value] of Object.entries(ACCOUNT_SECURITY_HEADERS)) response.headers.set(key, value);
  return response;
}

// Refreshes the Supabase session cookies before account pages render
// (Server Components cannot write cookies). Public pages are excluded by the
// matcher and never touch authentication. Authorization happens in the pages
// and Server Actions, not here.
export async function proxy(request: NextRequest) {
  if (websiteAuthenticationSuspended) return secure(new NextResponse(null, { status: 404 }));

  const config = authConfiguration();
  if (!config) return secure(NextResponse.next());

  let response = NextResponse.next({ request });
  const supabase = createServerClient(config.supabaseUrl, config.publishableKey, {
    cookieOptions: { path: "/", sameSite: "lax", httpOnly: true, secure: process.env.NODE_ENV === "production" },
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (cookiesToSet, headers) => {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers ?? {})) response.headers.set(key, value);
      },
    },
  });
  // getClaims() refreshes an expiring session and verifies the token.
  await supabase.auth.getClaims();
  return secure(response);
}

export const config = {
  matcher: [
    "/account/:path*",
    "/login/:path*",
    "/register/:path*",
    "/forgot-password/:path*",
    "/auth/:path*",
    "/api/account/:path*",
    "/api/contributions/:path*",
  ],
};
