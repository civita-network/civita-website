// The website's embedded Browser owns the public skill instructions.
import { containFocus } from "./dialog-focus.mjs";

const trigger = document.querySelector("#geometry-skill-open");
const dialog = document.querySelector("#geometry-skill-dialog");

if (trigger && typeof dialog?.showModal === "function") {
  containFocus(dialog);
  trigger.addEventListener("click", () => dialog.showModal());
  dialog.addEventListener("close", () => trigger.focus());
  trigger.hidden = false;
}
