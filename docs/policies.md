# CIVITA Terms of Use and Privacy Policy

> **Status (December 2, 2026).** Policy approval is deferred, and the website no longer serves `/terms` or `/privacy` or requires policy acceptance: the revised minimal authentication architecture provisions accounts manually and collects only an email address and password. The draft text below is preserved unchanged. It still describes the earlier design (researcher profiles, permanent account-UUID provenance, two-factor factors, and audit records), so it **must be revised to match the revised architecture before publication**. That revision is a policy decision and is not made here.

The policy text is in [`src/lib/auth/policy-content.mjs`](../src/lib/auth/policy-content.mjs). The current draft versions are **Terms of Use 1.0** and **Privacy Policy 1.0**, pending legal review.

## Versions and digests

Each version is identified by its number and by the SHA-256 digest of its canonical text, recorded in [`src/lib/auth/policy-manifest.json`](../src/lib/auth/policy-manifest.json):

| Document | Version | SHA-256 |
| --- | --- | --- |
| Terms of Use | 1.0 | `8dfd27c4baaa230ffb7feeaa9c7ec0977f40a24be14864a9b7e36245ce00fcb4` |
| Privacy Policy | 1.0 | `adf6677c9d105b434dd1990ef438976f71c6c7ee0ba9dcf061bcab3c093d42ef` |

The civita-infrastructure file `supabase/pending/publish_policy_documents_v1.sql` inserts these rows into `infrastructure.policy_documents`. It stays outside `supabase/migrations/` until the policies are approved, and is then released under a new timestamp. It requires `supabase/pending/create_policy_documents.sql` first. `policiesPublished()` in `src/lib/auth/policies.mjs` still checks that a database version and digest match the manifest, for use when policy acceptance is reintroduced.

## Changing a policy

A published version never changes. To publish a new version:

1. Edit the text, increment `version` (for example `1.1`), and run `node scripts/policy-manifest.mjs --write`. The script prints the new digests and the SQL for the migration.
2. Run `npm test`. With `civita-infrastructure` checked out beside the website, the publication test fails until a migration publishes the new version and digest.
3. Add a new civita-infrastructure migration inserting the new version. Use a future `effective_at` if the change should take effect later. Existing users must accept a material change before they continue, through the reacceptance form on `/account`.
4. Apply the migration and deploy the website together, after approval. Until both are live, the website keeps registration and reacceptance closed rather than showing mismatched text.

Before publication, while no one has accepted a version, its text can still change. Regenerate the manifest and update the unapplied migration to match.

## How the drafts implement AUTH-06 and AUTH-09

- **Permanent submissions.** Accepted submissions become permanent records. Users cannot delete, withdraw, or alter them. Deleting a login account leaves submissions and their provenance in CIVITA. These statements appear in Terms §4 and §7, the registration and deletion pages, and the confirmation email.
- **Provenance.** `submitted_by` holds the permanent account UUID and `submitted_at` the server time (Terms §4, Privacy §2).
- **Administrator exceptions.** Only administrators may correct, restrict, or remove records, under documented legal, privacy, intellectual property, or research integrity exceptions, and each action is recorded (Terms §4, Privacy §2).
- **Account deletion.** The profile and the Supabase Auth account (password hash, sessions, factors) are deleted. The UUID with its creation and deletion times, the provenance of accepted submissions, policy acceptance records, and audit records are retained, and the policy explains that retained attribution may be personal data, which can limit erasure (Privacy §6). Re-registration creates a new, unlinked account (Terms §7).
- **Policy acceptance and reacceptance.** Accepted versions and times are recorded, and material changes require reacceptance (Terms §9, Privacy §9).

## Questions for legal review

1. **Operator and controller.** The drafts name CIVITA as developed within the Grand Challenge on the Calibration, Validation, and Benchmarking of Concrete Computational Models. Identify the legal entity responsible for CIVITA and the data controller, with a postal address if required.
2. **Governing law and venue.** The Terms contain none. Decide whether to add them.
3. **Legal bases.** For users covered by the GDPR or UK GDPR: contract for account operation; legitimate interests or scientific research purposes for permanent provenance; legal obligation where applicable. Confirm the bases and whether the research and archiving exemption (GDPR Art. 17(3)(d), Art. 89) supports limiting erasure of retained provenance.
4. **International transfers.** Supabase (`us-east-1`), Vercel, and Resend may process data in the United States. Confirm the provider data processing agreements and transfer mechanisms, and whether to name them in the policy.
5. **Retention periods.** The drafts retain UUIDs, acceptance records, and audit records for as long as the repository preserves the related records, and defer provider log retention to the providers. Confirm whether finite periods are needed, especially for audit reasons that may contain personal data, and for accounts that never submit anything.
6. **Minimum age.** The drafts require 18. Confirm.
7. **Submission rights.** Confirm the scope of the non-exclusive preservation permission in Terms §5 and its consistency with the CIVITA Licensing Policy and per-submission licenses.
8. **Disclaimers and liability.** Confirm that Terms §8 is enforceable for the operating entity and jurisdictions involved, and whether an indemnity is wanted.
9. **Cookies.** Only strictly necessary authentication cookies are set, and only when a user registers, signs in, or resets a password. Confirm that no consent mechanism is required.
10. **Rights requests.** The drafts route all requests to `accounts@civita.network`. Confirm the mailbox, the identity verification process, and response times, and whether a dedicated privacy address is preferable.
11. **Public attribution.** How submitters are named publicly is deferred to the submission workflow design. The Privacy Policy says it will be described then. Confirm that a policy update, and reacceptance, will be required before contribution workflows open.
12. **California and other US state privacy laws.** Confirm whether any additional disclosures apply.
