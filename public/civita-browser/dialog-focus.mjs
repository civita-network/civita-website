// A modal dialog inside the embedded Browser iframe makes only the iframe
// document inert, so Tab past the last control would reach the parent page.
// Wrap Tab and Shift+Tab within the open dialog instead.

const focusable = [
  "a[href]", "button", "input", "select", "textarea", "summary",
  "[tabindex]", "[contenteditable=''], [contenteditable='true']",
].join(", ");

function tabStops(dialog) {
  return [...dialog.querySelectorAll(focusable)].filter(element =>
    element.tabIndex >= 0
    && !element.disabled
    && !element.closest("[hidden], [inert]")
    && element.getClientRects().length > 0
    && getComputedStyle(element).visibility !== "hidden");
}

/** @param {HTMLDialogElement} dialog */
export function containFocus(dialog) {
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Tab" || event.altKey || event.ctrlKey || event.metaKey || !dialog.open) return;
    const stops = tabStops(dialog);
    if (stops.length === 0) {
      event.preventDefault();
      return;
    }
    const first = stops[0];
    const last = stops[stops.length - 1];
    const current = document.activeElement;
    const inside = stops.includes(current);
    if (event.shiftKey && (current === first || !inside)) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (current === last || !inside)) {
      event.preventDefault();
      first.focus();
    }
  });
}
