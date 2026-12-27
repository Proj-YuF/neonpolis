# Behavior regression gate

End-to-end checks of what Metrolist Web *does*, written so
patch code can be deleted, shrunk, or rebased underneath them
and only behavior changes turn the gate red. Nothing here
asserts how code is written: no source greps, no class or
file names. Compose renders to canvas, so behavior is read
from the URL fragment, the audio element, the network, OPFS
and localStorage, the service worker, HTTP headers, and
whether screenshots actually change between screens.

This complements, and does not replace,
`deploy/cloudflare-pages/verify.mjs`: that gate owns deploy
propagation and dist/live identity; this one owns user-visible
behavior and runs standalone against any base URL or dist.
Assertions both gates make about the live site -- shell
headers and CSP, manifest identity, string sentinels,
sessionHello, the artwork allowlist, the version contract --
live once in `contracts.mjs` in this directory and are called
from both, so the two gates cannot drift apart on them.

## Run it

Requirements: Node 20+ (global `fetch`), and for browser
checks a `playwright-core` install plus its Chromium.
No `package.json`, no install step in this repo: point
`PLAYWRIGHT_CORE` at an existing install, the same contract
`verify.mjs` uses. Without it, browser checks SKIP loudly
and the HTTP checks still gate.

Against the deployed site (default), smoke tier:

```sh
PLAYWRIGHT_CORE=/path/to/playwright-core \
  node tests/behavior/run.mjs
```

Against a local production dist, proxying `/api`, `/media`,
and `/artwork` to the live site (real playback/search):

```sh
PLAYWRIGHT_CORE=/path/to/playwright-core \
  node tests/behavior/run.mjs --dist /path/to/dist
```

Hermetic, no network beyond localhost: the canned mock proxy
answers session/artwork/media-ranges and 501s content APIs,
so boot/navigation/headers/manifest/strings still gate and
search/playback/lyrics/downloads SKIP with the reason named:

```sh
PLAYWRIGHT_CORE=/path/to/playwright-core \
  node tests/behavior/run.mjs --dist /path/to/dist --mock-proxy
```

Full tier (adds stream playback, media ranges, seek, lyrics,
OPFS download + offline playback; several minutes, downloads
a real track):

```sh
PLAYWRIGHT_CORE=/path/to/playwright-core \
  node tests/behavior/run.mjs --tier full
```

Options: `--base URL`, `--only SUBSTR` (run matching checks,
e.g. `--only nav.`), `--out DIR` (screenshots + `report.json`;
default `tests/behavior/out/`, gitignored), `--song ID`
(pin the playback track instead of capturing one from home),
`--proxy-base URL`, `--no-browser`. Environment:
`CHROMIUM_EXE`, `SONG_ID`, `DOWNLOAD_Y` (player-menu Download
row in a 412x915 viewport, if the menu layout moves).

Exit code is the gate: 0 pass, 1 a check failed, 2 usage.
Every check prints PASS/FAIL/SKIP with its evidence; failures
also save `fail-<check>.png` in the out directory. Browser
profiles live in the out directory (`profile/`, `profile-tv/`,
wiped at launch so every run is a fresh profile), so keep the
out directory on a real disk, not a small tmpfs: a profile
plus an OPFS download does not fit everywhere, and a full
tmpfs fails the Wasm cache write (`ERR_CACHE_WRITE_FAILURE`)
so the app never boots.

Suggested cadence: smoke after every deploy and before
pushing a patch-series change; full before a rebase onto a
new upstream pin, after playback/download/lyrics patches,
and on a schedule. It is deliberately not wired into CI
here; any runner that can execute the commands above can
gate on the exit code.

## What is covered

Smoke tier (about a minute against live):

- `version.update-contract` — `version.txt` is a build hash,
  `no-store`, and the same hash is baked into `shell-head.js`
  and `sw.js`, so the update check can see a new build.
- `headers.csp-and-isolation` — exact `script-src`/`style-src`
  (no `unsafe-inline`/`unsafe-eval`), COOP/COEP, nosniff,
  no-referrer, Permissions-Policy, HSTS on live, no inline
  shell script, build-versioned bundle URL.
- `manifest.installable` — id/start/scope, display, home/
  search/library shortcuts, every icon reachable as an image.
- `assets.no-spa-fallback-and-wasm-mime` — missing `.wasm`
  404s (never SPA-fallback HTML), precache list non-empty
  with the versioned bundle, Wasm served as `application/wasm`.
- `strings.single-build-consistency` — Library sentinel
  strings exact in the `.cvr`, and the app Wasm knows every
  sentinel key (the mixed-build garbling canary).
- `api.session-and-artwork-allowlist` — `sessionHello`
  reaches a proxy, artwork proxy serves allowlisted hosts
  and refuses others with an inert 403.
- `boot.fresh-profile` — fresh profile boots to `#home`,
  shell removed, cross-origin isolated, no CompileError /
  MIME / CSP console errors, non-blank first screen.
  Tolerated: Cloudflare's injected JavaScript-Detections
  inline script, which `script-src` blocks.
- `update.service-worker-precache` — active worker, the
  current build's bundle and string resources are in
  Cache Storage (the whole build precaches atomically,
  so a superseded build never slices next-build strings),
  and the shell exposes its update state and manual
  check.
- `update.old-worker-new-build-boots` — two-build fixture
  with the real shell scripts: install build A, swap the
  served build to B, reload, and the app must boot and
  land on B instead of stalling on the loading shell.
  Regression source: the old worker served the new
  index network-first, then refused the new boot scripts
  as superseded, so the update check never ran. The
  fixture redirects `/index.html` like Pages, so serving
  that redirected cached response for a navigation,
  which Chrome refuses, also fails the check.
- `nav.cold-deep-link-library` — cold `#library` seeds the
  library tab instead of booting home and rewriting the URL.
- `nav.tabs-and-fragments` — tapping Search/Library/Home
  writes `#search`/`#library`/`#home`.
- `nav.hash-edit-settings-about-back` — editing the fragment
  to `#settings` then `#about` navigates after boot, the
  screens differ, and Back returns to `#settings`.
- `nav.downloads-page` — editing the fragment to
  `#downloads` opens the dedicated Downloads page (empty
  state on a fresh profile), and Back returns.
- `interaction.soft-ripple-focus-ring` — press-and-hold on a
  settings row paints the soft ripple while held (released
  off-row, so no navigation), Tab paints the keyboard focus
  ring, and the press repeats under a dark colour scheme.
  `SETTINGS_ROW_Y` overrides the row centre if the settings
  layout moves.
- `search.typing-queries-proxy` — typing in search issues a
  successful search API call and changes the screen.
- `api.podcast-page` — podcast search returns a podcast whose
  first page, continuation page, and latest episode load
  through the proxy with no repeated episodes. Regression
  source: podcast pages always failed on web because the
  client stubbed every podcast call empty and the proxy had
  no podcast methods.
- `podcast.deep-link-loads` — a `#podcast/<id>` deep link
  loads the complete podcast page through the proxy and
  renders a different screen.
- `formfactor.tv-override` — the stored TV form-factor
  preference renders the rail form factor (screen differs
  from touch) and arrow keys are safe.
- `viewport.ipad-landscape-canvas` — iPad Mini 6 landscape
  geometry (1133x744 CSS px at scale 2) with iOS behaviors
  simulated in Chromium: safe-area insets overridden via
  CDP (47/24/20/47 px) and a stale portrait
  `visualViewport` stubbed in before page scripts run.
  Asserts `#root` and the canvas fill the layout viewport
  exactly at 0,0 (no padding squeeze, no stale-orientation
  root), then taps the far-right account button and the
  Settings row of its dialog and expects `#settings`.
  Regression source: the original patch 0112 sizing
  (safe-area padding plus visualViewport root sizing,
  since folded out of 0112) squeezed the displayed canvas
  while Compose kept mapping touches against the unpadded
  size — side strips, every touch off-position on iPad.

Full tier adds:

- `playback.stream-plays` — a `#song=` deep link plays via
  same-origin `/media/`, media-session title set, time
  advances.
- `playback.media-ranges` — head and suffix ranges answer
  206 with exact lengths and `Content-Range`; unsatisfiable
  answers 416.
- `playback.seek` — seeking +30s lands and keeps playing.
- `lyrics.fetch-and-render` — the lyrics button fetches
  lyrics (at least one 200) and renders a different screen.
- `viewport.ipad-rotate-fullscreen-lyrics` — iPad Mini 6
  landscape with simulated safe-area insets: play a song,
  open lyrics, expand to browser fullscreen, rotate to
  portrait (viewport and insets swapped), and the canvas
  must fill the portrait viewport exactly, still
  fullscreen; then a swipe down ending at the bottom
  edge must dismiss the player. Regression source:
  rotating fullscreen lyrics on iPad left an excessive
  dead strip below the lyrics, the scene keeping the
  landscape height, and swiping into that empty area
  stuck the sheet mid-drag with input blocked.
- `downloads.opfs-and-offline` — Download lands a complete
  file in OPFS with its index entry, `/downloads/` ranges
  (open/suffix/unsatisfiable) behave, after an offline
  reload the downloaded track plays from its OPFS object
  URL, and a same-length-corrupted copy falls back to
  the stream without undownloading itself: index and
  file remain after the playback error.

## Known limits and flake sources

- Tap coordinates assume the 412x915 touch layout (bottom
  nav thirds, player buttons). A layout redesign moves them;
  the check names say which tap failed, and screenshots in
  the out directory show where it landed. This is the price
  of canvas UI with no DOM semantics; prefer fragment,
  network, and element-state assertions when adding checks.
- Live checks depend on the real proxy and YouTube: lyrics
  providers intermittently 500/502 before a 200, and home
  content rotates. Checks assert shapes (a 200 among
  attempts, time advancing), never specific content, except
  the pinned artwork thumbnail and string sentinels.
- `--dist` mode applies `deploy/cloudflare-pages/static/
  _headers` itself, so header checks test the shipped rules
  against a local build; HSTS and canonical-host behavior
  are live-only. A dist must be the assembled deploy dist
  (stamped version/shell/worker), not a raw Gradle output.
- Safari/WebKit and installed-PWA behavior are not covered
  with a real WebKit engine; Chromium only, matching the
  deploy gate. The iPad landscape check simulates the two
  iOS viewport behaviors that matter there (safe-area
  insets, stale standalone-launch visualViewport) instead
  of emulating the device, so a WebKit-only quirk beyond
  those two can still slip through.
- Listen Together is capability-gated off and intentionally
  not covered; add a check here before enabling it.
