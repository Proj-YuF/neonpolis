import { LitElement, html } from "lit";
import { customElement } from "lit/decorators.js";
import "./shell.css";
import "./skeleton";

// Visible shell components. Each adopts the static markup
// already in index.html as light DOM, so the pre-paint
// skeleton and load card never depend on this bundle
// having loaded, and existing shell CSS applies as-is.
// Lit owns their lifecycle from upgrade onward.
class ShellElement extends LitElement {
  protected createRenderRoot() {
    return this;
  }
  render() {
    return html`
      <slot></slot>
    `;
  }
}

@customElement("neonpolis-skeleton")
export class NeonpolisSkeleton extends ShellElement {}

@customElement("neonpolis-load-card")
export class NeonpolisLoadCard extends ShellElement {}

@customElement("neonpolis-titlebar")
export class NeonpolisTitlebar extends ShellElement {}

// The error card is created by the head script's
// no-soft-lock guard; this element is its Lit form for
// anything that wants to mount one directly.
@customElement("neonpolis-error-card")
export class NeonpolisErrorCard extends LitElement {
  protected createRenderRoot() {
    return this;
  }
  render() {
    return html`
      <div class="t">neonpolis stopped responding</div>
      <div class="row">
        Something failed and the app cannot continue.
        Reloading usually fixes it.
      </div>
      <button type="button" @click=${() => location.reload()}>
        Reload
      </button>
    `;
  }
}
