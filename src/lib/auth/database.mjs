// CIVITA account store over a server-side PostgreSQL connection.
//
// Wraps the Phase B interface in civita-infrastructure (migration 20261202120000).
// `query(text, values)` must run on a connection whose login role is a member of
// civita_app and resolve to { rows }. Every user UUID passed here must come from
// a verified session (see authorization.mjs).

const STATUS_SQL = `SELECT user_id, account_exists, account_active, email_verified,
  profile_complete, policies_current, is_administrator
  FROM infrastructure.get_account_status($1::uuid)`;

const CURRENT_POLICIES_SQL = `SELECT DISTINCT ON (document_type) document_type, version, content_sha256
  FROM infrastructure.policy_documents
  WHERE effective_at <= pg_catalog.now()
  ORDER BY document_type, effective_at DESC`;

const PROFILE_SQL = `SELECT first_name, last_name, institution, independent_researcher,
  country_code, orcid, created_at, updated_at
  FROM infrastructure.user_profiles WHERE user_id = $1::uuid`;

const ACCEPTANCES_SQL = `SELECT document_type, version, accepted_at
  FROM infrastructure.policy_acceptances WHERE user_id = $1::uuid ORDER BY accepted_at`;

function mapStatus(row) {
  return {
    userId: row.user_id,
    accountExists: row.account_exists === true,
    accountActive: row.account_active === true,
    emailVerified: row.email_verified === true,
    profileComplete: row.profile_complete === true,
    policiesCurrent: row.policies_current === true,
    isAdministrator: row.is_administrator === true,
  };
}

export function createAccountStore(query) {
  return {
    async status(userId) {
      const { rows } = await query(STATUS_SQL, [userId]);
      return mapStatus(rows[0]);
    },

    async currentPolicies() {
      const { rows } = await query(CURRENT_POLICIES_SQL, []);
      const versions = { termsOfUse: null, privacyPolicy: null, termsOfUseSha256: null, privacyPolicySha256: null };
      for (const row of rows) {
        if (row.document_type === "terms_of_use") {
          versions.termsOfUse = row.version;
          versions.termsOfUseSha256 = row.content_sha256;
        }
        if (row.document_type === "privacy_policy") {
          versions.privacyPolicy = row.version;
          versions.privacyPolicySha256 = row.content_sha256;
        }
      }
      return versions;
    },

    async profile(userId) {
      const { rows } = await query(PROFILE_SQL, [userId]);
      const row = rows[0];
      if (!row) return null;
      return {
        firstName: row.first_name,
        lastName: row.last_name,
        institution: row.institution,
        independentResearcher: row.independent_researcher,
        countryCode: row.country_code,
        orcid: row.orcid,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    },

    async acceptances(userId) {
      const { rows } = await query(ACCEPTANCES_SQL, [userId]);
      return rows.map((row) => ({ documentType: row.document_type, version: row.version, acceptedAt: row.accepted_at }));
    },

    async register(userId, profile, versions) {
      await query(
        "SELECT infrastructure.register_account($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9)",
        [userId, profile.firstName, profile.lastName, profile.institution, profile.independentResearcher,
          profile.countryCode, profile.orcid, versions.termsOfUse, versions.privacyPolicy],
      );
    },

    async updateProfile(userId, profile) {
      await query(
        "SELECT infrastructure.update_user_profile($1::uuid, $2, $3, $4, $5, $6, $7)",
        [userId, profile.firstName, profile.lastName, profile.institution, profile.independentResearcher,
          profile.countryCode, profile.orcid],
      );
    },

    async acceptPolicy(userId, documentType, version) {
      await query("SELECT infrastructure.record_policy_acceptance($1::uuid, $2, $3)", [userId, documentType, version]);
    },

    async deleteAccount(actorUserId, targetUserId, reason = null) {
      await query("SELECT infrastructure.delete_account($1::uuid, $2::uuid, $3)", [actorUserId, targetUserId, reason]);
    },

    async grantAdministrator(actorUserId, targetUserId, reason) {
      await query("SELECT infrastructure.grant_administrator($1::uuid, $2::uuid, $3)", [actorUserId, targetUserId, reason]);
    },

    async revokeAdministrator(actorUserId, targetUserId, reason) {
      await query("SELECT infrastructure.revoke_administrator($1::uuid, $2::uuid, $3)", [actorUserId, targetUserId, reason]);
    },

    async recordAdministrativeAction(actorUserId, action, targetUserId, reason, details = {}) {
      const { rows } = await query(
        "SELECT infrastructure.record_administrative_action($1::uuid, $2, $3::uuid, $4, $5::jsonb) AS event_id",
        [actorUserId, action, targetUserId, reason, JSON.stringify(details)],
      );
      return Number(rows[0].event_id);
    },
  };
}

// SQLSTATE codes raised by the Phase B functions.
export function databaseErrorKind(error) {
  switch (error?.code) {
    case "42501": return "forbidden";
    case "23514": return "invalid";
    case "23505": return "duplicate";
    case "23503": return "unknown_user";
    case "P0002": return "not_found";
    case "42883":
    case "3F000":
    case "42P01": return "unavailable";
    default: return "error";
  }
}
