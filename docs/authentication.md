# CIVITA accounts and authentication

The website implements Phase C of [CIVITA-ADR-INF-0004](https://github.com/civita-network/civita-project-management/blob/main/decisions/ADR-INF-0004-platform-wide-authentication.md). Supabase Auth manages credentials, sessions, email verification, recovery, and MFA. CIVITA accounts, profiles, policy acceptance, administrator assignments, and audit records live in the private `infrastructure` schema maintained in `civita-infrastructure` ([interface](https://github.com/civita-network/civita-infrastructure/blob/main/docs/authentication.md)). The Supabase Data API stays disabled: the website reaches CIVITA data only through a server-side PostgreSQL connection, and uses Supabase only for Auth.

## Enabling

Authentication is off unless `CIVITA_AUTH_ENABLED=1` and every variable in [`.env.example`](../.env.example) is set and valid. While off, every account page returns 404, `/api/account/session` reports `{"enabled": false}`, the navigation shows no account link, and the proxy does nothing. Public pages are unaffected and remain statically rendered.

Registration has its own switch, `CIVITA_REGISTRATION`, which defaults to `closed`. `allowlist` admits only the addresses in `CIVITA_REGISTRATION_ALLOWLIST`, for designated test accounts. `open` enables public registration and requires separate maintainer approval. Registration also stays closed until the database's current Terms of Use and Privacy Policy versions equal the versions in [`src/lib/auth/policies.mjs`](../src/lib/auth/policies.mjs), so users always accept the text the website shows.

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
- **Enumeration.** Registration, password reset, and verification resend respond identically whether or not an account exists.

## Account deletion

1. The user confirms with the current password and types `DELETE`.
2. `infrastructure.delete_account` removes the profile and any administrator assignment, marks the account deleted, and writes an audit event. The account UUID, policy acceptances, and audit events remain as the provenance anchor.
3. The website deletes the Supabase Auth user with the secret key, which ends its sessions, then signs out globally and clears the cookies.

If step 3 fails, the account is already inactive, so every protected check denies access. The next sign-in attempt retries the Auth removal and signs out.

### Difference from deleting a user in the Supabase dashboard

Deleting a user directly in the Supabase dashboard (or through the Auth admin API without the website) skips step 2. The foreign keys remove the profile and any administrator assignment, and the account becomes inactive because its Auth user is gone. However, `accounts.deleted_at` stays empty and no `account.deleted` audit event is written. Remove accounts through the website. If a dashboard deletion happens, record it with `record_administrative_action` and a documented reason.

## Required Supabase configuration (production, maintainer approval required)

- Auth URL configuration: Site URL `https://civita.network` and the redirect URL `https://civita.network/auth/confirm`.
- Email confirmations enabled and secure email change (double confirmation) enabled.
- Email templates for confirmation, recovery, and email change must link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=<signup|recovery|email_change>`. CIVITA branding and the Resend SMTP integration are Phase D.
- Minimum password length 12. Leave **Secure password change** off or accept that Supabase may additionally require a recent sign-in.
- TOTP MFA enabled.
- Session lifetimes per AUTH-03: one-hour access tokens, seven-day inactivity timeout, thirty-day time-box.
- The Supabase setting **Allow new users to sign up** stays controlled by the maintainer. While it is on, anyone holding the public key could create an Auth user directly. Such a user cannot obtain a CIVITA account unless the website's registration mode admits the address.
- The Data API stays disabled.

## Tests

`npm test` runs the unit tests with mocked Supabase and database clients. `tests/auth-database.integration.test.mjs` exercises the real Phase B functions when `CIVITA_TEST_ADMIN_DATABASE_URL` points to a local disposable database. It refuses other hosts.

## End-to-end verification

[`tests/e2e/auth-flow.mjs`](../tests/e2e/auth-flow.mjs) drives a browser through registration outside and inside the allowlist, validation, email verification and link reuse, cookie flags, profile editing with a forged `userId` field, global sign-out, sign-in, password recovery, TOTP enrollment, the MFA challenge and an attempt to skip it, account deletion with retained provenance, sign-in after deletion, and hostile redirect parameters. It runs only against a local Supabase stack and refuses hosted databases.

Start the stack from a scratch copy of `civita-infrastructure` so the repository configuration stays unchanged. In the copy's `supabase/config.jsonc`, use a separate `project_id`, enable Auth with `site_url` `http://127.0.0.1:3000`, `enable_confirmations: true`, `minimum_password_length: 12`, TOTP enroll and verify, `local_smtp` on port 54324, and templates for `confirmation`, `recovery`, and `email_change` that link to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=<signup|recovery|email_change>`. Then follow the steps in the script header.
