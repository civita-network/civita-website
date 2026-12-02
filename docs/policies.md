# CIVITA website policies

The central [CIVITA repository](https://github.com/civita-network/civita) is the source for:

| Source document | Public URL after approval |
| --- | --- |
| `TERMS_OF_USE.md` | `/policies/terms-of-use` |
| `PRIVACY_POLICY.md` | `/policies/privacy-policy` |
| `LICENSING.md` | `/policies/licensing-policy` |

## Local review and publication

The default website build omits the policy pages and footer links. For local review, use a central checkout whose current commit contains all three documents. Run from the website checkout:

```sh
CIVITA_POLICY_REVIEW_REPO=../civita npm run dev -- --hostname 127.0.0.1
```

Review pages display the local source commit and a review label and request exclusion from search indexes. Their GitHub links point to the eventual file locations on central `main`. Links for new files resolve after publication. Review mode reads only committed files and is refused on Vercel and in CI.

After explicit approval, replace the publication placeholders in the central documents and record each approved effective date as `**Effective date:** YYYY-MM-DD` immediately after its title. The Licensing Policy needs a date for its website publication, with its existing terms preserved. Publish the approved central revision first. Pin its full commit SHA as `CIVITA_POLICY_REVISION` for the website build and run `npm run build`. Use the same pin to reproduce a prior release.

The npm build and dev scripts generate an ignored snapshot of the three Markdown files. A release build fetches each file from the same immutable GitHub revision. Missing documents, retrieval errors, and missing or invalid dates fail the build. Next.js prerenders the pages, so serving them requires no GitHub connection. The pages link to the exact published source and to the file history on central `main`. Updating policies requires building the website again from a newly approved pin. The site uses the existing public layout, with no account checks or policy acceptance.

## Earlier acceptance infrastructure

The December 2, 2026 minimal-authentication revision had already removed the old policy routes and all runtime policy acceptance and reacceptance. The superseded drafts, digest helper and manifest, SQL generator, and their dedicated tests are preserved in the [website Git history](https://github.com/civita-network/civita-website/blob/86067338273c5a098e62e3256876a558548f4f8a/docs/policies.md). Removing their working copies also removes the test fixture dependency on the old digests. Their tests asserted the earlier profile, permanent UUID, MFA, and policy acceptance requirements.

The [pending infrastructure SQL](https://github.com/civita-network/civita-infrastructure/tree/main/supabase/pending) is outside the applied migrations and targets the earlier drafts. Current publication uses Git commits and effective dates. If formal acceptance is authorized in a later phase, Git history can recover the prior design. Any new acceptance records and digests should bind to the approved central Markdown revision and the version actually shown to the account holder. The previous text, digests, and SQL are historical evidence.

## Publication review

- Confirm the legal operator and data controller, their contact details, and any required address or representative. IA-FraMCoS's possible role remains under consideration. Confirm the privacy request mailbox, request verification and handling, applicable rights, lawful bases, and required jurisdiction-specific disclosures.
- Confirm the production provider arrangements for Vercel, Supabase, and GitHub, plus Upstash if geometry intake is activated. Confirm the account email delivery configuration and whether Resend is in use. Verify provider log and backup retention, deletion procedures, processing locations and applicable transfer terms. Review access logs, cookie and tracking settings, and any related notice or consent requirements against the release configuration.
- Confirm the scope and enforceability of the scientific and engineering disclaimers and liability terms, and approve the effective dates. Any additional substantive legal terms require separate review.
- On December 2, 2026, the public Explore page and embedded geometry form were reachable. The live geometry availability endpoint returned `enabled: false`, and the account session endpoint returned `enabled: false`. The production form offered optional name and contact email fields. No submission or sign-in was attempted. Intake in the current source requires a server-verified session and separate production activation.
- Deferred geometry review covers optional names and contact details, attribution, contributor and rights-holder authorization, the submission-specific licensing acknowledgment, access to temporary candidate files and private review issues, personal information in comments or uploads, and retention and deletion. The current review procedure calls for removing contact details when no longer needed. Confirm retention periods, access and deletion responsibilities, provider and Git history implications, and what attribution becomes public before intake is enabled. Recheck production and finalize the Privacy Policy's disclosures before approving it for publication.
