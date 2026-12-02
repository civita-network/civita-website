import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { authConfiguration } from "@/lib/auth/config.mjs";

// Refreshes the Supabase session cookies before account pages render
// (Server Components cannot write cookies). Public pages are excluded by the
// matcher and never touch authentication. Authorization happens in the pages
// and Server Actions, not here.
export async function proxy(request: NextRequest) {
  const config = authConfiguration();
  if (!config) return NextResponse.next();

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
  return response;
}

export const config = {
  matcher: ["/account/:path*", "/login/:path*", "/register", "/api/account/:path*"],
};
