/* global routes, initialResource, selectResource */

// The frame and Explore page share an origin. Use the frame's own URL when
// opening the generated HTML directly.
const resourceWindow = window.parent;
const originalSelectResource = selectResource;

selectResource = function (route, userInitiated) {
  if (userInitiated) {
    const next = new URL(resourceWindow.location.href);
    next.hash = route.id;
    if (next.href !== resourceWindow.location.href) {
      resourceWindow.history.pushState(resourceWindow.history.state, "", next);
    }
  }
  document.documentElement.dataset.resource = route.id;
  originalSelectResource(route, userInitiated);
};

function selectFromFragment() {
  const id = resourceWindow.location.hash.slice(1);
  const route = routes.get(id) ?? routes.get(initialResource);

  // Reveal the selected entry even when its sidebar branches start collapsed.
  for (let item = route.button.parentElement; item; item = item.parentElement) {
    if (item instanceof HTMLDetailsElement) item.open = true;
    if (item.hidden && item.classList.contains("tree-children")) {
      item.previousElementSibling?.querySelector(".tree-toggle")?.click();
    }
  }
  selectResource(route);
}

resourceWindow.addEventListener("hashchange", selectFromFragment);
window.addEventListener("pagehide", () => {
  resourceWindow.removeEventListener("hashchange", selectFromFragment);
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted) {
    resourceWindow.addEventListener("hashchange", selectFromFragment);
    selectFromFragment();
  }
});
selectFromFragment();
