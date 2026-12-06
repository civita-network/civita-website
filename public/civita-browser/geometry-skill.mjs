// The website's embedded Browser owns the public skill instructions.
import { containFocus } from "./dialog-focus.mjs";

const trigger = document.querySelector("#geometry-skill-open");
const dialog = document.querySelector("#geometry-skill-dialog");

if (trigger && typeof dialog?.showModal === "function") {
  containFocus(dialog);
  trigger.addEventListener("click", () => {
    dialog.showModal();
    dialog.querySelector(".geometry-form-content").scrollTop = 0;
  });
  dialog.addEventListener("close", () => {
    const focusTarget = trigger.getClientRects().length ? trigger : document.querySelector("#refresh");
    focusTarget?.focus();
  });
  dialog.querySelectorAll("[data-geometry-library]").forEach(link => {
    link.addEventListener("click", () => dialog.close());
  });
  window.parent.addEventListener("hashchange", () => {
    if (dialog.open) dialog.close();
  });
  trigger.hidden = false;
}

const copyPrompt = dialog?.querySelector("#geometry-prompt-copy");
const prompt = dialog?.querySelector("#geometry-submission-prompt");
const copyStatus = dialog?.querySelector("#geometry-prompt-status");

if (copyPrompt && prompt && copyStatus) {
  copyPrompt.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(prompt.value);
      copyStatus.textContent = "Submission prompt copied.";
    } catch {
      prompt.hidden = false;
      prompt.focus();
      prompt.select();
      copyStatus.textContent = "Select and copy the submission prompt.";
    }
  });
}
