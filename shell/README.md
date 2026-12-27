# neonpolis shell

The web shell around the Kotlin/Wasm bundle: loading
skeleton, load card, error card, Window Controls Overlay
title bar, service worker, and sqlite worker.

Bun, Vite with Rolldown, TypeScript. Visible UI is plain custom elements, no framework,
adopting the static markup in `index.html` as light
DOM.
the head script, service worker, and sqlite worker are
plain TypeScript classic scripts with stable names.

## Build

```sh
bun install
bun run build
```

Output goes to `deploy/cloudflare-pages/dist`, beside the
Kotlin distribution. `deploy.sh` runs this build after
copying the Kotlin distribution and before stamping the
build hash, load totals, and precache list into the
`__NEONPOLIS_*__` tokens.

## Develop

```sh
bun run dev
```

Serve the shell with Vite against a previously built
distribution for the Kotlin assets. Full assembly and
the behaviour suite are the gate, not the dev server.

## Check

```sh
bun run typecheck
bun run lint
bun run format:check
```

Versions are pinned exactly, no caret ranges. Bun is
pinned under `devEngines` with `onFail: "abort"`. Bump
pins in their own commit and say why.

Screenshot goldens live in `tests/goldens/`. Update them
only by running `bun run goldens:update` and reviewing
the diff. Behaviour parity is tracked in `PARITY.md`.
