// Researcher profile and registration input validation. These rules mirror the
// constraints of infrastructure.user_profiles so users see errors before the
// database rejects a value. The database remains the final authority.

import countries from "i18n-iso-countries";
import english from "i18n-iso-countries/langs/en.json" with { type: "json" };

countries.registerLocale(english);

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;
export const DELETE_CONFIRMATION = "DELETE";

export function countryOptions() {
  return Object.entries(countries.getNames("en", { select: "official" }))
    .map(([code, name]) => ({ code, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));
}

export function isValidOrcid(value) {
  if (!/^[0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]$/.test(value)) return false;
  const digits = value.replaceAll("-", "");
  let total = 0;
  for (let index = 0; index < 15; index += 1) total = (total + Number(digits[index])) * 2;
  const result = (12 - (total % 11)) % 11;
  return digits[15] === (result === 10 ? "X" : String(result));
}

function text(form, name) {
  const value = form.get(name);
  return typeof value === "string" ? value.normalize("NFC").trim().replace(/\s+/g, " ") : "";
}

function checked(form, name) {
  const value = form.get(name);
  return value === "on" || value === "true" || value === "1";
}

export function normalizeOrcid(value) {
  const bare = value.replace(/^https?:\/\/(www\.)?orcid\.org\//i, "").toUpperCase();
  return bare;
}

// Returns { profile, errors }. `errors` maps field names to messages.
export function parseProfile(form) {
  const errors = {};
  const firstName = text(form, "firstName");
  const lastName = text(form, "lastName");
  const independentResearcher = checked(form, "independentResearcher");
  const institutionInput = text(form, "institution");
  const countryCode = text(form, "countryCode").toUpperCase();
  const orcidInput = text(form, "orcid");

  if (!firstName) errors.firstName = "Enter your first name.";
  else if (firstName.length > 200) errors.firstName = "Use at most 200 characters.";
  if (!lastName) errors.lastName = "Enter your last name.";
  else if (lastName.length > 200) errors.lastName = "Use at most 200 characters.";

  let institution = null;
  if (!independentResearcher) {
    if (!institutionInput) errors.institution = "Enter your institution or organization, or select independent researcher.";
    else if (institutionInput.length > 300) errors.institution = "Use at most 300 characters.";
    else institution = institutionInput;
  }

  if (!/^[A-Z]{2}$/.test(countryCode) || !countries.isValid(countryCode)) errors.countryCode = "Select your country.";

  let orcid = null;
  if (orcidInput) {
    orcid = normalizeOrcid(orcidInput);
    if (!isValidOrcid(orcid)) errors.orcid = "Enter a valid ORCID iD, such as 0000-0002-1825-0097.";
  }

  return {
    profile: { firstName, lastName, institution, independentResearcher, countryCode, orcid },
    errors,
  };
}

export function parseEmail(form, name = "email") {
  const email = text(form, name).toLowerCase();
  // Deliberately permissive; Supabase Auth performs the authoritative check.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return { email, error: "Enter a valid email address." };
  return { email, error: null };
}

export function passwordError(password) {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    return `Use at least ${PASSWORD_MIN_LENGTH} characters.`;
  }
  if (password.length > PASSWORD_MAX_LENGTH) return `Use at most ${PASSWORD_MAX_LENGTH} characters.`;
  return null;
}

export function parseRegistration(form) {
  const { profile, errors } = parseProfile(form);
  const { email, error: emailError } = parseEmail(form);
  if (emailError) errors.email = emailError;
  const password = form.get("password");
  const pwError = passwordError(password);
  if (pwError) errors.password = pwError;
  else if (form.get("passwordConfirmation") !== password) errors.passwordConfirmation = "The passwords do not match.";
  if (!checked(form, "acceptPolicies")) {
    errors.acceptPolicies = "Accept the Terms of Use and Privacy Policy to register.";
  }
  return {
    registration: {
      email,
      password: typeof password === "string" ? password : "",
      profile,
      termsVersion: text(form, "termsVersion"),
      privacyVersion: text(form, "privacyVersion"),
    },
    errors,
  };
}
