# neonpolis mint

Sandboxed device PO token minter on its own origin.
Bun, Vite, TypeScript, vanilla, bgutils-js is the only
dependency. Pure port of the previous esbuild setup,
zero behaviour change.

```sh
bun install
bun run build
bun run test
```

Output is `dist/`, a plain static site for its own
Cloudflare Pages project. Source map publishes at
`/sm/<version>-mint.map`. Versions pinned exactly,
Bun under `devEngines` with `onFail: "abort"`.
