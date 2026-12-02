// Text of the CIVITA Terms of Use and Privacy Policy.
//
// Each published version is immutable. Its SHA-256 digest (see policies.mjs) is
// recorded with the version in infrastructure.policy_documents, and registration
// stays closed unless the database's current version and digest match this text.
// To change a policy after publication, create a new version, regenerate the
// manifest with `node scripts/policy-manifest.mjs --write`, and publish it through
// a new civita-infrastructure migration.

const CONTACT = "accounts@civita.network";

export const TERMS_OF_USE = Object.freeze({
  documentType: "terms_of_use",
  version: "1.0",
  title: "CIVITA Terms of Use",
  sections: [
    {
      heading: "1. About these terms",
      paragraphs: [
        "CIVITA, the Computational Infrastructure for Validation, Integration, Testing, and Assessment of Concrete Computational Frameworks, is developed within the Grand Challenge on the Calibration, Validation, and Benchmarking of Concrete Computational Models (\"CIVITA\", \"we\", \"us\"). These Terms of Use govern CIVITA accounts and the services that require one, including scientific contributions, persistent research projects, protected computational resources, and authorized review and maintenance.",
        "Public scientific resources, documentation, libraries, controlled vocabularies, entity definitions, public datasets, and benchmark results remain available without an account. Their reuse is governed by the licenses stated with each resource and by the CIVITA Licensing Policy, not by these terms.",
        "By creating an account, you accept these Terms of Use and the CIVITA Privacy Policy. If you do not accept them, do not create an account.",
      ],
    },
    {
      heading: "2. Eligibility and your account",
      paragraphs: [
        "You must be at least 18 years old and able to accept these terms. You may hold one CIVITA account, which is identified by a permanent account identifier and is recognized across CIVITA components.",
        "Provide accurate registration information and keep it current. Your name, institution or independent researcher designation, country, and optional ORCID iD are self-reported. They are not verified by CIVITA and do not confer any privileges.",
        "You are responsible for activity under your account. Keep your password confidential, use a password that you do not use elsewhere, and tell us promptly at " + CONTACT + " if you believe your account has been compromised. You must verify your email address before using contribution workflows.",
      ],
    },
    {
      heading: "3. Administrators",
      paragraphs: [
        "CIVITA administrators receive their privileges by explicit assignment. Editing your profile never grants privileges. Administrators must use two-factor authentication, and their privileged actions are recorded.",
      ],
    },
    {
      heading: "4. Scientific submissions are permanent",
      paragraphs: [
        "Accepted scientific submissions become permanent records of the CIVITA repository so that results stay reproducible and citable. You cannot delete, withdraw, or alter your own submissions after CIVITA accepts them.",
        "Each submission records, as provenance, the permanent identifier of the account that submitted it and the time of submission. Deleting your login account does not remove your past submissions or that provenance from CIVITA.",
        "Only CIVITA administrators may correct a record, restrict access to it, or remove it, and only under a documented legal, privacy, intellectual property, or research integrity exception. Each such action is recorded with its reason.",
      ],
    },
    {
      heading: "5. Your rights in what you submit",
      paragraphs: [
        "You keep the rights you hold in your submissions. Each submission is distributed under the license identified for it in accordance with the CIVITA Licensing Policy. CC BY 4.0 is preferred where the rights holder authorizes it.",
        "By submitting material, you confirm that you have the right to submit it under its stated license, that it does not infringe the rights of others, and that it contains no confidential or personal information about other people unless you are authorized to share it. You grant CIVITA a non-exclusive, worldwide, royalty-free, perpetual permission to store, reproduce, display, distribute, preserve, and create derivative technical formats of the submission as needed to operate and preserve the repository.",
        "Submitting computational results does not oblige you to release the underlying models, implementations, or input material, which remain governed by their own terms.",
      ],
    },
    {
      heading: "6. Acceptable use",
      paragraphs: [
        "Do not access or attempt to access accounts, data, or systems that you are not authorized to use; interfere with or overload CIVITA services; bypass security or rate limits; automate account creation; impersonate others; or submit material that is unlawful, misleading, or fabricated.",
        "CIVITA may suspend or restrict an account that violates these terms or threatens the security or integrity of CIVITA. Records already accepted remain subject to Section 4.",
      ],
    },
    {
      heading: "7. Deleting your login account",
      paragraphs: [
        "You may delete your login account at any time from your account settings after confirming your password. Deletion ends your access and all sessions and removes your researcher profile.",
        "CIVITA retains your permanent account identifier, the provenance of your accepted submissions, the record of the policy versions you accepted, and related audit records, as described in the Privacy Policy. If you register again, you receive a new account that is not linked to the deleted one.",
      ],
    },
    {
      heading: "8. Availability and disclaimers",
      paragraphs: [
        "CIVITA is a research infrastructure provided on an \"as is\" and \"as available\" basis. We do not guarantee that the services will be uninterrupted or error free, or that scientific content is complete or fit for a particular purpose. You are responsible for evaluating scientific results before relying on them.",
        "To the extent permitted by law, CIVITA and its contributors are not liable for indirect, incidental, or consequential losses arising from your use of CIVITA services.",
      ],
    },
    {
      heading: "9. Changes to these terms",
      paragraphs: [
        "We may update these terms. Each version is numbered and dated. After a material change, we will ask you to accept the new version before you continue to use services that require an account, and we record each version you accept with the time of acceptance.",
      ],
    },
    {
      heading: "10. Contact",
      paragraphs: ["Questions about these terms can be sent to " + CONTACT + "."],
    },
  ],
});

export const PRIVACY_POLICY = Object.freeze({
  documentType: "privacy_policy",
  version: "1.0",
  title: "CIVITA Privacy Policy",
  sections: [
    {
      heading: "1. Scope",
      paragraphs: [
        "This policy explains how CIVITA processes personal information for CIVITA accounts and the services that require one. Browsing public scientific resources does not require an account. The CIVITA website sets strictly necessary authentication cookies only when you register, sign in, or reset your password.",
      ],
    },
    {
      heading: "2. Information we collect",
      paragraphs: [
        "Account and profile: your first and last name, email address, institution or organization or your independent researcher designation, country, and optional ORCID iD, with the times your profile was created and last updated.",
        "Authentication: our authentication provider stores your email address and its verification status, a cryptographic hash of your password (never the password itself), your sign-in sessions, any two-factor authentication factors you enroll, and security records of sign-in and account events, which include IP addresses and browser information.",
        "Account identifier: each account has a permanent identifier (a UUID) together with the time the account was created and, if applicable, deleted.",
        "Policy acceptance: the version of the Terms of Use and of this Privacy Policy that you accepted and the time of each acceptance.",
        "Submission provenance: for each scientific submission, the permanent identifier of the submitting account and the time of submission.",
        "Administrative audit records: for administrative and account-lifecycle actions, such as assigning administrator privileges, deleting an account, or correcting or restricting a record, the identifiers of the acting and affected accounts, the action, the time, the documented reason, and related details.",
        "Session cookies: when you sign in, the website sets strictly necessary cookies that keep you signed in. They are not used for advertising or analytics.",
      ],
    },
    {
      heading: "3. How we use it",
      paragraphs: [
        "We use this information to create and operate your account; send verification, password recovery, and security notices about your account; authorize protected operations; attribute and preserve the provenance of scientific submissions; keep the repository secure; record administrative actions; and comply with legal obligations. We do not sell personal information or use it for advertising.",
      ],
    },
    {
      heading: "4. Who can see it",
      paragraphs: [
        "Your profile and email address are visible to you and to CIVITA administrators. Account identifiers, policy acceptance records, and audit records are accessible only to CIVITA administrators and to systems that need them to operate. How submission attribution is shown publicly will be described when contribution workflows open and in an updated version of this policy.",
      ],
    },
    {
      heading: "5. Service providers",
      paragraphs: [
        "CIVITA uses Supabase for authentication and database hosting, Vercel for website hosting, and a transactional email provider (Resend) to send account emails. These providers process information on CIVITA's behalf and may process it in the United States.",
      ],
    },
    {
      heading: "6. Retention and account deletion",
      paragraphs: [
        "While your account is active, we keep your information to provide the service.",
        "When you delete your login account, we delete your researcher profile and your authentication account, including your password hash, sessions, and two-factor factors. We retain your permanent account identifier and its creation and deletion times, the provenance of scientific submissions that CIVITA has accepted, your policy acceptance records, and audit records concerning your account. We retain this information for as long as the CIVITA repository preserves the related records, because it documents the origin of permanent scientific records and the terms that applied to them.",
        "Security records held by our providers, such as sign-in logs, are kept for the limited periods set by those providers.",
        "Retained provenance and attribution may constitute personal data. Because accepted submissions are permanent scientific records, your ability to have this information erased may be limited. We consider each request individually and handle exceptions under our documented legal, privacy, intellectual property, and research integrity procedures.",
      ],
    },
    {
      heading: "7. Your choices and rights",
      paragraphs: [
        "You can view and update your profile, change your email address and password, enable two-factor authentication, and delete your login account from your account settings.",
        "Depending on where you live, you may have rights to access, correct, delete, restrict, or object to the processing of your personal information, to data portability, and to complain to a data protection authority. To exercise them, contact " + CONTACT + " from the email address associated with your account.",
      ],
    },
    {
      heading: "8. Security",
      paragraphs: [
        "We protect accounts with verified email addresses, hashed passwords, secure session cookies, optional two-factor authentication (mandatory for administrators), server-side authorization of every protected action, and encrypted connections. No system is completely secure; tell us at " + CONTACT + " if you suspect a problem.",
      ],
    },
    {
      heading: "9. Changes",
      paragraphs: [
        "We may update this policy. Each version is numbered and dated. After a material change, we will ask you to accept the new version, and we record each version you accept with the time of acceptance.",
      ],
    },
    {
      heading: "10. Contact",
      paragraphs: ["Questions or requests about personal information can be sent to " + CONTACT + "."],
    },
  ],
});

export const POLICY_DOCUMENTS = Object.freeze([TERMS_OF_USE, PRIVACY_POLICY]);
