import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { connection } from "next/server";
import { Pool } from "pg";
import { websiteAuthenticationSuspended } from "@/lib/website-suspension";
import { accessRedirect, evaluateAccess, verifySession } from "./authorization.mjs";
import { authConfiguration } from "./config.mjs";
import { createRateLimiter, trustedClientAddress } from "./rate-limit.mjs";

type AuthConfiguration = NonNullable<ReturnType<typeof authConfiguration>>;
type Requirement = "session" | "contributor";

// Session cookies are read only on the server. The browser never runs a Supabase
// client, so the cookies are HttpOnly.
export const SESSION_COOKIE_OPTIONS = {
  path: "/",
  sameSite: "lax" as const,
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
};

// Account pages render per request so runtime configuration and session state
// are never baked into a build.
export async function enabledConfiguration(): Promise<AuthConfiguration> {
  await connection();
  if (websiteAuthenticationSuspended) notFound();
  const config = authConfiguration();
  if (!config) notFound();
  return config;
}

export async function createSupabase(config: AuthConfiguration) {
  const store = await cookies();
  return createServerClient(config.supabaseUrl, config.publishableKey, {
    cookieOptions: SESSION_COOKIE_OPTIONS,
    cookies: {
      getAll: () => store.getAll(),
      setAll: (cookiesToSet) => {
        try {
          for (const { name, value, options } of cookiesToSet) store.set(name, value, options);
        } catch {
          // Server Components cannot set cookies. The proxy refreshes sessions
          // before rendering, and route handlers can set them.
        }
      },
    },
  });
}

// The only CIVITA database use is RL-01 rate limiting, through a login role in civita_app.
const globalPool = globalThis as typeof globalThis & { civitaAccountPool?: Pool };

function pool(config: AuthConfiguration) {
  globalPool.civitaAccountPool ??= new Pool({
    connectionString: config.database.connectionString,
    ssl: config.database.ssl,
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 5_000,
    application_name: "civita-website",
  });
  return globalPool.civitaAccountPool;
}

function adminClient(config: AuthConfiguration) {
  return createClient(config.supabaseUrl, config.secretKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

// Checks a password without creating or changing the request session. The
// temporary session is revoked immediately.
async function verifyPassword(config: AuthConfiguration, email: string, password: string) {
  const client = createClient(config.supabaseUrl, config.publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error?.status === 429) return "rate_limited";
  if (error || !data.user) return null;
  await client.auth.signOut({ scope: "local" });
  return data.user.id;
}

export async function requestDependencies() {
  const config = await enabledConfiguration();
  const db = pool(config);
  return {
    config,
    supabase: await createSupabase(config),
    client: trustedClientAddress(await headers()),
    rateLimit: createRateLimiter({ query: (text: string, values: unknown[]) => db.query(text, values), secret: config.rateLimitSecret }),
    admin: {
      // Local-development registration only. Returns a coarse error code.
      async createUser(email: string, password: string) {
        const { data, error } = await adminClient(config).auth.admin.createUser({ email, password, email_confirm: false });
        if (error || !data.user) {
          const code = error?.code === "email_exists" || (error?.status === 422 && /already/i.test(error.message)) ? "email_exists"
            : error?.code === "weak_password" ? "weak_password" : error?.status === 429 ? "rate_limited" : "error";
          return { error: code };
        }
        return { userId: data.user.id };
      },
      async deleteUser(userId: string) {
        const { error } = await adminClient(config).auth.admin.deleteUser(userId);
        if (error && error.status !== 404) throw error;
      },
    },
    verifyPassword: (email: string, password: string) => verifyPassword(config, email, password),
    log: (message: string, detail?: string) => console.error(`[civita-auth] ${message}`, detail ?? ""),
  };
}

export type RequestDependencies = Awaited<ReturnType<typeof requestDependencies>>;

// For Server Components: returns the verified identity or redirects.
export async function requirePageAccess(requirement: Requirement, nextPath: string) {
  const deps = await requestDependencies();
  const identity = await verifySession(deps.supabase);
  const access = evaluateAccess(identity, requirement);
  if (!access.allowed) redirect(accessRedirect(access.reason, nextPath));
  return { deps, identity: identity! };
}
