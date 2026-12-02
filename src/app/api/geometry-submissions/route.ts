import { authConfiguration } from "@/lib/auth/config.mjs";
import { authorizeContributor } from "@/lib/auth/contributor.mjs";
import { createSupabase } from "@/lib/auth/server";
import { makeAvailability, makeHandler } from "@/lib/geometry-submissions/handler.mjs";

export const runtime = "nodejs";
export const maxDuration = 60;

// Submitting a candidate requires a verified CIVITA session; browsing and
// preparing contributions stay public. The identity is taken only from the
// session and is never recorded in the submission.
async function authorize() {
  const config = authConfiguration();
  if (!config) return { allowed: false, status: 503, message: "Geometry submission is currently unavailable. Your files have not been confirmed as received." };
  return authorizeContributor(await createSupabase(config));
}

export const GET = makeAvailability({ authEnabled: () => Boolean(authConfiguration()) });
export const POST = makeHandler({ authorize });
