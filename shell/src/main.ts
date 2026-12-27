import "./shell.css";
import "./skeleton";

// Visible shell elements, plain custom elements with no
// framework. Each adopts the static markup already in
// index.html as light DOM, so the pre-paint skeleton and
// load card never depend on this bundle having loaded,
// and existing shell CSS applies as-is.
class ShellElement extends HTMLElement {}

customElements.define("neonpolis-skeleton", ShellElement);
customElements.define("neonpolis-load-card", class extends ShellElement {});
customElements.define("neonpolis-titlebar", class extends ShellElement {});

// The error card is created by the head script's
// no-soft-lock guard; this element is its form for
// anything that wants to mount one directly.
customElements.define(
  "neonpolis-error-card",
  class extends HTMLElement {
    connectedCallback() {
      if (this.childElementCount) return;
      const title = document.createElement("div");
      title.className = "t";
      title.textContent = "neonpolis stopped responding";
      const row = document.createElement("div");
      row.className = "row";
      row.textContent =
        "Something failed and the app cannot continue. " + "Reloading usually fixes it.";
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Reload";
      button.addEventListener("click", () => location.reload());
      this.append(title, row, button);
    }
  },
);
