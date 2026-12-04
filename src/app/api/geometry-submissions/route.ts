import { websiteGeometryIntakeSuspended } from "@/lib/website-suspension";
import { namePattern } from "@/lib/geometry-submissions/validate.mjs";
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

const availability = makeAvailability({ authEnabled: () => Boolean(authConfiguration()) });
const submit = makeHandler({ authorize });
const headers = { "Cache-Control": "no-store" };

export function GET() {
  if (websiteGeometryIntakeSuspended) return Response.json({ enabled: false, namePattern }, { headers });
  return availability();
}

export function POST(request: Request) {
  if (websiteGeometryIntakeSuspended) {
    return Response.json({ error: "Website Geometry submissions are suspended." }, { status: 503, headers });
  }
  return submit(request);
}
