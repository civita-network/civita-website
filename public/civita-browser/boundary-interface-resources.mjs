// BI-F19 (CIVITA-ADR-EDB-0018): Boundary Interface development resources on the Boundary Interface Types page.
// Mirrors tests-skill.mjs for the dialog; the documents are rendered by scripts/sync-civita-browser.mjs.
import { containFocus } from "./dialog-focus.mjs";

const trigger = document.querySelector("#boundary-interface-resources-open");
const dialog = document.querySelector("#boundary-interface-resources-dialog");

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
  dialog.querySelectorAll("[data-bi-types]").forEach(link => {
    link.addEventListener("click", () => dialog.close());
  });
  // A reference from one published document to the other opens that document in the dialog. Other references,
  // including the GitHub link this one also carries, open the authoritative files on GitHub.
  dialog.querySelectorAll("[data-bi-resource-link]").forEach(link => {
    link.addEventListener("click", event => {
      const section = dialog.querySelector(`[data-bi-resource="${link.dataset.biResourceLink}"]`);
      const details = section?.querySelector("details.bi-document");
      if (!details) return;
      event.preventDefault();
      details.open = true;
      section.scrollIntoView({ block: "start" });
      details.querySelector("summary").focus({ preventScroll: true });
    });
  });
  window.parent.addEventListener("hashchange", () => {
    if (dialog.open) dialog.close();
  });
  trigger.hidden = false;
}
