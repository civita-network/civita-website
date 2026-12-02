# CIVITA accounts and authentication

The website implements Phase C of [CIVITA-ADR-INF-0004](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-INF-0004-platform-wide-authentication.md). Supabase Auth manages credentials, sessions, email verification, recovery, and MFA. CIVITA accounts, profiles, policy acceptance, administrator assignments, and audit records live in the private `infrastructure` schema maintained in `civita-infrastructure` ([interface](https://github.com/civita-network/civita-infrastructure/blob/main/docs/authentication.md)). The Supabase Data API stays disabled: the website reaches CIVITA data only through a server-side PostgreSQL connection, and uses Supabase only for Auth.

## Enabling

Authentication is off unless `CIVITA_AUTH_ENABLED=1` and every variable in [`.env.example`](../.env.example) is set and valid. While off, every account page returns 404, `/api/account/session` reports `{"enabled": false}`, the navigation shows no account link, and the proxy does nothing. Public pages are unaffected and remain statically rendered.

Registration has its own switch, `CIVITA_REGISTRATION`, which defaults to `closed`. `allowlist` admits only the addresses in `CIVITA_REGISTRATION_ALLOWLIST`, for designated test accounts. `open` enables public registration and requires separate maintainer approval. Registration also stays closed until the database's current Terms of Use and Privacy Policy versions and SHA-256 digests equal the text the website serves ([policy procedure](policies.md)), so users always accept exactly the text they were shown.

Registration creates the Supabase Auth user server-side with the secret key (`auth.admin.createUser`) and then sends the confirmation email, so Supabase's public sign-up endpoint can stay disabled. Only the website's registration checks create users.

## Pages

| Route | Purpose | Access |
| --- | --- | --- |
| `/register` | Registration with profile, policy acceptance, and the mandatory permanence disclosure | Registration mode and published policies |
| `/register/verify` | Resend the verification email | Anyone |
| `/login`, `/login/mfa`, `/login/reauthenticate` | Password sign-in, TOTP verification, fresh sign-in for sensitive actions | Anyone / session |
| `/forgot-password`, `/account/password` | Recovery link and password change | Anyone / session |
| `/auth/confirm` | Target of every Supabase email link (`token_hash` and `type`) | Anyone |
| `/account` | Profile editing, verification and policy notices, sign out here or everywhere | Active account |
| `/account/complete` | Profile completion for an Auth user without a CIVITA account | Session and registration mode |
| `/account/email`, `/account/security`, `/account/delete` | Email change, TOTP enrollment, login-account deletion | Active account |
| `/terms`, `/privacy` | Draft policies for legal review | Shown only while authentication is enabled |

## Security model

- **Identity.** [`verifySession`](../src/lib/auth/authorization.mjs) confirms the session with the Auth server (`getUser()`) and verifies the access token (`getClaims()`), and requires both to name the same user. Every database call uses that UUID. Form fields never supply a user identity.
- **Authorization.** `evaluateAccess` grants four levels. `session` needs a valid session. `account` adds an active CIVITA account and profile. `protected` adds a verified email and acceptance of the current policies. `administrator` adds an administrator assignment, assurance level `aal2`, and an authentication within the last 10 minutes. A user who has enrolled an authenticator must complete it (`aal2`) for every level above `session`. Pages call `requirePageAccess`. Server Actions check again inside each operation, and the database functions enforce their own rules too.
- **Recent authentication.** Account deletion and email change check the current password with a separate, immediately revoked sign-in that leaves the request session untouched. A password change needs the current password unless the session authenticated within 10 minutes, for example through a recovery link. Administrators renew recency at `/login/reauthenticate` followed by MFA.
- **Administrator utilities.** `grantAdministrator`, `revokeAdministrator`, `deleteAccountAsAdministrator`, and `recordAdministrativeAction` in [`operations.mjs`](../src/lib/auth/operations.mjs) require the `administrator` level and use the session user as the actor. No administrator dashboard is included (deferred by AUTH-12).
- **Cookies and secrets.** Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production. The browser never runs a Supabase client. The secret key and database credentials are read only in server modules guarded by `server-only`.
- **Enumeration.** Registration, password reset, and verification resend respond identically whether or not an account exists, including when rate-limited.
- **Account API.** Except sign-out (a Server Action), account forms submit to `POST /api/account/<operation>` ([`http.mjs`](../src/lib/auth/http.mjs)), so rate-limited requests receive HTTP 429 with `Retry-After`. The route accepts only form data whose `Origin` is the site origin, and returns 503 when the database or rate limiter is unavailable.

## Rate limiting

Supabase Auth limits requests by the IP address that calls it, and the website calls it from Vercel functions, so those limits see Vercel's servers, not visitors (security issue S1). The website therefore enforces its own limits through the RL-01 PostgreSQL service ([`rate-limit.mjs`](../src/lib/auth/rate-limit.mjs); [policies and semantics](https://github.com/civita-network/civita-infrastructure/blob/main/docs/rate-limiting.md)) before every operation that reaches the Auth provider:

| Operation | Limits |
| --- | --- |
| Password sign-in | per client; site-wide; failed attempts per email |
| Registration, password reset, verification resend | per client; per email; site-wide email budget |
| Email change | per user; site-wide email budget (two emails) |
| Password confirmation (reauthentication, deletion, email change, password change) | per client; failed attempts per user |
| Password change | per user |
| MFA code verification (sign-in and enrollment) | per client; failed codes per user |
| Authenticator enrollment | per user |

- **Client identity.** On Vercel, only `x-vercel-forwarded-for`, set by Vercel's edge, identifies the visitor. It must contain exactly one valid address, and IPv6 addresses are grouped by /64. Client-supplied `x-forwarded-for`, `x-real-ip`, `forwarded`, and similar headers are never used. Without a trusted address (missing, malformed, or chained values, or outside Vercel), requests share one conservative "unidentified" client subject, so no unlimited path exists. For local tests only, `CIVITA_TRUSTED_CLIENT_IP_HEADER` names a header to trust outside Vercel and strict production.
- **Privacy.** Subjects are HMAC-SHA-256 pseudonyms under `CIVITA_RATE_LIMIT_SECRET`. Raw addresses and emails never reach the database. Email subjects are counted whether or not the address is registered, and limited responses use the same wording either way.
- **Failure handling.** If the rate limiter is unavailable, the operation is refused with HTTP 503 before any Auth call. Supabase's own rate-limit errors are returned as HTTP 429. For password reset and verification resend they are not reported at all, because the provider's per-address email interval would reveal registered addresses.
- **Adjusting limits.** Maintainers update `infrastructure.rate_limit_policies`. No website change is needed.

## Account deletion

1. The user confirms with the current password and types `DELETE`.
2. `infrastructure.delete_account` removes the profile and any administrator assignment, marks the account deleted, and writes an audit event. The account UUID, policy acceptances, and audit events remain as the provenance anchor.
3. The website deletes the Supabase Auth user with the secret key, which ends its sessions, then signs out globally and clears the cookies.

If step 3 fails, the account is already inactive, so every protected check denies access. The next sign-in attempt retries the Auth removal and signs out.

### Difference from deleting a user in the Supabase dashboard

Deleting a user directly in the Supabase dashboard (or through the Auth admin API without the website) skips step 2. The foreign keys remove the profile and any administrator assignment, and the account becomes inactive because its Auth user is gone. However, `accounts.deleted_at` stays empty and no `account.deleted` audit event is written. Remove accounts through the website. If a dashboard deletion happens, record it with `record_administrative_action` and a documented reason.

## Required Supabase and production configuration

The gated [production activation checklist](https://github.com/civita-network/civita-infrastructure/blob/main/docs/authentication-activation.md) in civita-infrastructure lists every Supabase Auth, Resend, database, and Vercel setting, with the security issues still open. In summary: Site URL `https://civita.network` with only `/auth/confirm` as a redirect URL; public sign-up off; email confirmation and secure email change on; one-hour links; minimum password length 12; TOTP MFA; the CIVITA templates from `civita-infrastructure/supabase/templates/`; the AUTH-03 session lifetimes; and Resend SMTP for `accounts@civita.network`.

Account routes also send `Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, and `Cache-Control: private, no-store` from [`src/proxy.ts`](../src/proxy.ts). A password change signs out the account's other sessions. `/auth/confirm` accepts only `signup`, `recovery`, `email_change`, and `invite`.

## Activation checks

`scripts/check-auth-config.mjs` verifies a configuration before activation. It reports ok or FAIL for every requirement and never prints values:

```sh
node --env-file=<file outside the repository> scripts/check-auth-config.mjs --supabase --database
```

`--supabase` reads the public Auth settings (sign-up disabled, confirmation required, email as the only provider). `--database` connects as the website's login role with certificate-verified TLS and checks membership, migrations, and privileges inside a `READ ONLY` transaction. The full procedure and the designated-account test plan are in the [readiness assessment](https://github.com/civita-network/civita-infrastructure/blob/main/docs/authentication-readiness.md).

## Tests

`npm test` runs the unit tests with mocked Supabase and database clients. With `CIVITA_TEST_ADMIN_DATABASE_URL` pointing to a local disposable database, `tests/auth-database.integration.test.mjs` exercises the Phase B functions and `tests/auth-rate-limit.integration.test.mjs` the rate limiter, including concurrent requests and window expiry. Both refuse other hosts. `tests/e2e/designated-without-policies.mjs` checks Stage 1 against a local stack without published policies: designated sign-in, recovery, password change, and rate limiting work, while registration and profile completion stay closed.

## End-to-end verification

[`tests/e2e/auth-flow.mjs`](../tests/e2e/auth-flow.mjs) drives a browser through registration outside and inside the allowlist, validation, email verification and link reuse, cookie flags, profile editing with a forged `userId` field, global sign-out, sign-in, password recovery, TOTP enrollment, the MFA challenge and an attempt to skip it, account deletion with retained provenance, sign-in after deletion, and hostile redirect parameters. It runs only against a local Supabase stack and refuses hosted databases.

Run `supabase start` in `civita-infrastructure`. Its configuration enables local Auth with the CIVITA templates, security notifications, Mailpit on port 54324, and public sign-up disabled, and its migrations publish the 1.0 policies. Then follow the steps in the script header. The run also checks the response headers, the refusal of public sign-up, revocation of other sessions after a password change, the security notifications, and email change with confirmation from both addresses.
