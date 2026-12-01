import { fileLimit, readGeometry, uploadExtension, uploads } from "./geometry-protocol.mjs";

const dialog = document.querySelector("#geometry-dialog");
const form = document.querySelector("#geometry-form");
const availability = document.querySelector("#geometry-availability");
const submit = document.querySelector("#submit-geometry");
const cancel = document.querySelector("#cancel-geometry");
const result = document.querySelector("#geometry-result");
const nameInput = form.elements.namedItem("name");
const feedback = document.querySelector("#geometry-name-feedback");
const endpoint = "/api/geometry-submissions";
let enabled = false;
let busy = false;
let confirmed = false;
let naming;
let availabilityRequest;

function setBusy(value) {
  busy = value;
  form.setAttribute("aria-busy", String(value));
  submit.disabled = value || !enabled || confirmed;
  cancel.disabled = value;
  submit.textContent = value ? "Submitting…" : "Submit Geometry";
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

async function getAvailability() {
  availabilityRequest?.abort();
  const controller = new AbortController();
  availabilityRequest = controller;
  enabled = false;
  submit.disabled = true;
  availability.textContent = "Checking submission availability…";
  try {
    const response = await fetch(endpoint, { cache: "no-store", signal: controller.signal });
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
  availability.textContent = enabled ? "" : "Submissions are temporarily unavailable.";
  availability.hidden = enabled;
  setBusy(false);
}

document.querySelector("#suggest-geometry").addEventListener("click", () => {
  if (confirmed) {
    form.reset();
    for (const button of form.querySelectorAll("[data-remove]")) button.hidden = true;
    confirmed = false;
    cancel.textContent = "Cancel";
    message("");
  }
  availability.hidden = false;
  dialog.showModal();
  void getAvailability();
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
  if (!enabled || busy || confirmed) return;
  const payload = new FormData(form);
  setBusy(true);
  message("Checking files…");
  try {
    let total = 0;
    for (const [key, rule] of Object.entries(uploads)) {
      const file = payload.get(key);
      if (uploadExtension(file, rule)) total += file.size;
      else payload.delete(key);
    }
    if (total > fileLimit) throw new Error("The combined files exceed 3.8 MB.");
    readGeometry(await payload.get("geometry").arrayBuffer(), payload.get("name"));
    message("Submitting geometry…");
    const response = await fetch(endpoint, { method: "POST", body: payload, signal: AbortSignal.timeout(65_000) });
    if (response.status === 413) throw new Error("The upload exceeds 4 MB.");
    const data = await response.json().catch(() => ({}));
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
    setBusy(false);
  }
});
