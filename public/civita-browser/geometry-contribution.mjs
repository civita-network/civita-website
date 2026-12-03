import {
  acknowledgment,
  archiveName,
  contributionGuidelinesUrl,
  hasZipSignature,
  isSubmissionId,
  licensingPolicyUrl,
} from "./geometry-protocol.mjs";
import { containFocus } from "./dialog-focus.mjs";

// The embedded Geometry Library is public. Opening the contribution dialog
// requires verified contribution access, and submission availability is separate.

const suggest = document.querySelector("#suggest-geometry");
const suggestStatus = document.querySelector("#geometry-suggest-status");
const suggestMessage = document.querySelector("#geometry-suggest-message");
const suggestSignIn = document.querySelector("#geometry-suggest-sign-in");

const dialog = document.querySelector("#geometry-dialog");
const form = document.querySelector("#geometry-form");
const availability = document.querySelector("#geometry-availability");
const authPanel = document.querySelector("#geometry-auth");
const authMessage = document.querySelector("#geometry-auth-message");
const signIn = document.querySelector("#geometry-sign-in");
const recheck = document.querySelector("#geometry-auth-check");
const check = document.querySelector("#check-geometry");
const submit = document.querySelector("#submit-geometry");
const cancel = document.querySelector("#cancel-geometry");
const result = document.querySelector("#geometry-result");
const retry = document.querySelector("#geometry-retry");
const archiveInput = form.elements.namedItem("archive");
const endpoint = "/api/geometry-submissions";
const accessEndpoint = "/api/contributions/access";
let enabled = false;
let access = "checking";
let busy = "";
let confirmed = false;
let availabilityRequest;
let accessRequest;
let geometrySelected = false;
const attemptKey = "civita.geometry.pendingSubmission";

function savedAttempt() {
  const id = sessionStorage.getItem(attemptKey);
  return isSubmissionId(id) ? id : null;
}

function showAttempt(id) {
  retry.hidden = !id;
  retry.textContent = id
    ? `Submission ID: ${id}. To retry after leaving this page, return in this tab and reselect the original ZIP and reenter the same details.`
    : "";
}

function submissionId() {
  try {
    const id = savedAttempt() ?? `SUB-GEO-${new Date().getUTCFullYear()}-${crypto.randomUUID()}`;
    sessionStorage.setItem(attemptKey, id);
    showAttempt(id);
    return id;
  } catch {
    throw new Error("This browser could not keep a submission ID for retries. Allow site storage and try again.");
  }
}

document.querySelector("#geometry-acknowledgment-text").textContent = acknowledgment;
document.querySelector("#geometry-licensing").href = licensingPolicyUrl;
document.querySelector("#geometry-guidelines").href = contributionGuidelinesUrl;

const accessMessages = {
  checking: "Checking contribution access…",
  required: "Sign in to CIVITA again to submit. Sign in opens in a new tab, so your prepared files stay in this window.",
  verification_required: "Verify the email address of your CIVITA account to submit. Your prepared files stay in this window.",
  unavailable: "Sign-in is temporarily unavailable. Your prepared files stay in this window; try again shortly.",
};

const suggestMessages = {
  checking: accessMessages.checking,
  verification_required: "Verify your CIVITA email address to suggest a new geometry.",
  unavailable: "Contribution access could not be confirmed. Select Refresh to try again.",
};

function setAccess(state) {
  access = state;
  const granted = access === "granted";
  suggest.disabled = !granted;
  suggestStatus.hidden = granted;
  suggestMessage.textContent = suggestMessages[access] ?? "";
  suggestSignIn.hidden = access !== "required";
  if (granted) suggest.removeAttribute("aria-describedby");
  else suggest.setAttribute("aria-describedby", suggestStatus.id);
  render();
}

function render() {
  const processing = Boolean(busy);
  form.setAttribute("aria-busy", String(processing));
  archiveInput.disabled = processing;
  submit.disabled = processing || !enabled || confirmed || access !== "granted";
  check.disabled = processing || confirmed;
  cancel.disabled = processing;
  check.textContent = busy === "check" ? "Checking ZIP…" : "Check ZIP";
  submit.textContent = busy === "submit" ? "Submitting…" : "Submit Geometry";
  const blocked = enabled && access !== "granted" && !confirmed;
  authPanel.hidden = !blocked;
  authMessage.textContent = blocked ? accessMessages[access] : "";
  signIn.hidden = access !== "required";
  recheck.disabled = access === "checking";
}

function message(text, error = false) {
  result.textContent = text;
  result.toggleAttribute("data-error", error);
  result.hidden = !text;
}

async function getAccess(signal) {
  try {
    const response = await fetch(accessEndpoint, { cache: "no-store", credentials: "same-origin", signal });
    if (response.status === 401) return "required";
    if (response.status === 403) return "verification_required";
    if (response.status === 200) {
      const state = await response.json();
      if (state?.authorized === true && Array.isArray(state.scope) && state.scope.includes("candidate_contributions")) {
        return "granted";
      }
    }
  } catch {
    // A failed request or malformed response cannot confirm access.
  }
  return "unavailable";
}

function cancelAccessCheck() {
  accessRequest?.abort();
  accessRequest = undefined;
}

async function refreshAccess() {
  cancelAccessCheck();
  const controller = new AbortController();
  accessRequest = controller;
  setAccess("checking");
  const timeout = setTimeout(() => controller.abort(), 10_000);
  const state = await getAccess(controller.signal);
  clearTimeout(timeout);
  if (accessRequest !== controller) return false;
  accessRequest = undefined;
  setAccess(state);
  return state === "granted";
}

const resource = document.documentElement;
function updateGeometrySelection() {
  const selected = resource.dataset.resource === "geometry-library";
  if (selected === geometrySelected) return;
  geometrySelected = selected;
  if (selected) void refreshAccess();
  else {
    cancelAccessCheck();
    setAccess("checking");
  }
}

new MutationObserver(updateGeometrySelection).observe(resource, { attributes: true, attributeFilter: ["data-resource"] });
document.addEventListener("visibilitychange", () => {
  if (geometrySelected && document.visibilityState === "visible") void refreshAccess();
});
window.addEventListener("pageshow", event => {
  if (geometrySelected && event.persisted) void refreshAccess();
});
document.querySelector("#refresh").addEventListener("click", () => {
  if (geometrySelected) void refreshAccess();
});
updateGeometrySelection();

async function getAvailability() {
  availabilityRequest?.abort();
  const controller = new AbortController();
  availabilityRequest = controller;
  enabled = false;
  render();
  availability.textContent = "Checking submission availability…";
  availability.hidden = false;
  try {
    const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
    if (!response.ok) throw new Error();
    const state = await response.json();
    if (controller.signal.aborted) return;
    enabled = state.enabled === true;
  } catch {
    if (controller.signal.aborted) return;
    enabled = false;
  }
  availability.textContent = enabled ? "" : "Submissions are temporarily unavailable. You can check the ZIP filename, size, and header on this device.";
  availability.hidden = enabled;
  render();
}

async function checkSelectedFile(file) {
  archiveName(file);
  const header = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (!hasZipSignature(header)) throw new Error("This file does not begin with a ZIP header.");
}

async function sendArchive(path, payload, id) {
  const response = await fetch(path, {
    method: "POST", body: payload, credentials: "same-origin",
    headers: id ? { "Idempotency-Key": id } : undefined, signal: AbortSignal.timeout(65_000),
  });
  if (response.status === 413) throw new Error("The upload exceeds 4 MB.");
  const data = await response.json().catch(() => ({}));
  if (["required", "verification_required", "unavailable"].includes(data.authentication)) {
    cancelAccessCheck();
    setAccess(data.authentication);
    throw new Error(data.message ?? data.error ?? "Contribution access could not be confirmed.");
  }
  return { response, data };
}

function validationSummary(validation) {
  return [
    "Passed: ZIP structure, geometry schema and definition semantics.",
    ...validation.warnings.map(({ message }) => "Verification evidence: " + message),
    "Scientific and figure design review are pending.",
  ].join("\n");
}

function validationFailure(data, fallback) {
  const labels = { structure: "Structure", semantics: "Semantics", acknowledgment: "Acknowledgment" };
  const label = labels[data.category];
  return (label ? label + ": " : "") + (data.error ?? fallback);
}

suggest.addEventListener("click", async () => {
  if (access !== "granted" || !await refreshAccess() || !geometrySelected) return;
  if (confirmed) {
    form.reset();
    confirmed = false;
    cancel.textContent = "Cancel";
    message("");
  }
  try {
    showAttempt(savedAttempt());
  } catch {
    showAttempt(null);
  }
  suggest.focus();
  dialog.showModal();
  void getAvailability();
});

recheck.addEventListener("click", async () => {
  if (await refreshAccess() && enabled) message("Signed in. You can submit your geometry.");
});

check.addEventListener("click", async () => {
  if (busy || confirmed) return;
  const file = archiveInput.files[0];
  busy = "check";
  render();
  message("Checking ZIP…");
  try {
    await checkSelectedFile(file);
    if (!enabled || access !== "granted") {
      message("Local ZIP checks passed for the filename, size, and header. Package and geometry validation require available intake and confirmed contribution access.");
      return;
    }
    const payload = new FormData();
    payload.append("archive", file);
    const { response, data } = await sendArchive(endpoint + "?check=1", payload);
    if (!response.ok || !data.validation) throw new Error(validationFailure(data, "ZIP validation could not be confirmed."));
    message(validationSummary(data.validation));
  } catch (error) {
    message(error instanceof TypeError || error.name === "TimeoutError" ? "ZIP validation could not be confirmed." : error.message, true);
  } finally {
    busy = "";
    render();
  }
});

archiveInput.addEventListener("change", () => message(""));
containFocus(dialog);
cancel.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => availabilityRequest?.abort());
dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!enabled || busy || confirmed || access !== "granted") return;
  const payload = new FormData(form);
  if (payload.get("acknowledgment") !== "accepted") {
    message("Confirm the contribution acknowledgment to submit.", true);
    return;
  }
  busy = "submit";
  render();
  message("Checking ZIP…");
  let id;
  try {
    await checkSelectedFile(payload.get("archive"));
    id = submissionId();
    message("Submitting geometry…");
    const { response, data } = await sendArchive(endpoint, payload, id);
    if (!response.ok || response.status !== 201 || data.id !== id || data.status !== "pending") {
      if (response.status < 500 || (data.id === id && data.error)) {
        message(validationFailure(data, "Submission could not be confirmed. Your form has been kept."), true);
        return;
      }
      throw new Error("Submission could not be confirmed.");
    }
    confirmed = true;
    try {
      sessionStorage.removeItem(attemptKey);
    } catch {
      // A retained ID still resolves to this same confirmed submission.
    }
    showAttempt(null);
    form.reset();
    cancel.textContent = "Close";
    const confirmation = `${data.id} • ${data.name} is pending scientific review.`;
    message(data.validation ? confirmation + "\n" + validationSummary(data.validation) : confirmation);
  } catch (error) {
    message(id
      ? `${error.message} Retry with the original ZIP and details using ${id}, or contact the maintainer with this ID.`
      : error.message, true);
  } finally {
    busy = "";
    render();
  }
});
