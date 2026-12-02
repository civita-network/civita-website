// Input validation for the minimal email-and-password account forms. Supabase
// Auth performs the authoritative checks.

export const PASSWORD_MIN_LENGTH = 12;
export const PASSWORD_MAX_LENGTH = 72;
export const DELETE_CONFIRMATION = "DELETE";

function text(form, name) {
  const value = form.get(name);
  return typeof value === "string" ? value.normalize("NFC").trim() : "";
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

// Email and password for local-development registration. Returns { email, password, errors }.
export function parseCredentials(form) {
  const errors = {};
  const { email, error } = parseEmail(form);
  if (error) errors.email = error;
  const password = form.get("password");
  const pwError = passwordError(password);
  if (pwError) errors.password = pwError;
  else if (form.get("passwordConfirmation") !== password) errors.passwordConfirmation = "The passwords do not match.";
  return { email, password: typeof password === "string" ? password : "", errors };
}
