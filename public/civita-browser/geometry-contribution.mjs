import {
  acknowledgment,
  contributionGuidelinesUrl,
  fileLimit,
  licensingPolicyUrl,
  readGeometry,
  uploadExtension,
  uploads,
} from "./geometry-protocol.mjs";

// Geometry contribution in the Browser embedded on civita.network. Browsing and
// preparing a contribution are public; submitting requires a signed-in CIVITA
// account with a verified email. The standalone Browser has no contribution
// interface and no authentication.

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
const nameInput = form.elements.namedItem("name");
const feedback = document.querySelector("#geometry-name-feedback");
const endpoint = "/api/geometry-submissions";
const accessEndpoint = "/api/contributions/access";
let enabled = false;
let access = "unknown";
let busy = false;
let confirmed = false;
let naming;
let availabilityRequest;

document.querySelector("#geometry-acknowledgment-text").textContent = acknowledgment;
document.querySelector("#geometry-licensing").href = licensingPolicyUrl;
document.querySelector("#geometry-guidelines").href = contributionGuidelinesUrl;

const accessMessages = {
  required: "Sign in to CIVITA to submit. You can prepare and check your files without an account. Sign in opens in a new tab, so your prepared files stay in this window; return here afterward.",
  verification_required: "Verify the email address of your CIVITA account to submit. Your prepared files stay in this window.",
  unavailable: "Sign-in is temporarily unavailable. Your prepared files stay in this window; try again shortly.",
};

function render() {
  form.setAttribute("aria-busy", String(busy));
  submit.disabled = busy || !enabled || confirmed || access !== "granted";
  check.disabled = busy || confirmed;
  cancel.disabled = busy;
  submit.textContent = busy ? "Submitting…" : "Submit Geometry";
  const blocked = enabled && access !== "granted" && access !== "unknown" && !confirmed;
  authPanel.hidden = !blocked;
  authMessage.textContent = blocked ? accessMessages[access] : "";
  signIn.hidden = access !== "required";
  signIn.href = access === "verification_required" ? "/account" : "/login?next=/account";
}

function message(text, error = false) {
  result.textContent = text;
  result.toggleAttribute("data-error", error);
  result.hidden = !text;
}

function checkName() {
  const valid = !nameInput.value || !naming || naming.test(nameInput.value);
  feedback.textContent = valid ? "" : "Use lowercase letters, digits and underscores, starting with a letter.";
  nameInput.setCustomValidity(feedback.textContent);
}

async function getAccess(signal) {
  try {
    const response = await fetch(accessEndpoint, { cache: "no-store", credentials: "same-origin", signal });
    access = response.status === 200 ? "granted"
      : response.status === 401 ? "required"
      : response.status === 403 ? "verification_required" : "unavailable";
  } catch {
    if (!signal?.aborted) access = "unavailable";
  }
}

async function getAvailability() {
  availabilityRequest?.abort();
  const controller = new AbortController();
  availabilityRequest = controller;
  enabled = false;
  access = "unknown";
  render();
  availability.textContent = "Checking submission availability…";
  availability.hidden = false;
  try {
    const [response] = await Promise.all([
      fetch(endpoint, { cache: "no-store", signal: controller.signal }),
      getAccess(controller.signal),
    ]);
    if (!response.ok) throw new Error();
    const state = await response.json();
    if (controller.signal.aborted) return;
    naming = new RegExp(state.namePattern, "u");
    enabled = state.enabled === true;
    checkName();
  } catch {
    if (controller.signal.aborted) return;
    enabled = false;
  }
  availability.textContent = enabled ? "" : "Submissions are temporarily unavailable. You can still prepare and check your files.";
  availability.hidden = enabled;
  render();
}

// Local checks only: no account and no upload are needed to prepare files.
async function checkFiles(payload) {
  let total = 0;
  for (const [key, rule] of Object.entries(uploads)) {
    const file = payload.get(key);
    if (uploadExtension(file, rule)) total += file.size;
    else payload.delete(key);
  }
  if (total > fileLimit) throw new Error("The combined files exceed 3.8 MB.");
  if (naming && !naming.test(String(payload.get("name") ?? ""))) throw new Error("Use lowercase letters, digits and underscores, starting with a letter.");
  readGeometry(await payload.get("geometry").arrayBuffer(), payload.get("name"));
}

document.querySelector("#suggest-geometry").addEventListener("click", () => {
  if (confirmed) {
    form.reset();
    for (const button of form.querySelectorAll("[data-remove]")) button.hidden = true;
    confirmed = false;
    cancel.textContent = "Cancel";
    message("");
  }
  dialog.showModal();
  void getAvailability();
});

recheck.addEventListener("click", async () => {
  recheck.disabled = true;
  await getAccess();
  recheck.disabled = false;
  render();
  if (access === "granted") message("Signed in. You can submit your geometry.");
});

check.addEventListener("click", async () => {
  try {
    await checkFiles(new FormData(form));
    message("Your files passed the local checks. Schema and scientific consistency checks run when you submit.");
  } catch (error) {
    message(error.message, true);
  }
});

nameInput.addEventListener("input", checkName);
cancel.addEventListener("click", () => dialog.close());
dialog.addEventListener("close", () => availabilityRequest?.abort());
dialog.addEventListener("cancel", event => { if (busy) event.preventDefault(); });

for (const button of form.querySelectorAll("[data-remove]")) {
  const input = form.elements.namedItem(button.dataset.remove);
  input.addEventListener("change", () => {
    button.hidden = !input.files.length;
    try {
      uploadExtension(input.files[0], uploads[input.name]);
      input.setCustomValidity("");
    } catch (error) {
      input.setCustomValidity(error.message);
    }
    input.reportValidity();
  });
  button.addEventListener("click", () => {
    input.value = "";
    input.setCustomValidity("");
    button.hidden = true;
    input.focus();
  });
}

form.addEventListener("submit", async event => {
  event.preventDefault();
  if (!enabled || busy || confirmed || access !== "granted") return;
  const payload = new FormData(form);
  if (payload.get("acknowledgment") !== "accepted") {
    message("Confirm the contribution acknowledgment to submit.", true);
    return;
  }
  busy = true;
  render();
  message("Checking files…");
  try {
    await checkFiles(payload);
    message("Submitting geometry…");
    const response = await fetch(endpoint, { method: "POST", body: payload, credentials: "same-origin", signal: AbortSignal.timeout(65_000) });
    if (response.status === 413) throw new Error("The upload exceeds 4 MB.");
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 403) {
      access = response.status === 401 ? "required" : "verification_required";
      throw new Error("Your CIVITA session has ended. Your form has been kept.");
    }
    if (!response.ok || response.status !== 201 || !data.id || data.status !== "pending") {
      const category = data.category === "semantics" ? "Geometry consistency check: " : "";
      throw new Error(data.error ? category + data.error : "Submission could not be confirmed. Your form has been kept.");
    }
    confirmed = true;
    form.reset();
    for (const button of form.querySelectorAll("[data-remove]")) button.hidden = true;
    cancel.textContent = "Close";
    message(`${data.id} • ${data.name} is pending scientific review. Submission does not add it to the library.`);
  } catch (error) {
    message(error instanceof TypeError || error.name === "TimeoutError"
      ? "Submission could not be confirmed. Your form has been kept."
      : error.message, true);
  } finally {
    busy = false;
    render();
  }
});
