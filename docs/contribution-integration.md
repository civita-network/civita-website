# Integrating authentication with contribution workflows

This note records the changes needed to place the existing Geometry Library contribution workflow behind CIVITA authentication. Nothing here is implemented yet. The Browser repository and the scientific repositories are unchanged; their changes need separate authorization.

## Current state (reviewed December 2, 2026)

- `civita-browser/civita-browser.html` has no authentication, account, or UUID dependencies.
- The website embeds a generated Browser snapshot (`public/civita-browser/`). Its contribution form posts to `POST /api/geometry-submissions`. That route checks the origin, applies its own existing Upstash rate limit, validates the files, and writes the candidate only to the private repository `civita-network/civita-geometry-contributions`. It verifies that the target is that private repository, and it has no write path to authoritative scientific repositories.
- The form collects a self-reported contributor name and email, stored privately with the candidate for review.
- No CIVITA scientific record or schema references Supabase account UUIDs.

## Required changes when the workflow requires sign-in

1. **Guard the endpoint.** In `src/lib/geometry-submissions/handler.mjs`, call `authorizeContributor(supabase)` (`src/lib/auth/contributor.mjs`) before reading the upload, and return its 401, 403, or 503 response when denied. Use only the verified session's identity, and ignore any user identifier in the request.
2. **Keep candidates separate from authoritative records.** Submissions stay candidates in the private contributions repository until the approved review accepts them. Authentication never grants direct writes to authoritative repositories or to `experimental_database`.
3. **Keep account identifiers out of scientific records.** Do not place the Supabase UUID in geometry JSON, figures, or any accepted record. Scientific records keep their own permanent identifiers.
4. **Store any account association separately.** If the submission needs to be associated with an account (for example, to let a contributor see their own pending submissions), store it in a separate record keyed by the submission identifier, such as a future `infrastructure` table holding `submission_id`, the account UUID, and `submitted_at`. Remove it when the account is deleted, without touching the candidate or accepted record. Its retention period is an open decision (see below).
5. **Shared accounts do not identify people.** Submissions from the shared development account cannot be attributed to an individual from the account. Keep the self-reported contributor name and email in the submission metadata for review correspondence, or require an individual account for attributable contributions.
6. **Rate limiting.** Consider moving the route from its Upstash limiter to RL-01 (`infrastructure.consume_rate_limits`) with per-user and per-client policies, which removes an external dependency. This is an RL-02 matter (requester identification for contributions) and awaits that decision.
7. **Browser snapshot.** The embedded form needs a signed-out state (prompting sign-in) and must send the session cookie (same origin, so the default fetch behavior suffices). This changes the authoritative Browser in `civita-browser`, followed by a snapshot update in this repository.

## Open decisions

- Whether candidate contributions require sign-in (and verified email) at all, or remain anonymous with rate limiting.
- Whether an account-to-submission association is kept, and for how long after review or account deletion.
- Whether contributor attribution in accepted records is self-reported, account-derived, or both. Policy text describing provenance must match whatever is decided.
