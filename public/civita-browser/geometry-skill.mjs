// The Geometry Authoring Skill control opens usage instructions with the
// download action. Without scripting, it remains a direct link to the official ZIP.

import { containFocus } from "./dialog-focus.mjs";

const trigger = document.querySelector("#geometry-skill-open");
const dialog = document.querySelector("#geometry-skill-dialog");

if (trigger && typeof dialog?.showModal === "function") {
  containFocus(dialog);
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.setAttribute("aria-controls", dialog.id);
  trigger.addEventListener("click", event => {
    // Modified clicks keep the browser's normal link behavior.
    if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    dialog.showModal();
  });
}
