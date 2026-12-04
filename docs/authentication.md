# CIVITA accounts and authentication

> Website authentication is suspended. Account pages and APIs return 404, and existing sessions cannot trigger authentication. The technical details and activation procedures below are retained historical documentation. Owner approval, a new architecture decision, security review, and reviewed code and deployment are required for reactivation.

The website implements the minimal email-and-password architecture of [CIVITA-ADR-INF-0004](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-INF-0004-platform-wide-authentication.md), as revised. Supabase Auth is the only account store: it holds the email address, the password, the immutable account UUID, and verification and session state. CIVITA collects no names, affiliations, countries, ORCID iDs, or profiles, and its database keeps no account records. The only CIVITA database use is the RL-01 rate limiter, reached through a server-side PostgreSQL connection. The Supabase Data API stays disabled.

## Enabling

Authentication is off unless `CIVITA_AUTH_ENABLED=1` and every variable in [`.env.example`](../.env.example) is set and valid. While off, every account page and account or contribution API returns 404, `/api/account/session` reports `{"enabled": false}`, the navigation shows no account link, and the proxy only adds security headers. Public pages are unaffected and remain statically rendered.

## Access levels

| Level | Who | May use |
| --- | --- | --- |
| Visitor | Anyone | All public scientific resources |
| Session | A valid Supabase session | Account and security pages |
| Contributor | A valid session with a verified email | Explicitly authorized contribution and testing workflows |

There is no CIVITA administrator role and no MFA requirement. Infrastructure administration stays in the separately secured GitHub, Supabase, and Vercel accounts. Authentication never grants write access to authoritative scientific records.

## Accounts

- **Provisioning.** Self-registration is disabled. Supabase's public sign-up endpoint is off, and the website refuses registration in production regardless of configuration. The maintainer creates accounts in the Supabase dashboard. For local development only, `CIVITA_REGISTRATION=local` enables an email-and-password form, which creates users server-side with the secret key.
- **Shared development account.** Addresses in `CIVITA_SHARED_ACCOUNT_EMAILS` are shared by several collaborators. The maintainer controls the password. The website hides and refuses password change, password-reset email, account deletion, and "sign out on all devices" for these accounts, so one collaborator cannot lock out the others. A shared account can use contribution workflows but does not identify the individual who acted.
- **Pages.** `/login`, `/forgot-password`, `/register` (local development only), `/register/verify`, `/auth/confirm` (single-use email links of type `signup`, `recovery`, `invite`, or `email_change` for maintainer-initiated address changes), `/account`, `/account/password`, `/account/delete`, and `/account/deleted`.
- **Deletion.** Requires the current password and typing DELETE. The website deletes the Supabase Auth user, which removes the email, password hash, and sessions, and then clears the cookies. CIVITA holds no other account data, and scientific records do not reference account UUIDs, so they are unaffected.

## Security model

- **Identity.** [`verifySession`](../src/lib/auth/authorization.mjs) confirms the session with the Auth server (`getUser()`) and verifies the access token (`getClaims()`), and requires both to name the same user. Form fields and headers never supply an identity. An unreachable Auth service raises `AuthUnavailable`, which callers turn into HTTP 503, never into access.
- **Contribution guard.** [`authorizeContributor`](../src/lib/auth/contributor.mjs) returns 401 without a valid session, 403 for an unverified email, and 503 when Auth is unavailable. `POST /api/geometry-submissions` calls it before reading any upload ([Geometry Library contributions](contribution-integration.md)). `GET /api/contributions/access` exposes the same check and returns no identity.
- **Account API.** Except sign-out (a Server Action), forms submit to `POST /api/account/<operation>` (`sign-in`, `register`, `password-reset`, `password-change`, `verification-resend`, `delete-account`). The route accepts only same-origin form data and returns 429 with `Retry-After` when rate-limited, and 503 when the rate limiter or Auth is unavailable.
- **Recent authentication.** A password change requires the current password unless the session authenticated within 10 minutes, for example through a recovery link, and then signs out the account's other sessions. Deletion always checks the password, using a separate sign-in that is revoked immediately.
- **Cookies, headers, and secrets.** Session cookies are persistent, `HttpOnly`, `SameSite=Lax`, and `Secure` in production. Account routes send `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: private, no-store`. Secrets are read only in `server-only` modules, and the browser never runs a Supabase client.
- **Enumeration.** Password reset and verification resend respond identically whether or not an account exists, including when rate-limited.

## Rate limiting

Supabase Auth limits requests by the IP address that calls it, which is Vercel's servers. The website therefore enforces RL-01 PostgreSQL limits ([`rate-limit.mjs`](../src/lib/auth/rate-limit.mjs); [policies](https://github.com/civita-network/civita-infrastructure/blob/main/docs/rate-limiting.md)) before every call that reaches the Auth provider:

| Operation | Limits |
| --- | --- |
| Password sign-in | per client; site-wide; failed attempts per email |
| Registration (local only), password reset, verification resend | per client; per email; site-wide email budget |
| Password confirmation (deletion, password change) | per client; failed attempts per user |
| Password change | per user |

On Vercel, only `x-vercel-forwarded-for`, as one valid address with IPv6 grouped by /64, identifies the client. Forged forwarding headers are ignored, and requests without a trusted address share one conservative subject. Subjects are HMAC-SHA-256 pseudonyms under `CIVITA_RATE_LIMIT_SECRET`; raw addresses and emails never reach the database. An unavailable limiter refuses the operation with HTTP 503.

## Activation checks

`node --env-file=<file outside the repository> scripts/check-auth-config.mjs --supabase --database` reports ok or FAIL for every requirement without printing values. It covers the variables, the public Auth settings (sign-up disabled, confirmation required, email as the only provider), and, as the website's own role inside a `READ ONLY` transaction, TLS, `civita_app` membership, migrations, and privileges. The TLS check examines the website's own socket: it requires an encrypted TLS 1.2 or 1.3 connection, a certificate chain verified against `CIVITA_DATABASE_CA_CERT` with `rejectUnauthorized: true`, and a certificate matching the database hostname. Untrusted chains and hostname mismatches are refused at connection and explained by error code. PostgreSQL's `pg_stat_ssl` describes the backend session, which behind the Supavisor pooler is the pooler's own connection to PostgreSQL. It is therefore reported as `info` and is never counted as evidence for the website's connection. Information lines do not count toward the total. The deployment procedure is in [civita-infrastructure](https://github.com/civita-network/civita-infrastructure/blob/main/docs/authentication-activation.md).

## Tests

`npm test` runs the unit tests with mocked Supabase clients. With `CIVITA_TEST_ADMIN_DATABASE_URL` pointing to a local disposable database, `tests/auth-rate-limit.integration.test.mjs` exercises the rate limiter, including concurrency. It refuses other hosts. `tests/e2e/auth-flow.mjs` and `tests/e2e/local-registration.mjs` drive a browser against a local Supabase stack. The setup is in each file's header.
