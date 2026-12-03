import { requestLimit } from "../../../public/civita-browser/geometry-protocol.mjs";
import { admit, configuration, ReviewPendingError, storeSubmission } from "./storage.mjs";
import { checkPackage, namePattern, validateSubmission, ValidationError } from "./validate.mjs";

const unavailable = "Geometry submission is currently unavailable. Your files have not been confirmed as received.";
const json = (data, status = 200) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store" },
});

/**
 * Submission requires both private storage and CIVITA authentication to be configured.
 * @param {{ getConfig?: () => any, authEnabled?: () => boolean }} [options]
 */
export function makeAvailability({ getConfig = configuration, authEnabled = () => false } = {}) {
  return function availability() {
    return json({ enabled: Boolean(getConfig()) && authEnabled() === true, namePattern });
  };
}

const notWired = { allowed: false, status: 503, message: unavailable };
const authenticationCode = { 401: "required", 403: "verification_required", 503: "unavailable" };

async function readForm(request, contentType) {
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > requestLimit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new Response(Buffer.concat(chunks, size), { headers: { "Content-Type": contentType } }).formData();
}

// `authorize()` returns { allowed: true } or { allowed: false, status, message },
// normally authorizeContributor() for the request's Supabase session. It runs
// before the submission rate limiter and before the upload is read, so
// unauthenticated requests consume no submission budget and no file is processed.
/**
 * @param {{
 *   getConfig?: () => any,
 *   authorize?: (request?: Request) => Promise<{ allowed: boolean, status?: number, message?: string }>,
 *   allow?: (request: Request, config: any) => Promise<boolean>,
 *   persist?: (submission: any, config: any) => Promise<string>,
 * }} [options]
 */
export function makeHandler({ getConfig = configuration, authorize = async () => notWired, allow = admit, persist = storeSubmission } = {}) {
  return async function submit(request) {
    const config = getConfig();
    if (!config) return json({ error: unavailable }, 503);
    if (request.headers.get("origin") !== config.origin) {
      return json({ error: "Submit this form from CIVITA Explore." }, 403);
    }
    const type = request.headers.get("content-type") ?? "";
    if (!/^multipart\/form-data;\s*boundary=/i.test(type) || !request.body) {
      return json({ error: "Send a multipart geometry submission." }, 415);
    }
    const length = Number(request.headers.get("content-length"));
    if (length > requestLimit) return json({ error: "The upload exceeds 4 MB." }, 413);

    let access;
    try {
      access = await authorize(request);
    } catch {
      access = notWired;
    }
    if (!access?.allowed) {
      const status = [401, 403].includes(access?.status) ? access.status : 503;
      return json({ error: access?.message ?? unavailable, authentication: authenticationCode[status] }, status);
    }

    try {
      if (!await allow(request, config)) {
        return json({ error: "Too many geometry requests. Please try again later." }, 429);
      }
    } catch {
      return json({ error: unavailable }, 503);
    }

    let form;
    try {
      form = await readForm(request, type);
    } catch {
      return json({ error: "The upload could not be read." }, 400);
    }
    if (!form) return json({ error: "The upload exceeds 4 MB." }, 413);

    try {
      if (new URL(request.url).searchParams.get("check") === "1") {
        return json(await checkPackage(form));
      }
      const submission = await validateSubmission(form);
      const id = await persist(submission, config);
      return json({ id, name: submission.name, status: "pending", validation: submission.metadata.validation }, 201);
    } catch (error) {
      if (error instanceof ValidationError) {
        return json({ error: error.message, category: error.category }, 422);
      }
      if (error instanceof ReviewPendingError) {
        return json({ id: error.id, status: "review_setup_pending", error: error.message }, 503);
      }
      return json({ error: unavailable }, 503);
    }
  };
}
