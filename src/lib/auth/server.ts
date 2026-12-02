import "server-only";

import { createServerClient } from "@supabase/ssr";
import { createClient } from "@supabase/supabase-js";
import { cookies, headers } from "next/headers";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";
import { Pool } from "pg";
import { accessRedirect, evaluateAccess } from "./authorization.mjs";
import { authConfiguration } from "./config.mjs";
import { createAccountStore } from "./database.mjs";
import { loadContext } from "./operations.mjs";
import { createRateLimiter, trustedClientAddress } from "./rate-limit.mjs";

type AuthConfiguration = NonNullable<ReturnType<typeof authConfiguration>>;
type Requirement = "session" | "account" | "protected" | "administrator";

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
          // before rendering, and Server Actions can set them.
        }
      },
    },
  });
}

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

export function accountStore(config: AuthConfiguration) {
  const db = pool(config);
  return createAccountStore((text: string, values: unknown[]) => db.query(text, values));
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
    store: accountStore(config),
    client: trustedClientAddress(await headers()),
    rateLimit: createRateLimiter({ query: (text: string, values: unknown[]) => db.query(text, values), secret: config.rateLimitSecret }),
    admin: {
      // Creates an unconfirmed Auth user. Returns a coarse error code only.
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

// For Server Components: returns the verified context or redirects.
export async function requirePageAccess(requirement: Requirement, nextPath: string) {
  const deps = await requestDependencies();
  const context = await loadContext(deps);
  const access = evaluateAccess(context.identity, context.status, requirement);
  if (!access.allowed) redirect(accessRedirect(access.reason, nextPath));
  return { deps, ...context };
}
