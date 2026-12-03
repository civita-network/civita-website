# CIVITA website policies

The central [CIVITA repository](https://github.com/civita-network/civita) is the source for:

| Source document | Public URL after approval |
| --- | --- |
| `TERMS_OF_USE.md` | `/policies/terms-of-use` |
| `PRIVACY_POLICY.md` | `/policies/privacy-policy` |
| `LICENSING.md` | `/policies/licensing-policy` |

The maintainer has approved the Terms of Use, Privacy Policy, and Contribution Guidelines. Privacy Policy publication remains subject to applicable legal disclosure requirements. The existing Licensing Policy remains unchanged. The official public contact is [contact@civita.network](mailto:contact@civita.network), and incoming email delivery has been tested.

## Local review and publication

The default website build omits the policy pages and footer links. For local review, use a central checkout whose current commit contains all three documents. Run from the website checkout:

```sh
CIVITA_POLICY_REVIEW_REPO=../civita npm run dev -- --hostname 127.0.0.1
```

Review pages display the local source commit and a review label and request exclusion from search indexes. Their GitHub links point to the eventual file locations on central `main`. Links for new files resolve after publication. Review mode reads only committed files and is refused on Vercel and in CI.

After final release authorization, replace `[Date of publication]` in the Terms of Use and Privacy Policy with the actual approved publication date in `YYYY-MM-DD` format. Use the same date for both documents. Keep the existing Licensing Policy byte-for-byte intact. The Contribution Guidelines remain on GitHub, linked from the Terms of Use.

Publish the approved central revision first. Set `CIVITA_POLICY_REVISION` to its full commit SHA before triggering the production website build. Run `npm run build` with that pin for preflight verification. Use the same pin to reproduce a prior release.

The npm build and dev scripts generate an ignored snapshot of the three Markdown files. A release build fetches each file from the same immutable GitHub revision. Missing documents, retrieval errors, and missing or invalid dates on the Terms of Use and Privacy Policy fail the build. The Licensing Policy can be rendered without an effective date. Next.js prerenders the pages, so serving them requires no GitHub connection. The pages link to the exact published source and to the file history on central `main`. Updating policies requires building the website again from a newly approved pin. The site uses the existing public layout and is accessible without signing in.

## Earlier acceptance infrastructure

The December 2, 2026 minimal-authentication revision had already removed the old policy routes and all runtime policy acceptance and reacceptance. The superseded drafts, digest helper and manifest, SQL generator, and their dedicated tests are preserved in the [website Git history](https://github.com/civita-network/civita-website/blob/86067338273c5a098e62e3256876a558548f4f8a/docs/policies.md). Removing their working copies also removes the test fixture dependency on the old digests. Their tests asserted the earlier profile, permanent UUID, MFA, and policy acceptance requirements.

The [pending infrastructure SQL](https://github.com/civita-network/civita-infrastructure/tree/main/supabase/pending) is outside the applied migrations and targets the earlier drafts. Current publication uses Git commits and effective dates. Formal electronic policy acceptance remains deferred. If it is authorized in a later phase, Git history can recover the prior design. Any new acceptance records and digests should bind to the approved central Markdown revision and the version actually shown to the account holder.

## Release verification

- The approved Privacy Policy uses the CIVITA project name. Confirm any applicable controller-identification and disclosure requirements, international processing obligations, and required provider agreements before publication.
- Public registration is closed. Verify the provider-side setting, the single shared account model, and the provider, log, and backup practices described in the policy against the production configuration.
- Keep geometry intake disabled pending finalization of the interface. Contributor contact details, attribution and authorization, licensing acknowledgments, private review records, storage, and retention and deletion remain deferred, along with any corresponding Privacy Policy extension.
- After the authorized website deployment, verify that all three policy pages and their footer links work without signing in, dates match the approved source, and the source and history links point to the central repository.
