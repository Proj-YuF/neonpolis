# neonpolis

A downstream patchset that makes the upstream Metrolist client run on
the web as a progressive web app, under the neonpolis name. Metrolist
upstream does not want a web client, so this lives downstream
permanently; the Metrolist name remains only in upstream attribution,
package names, and other internal identifiers.

## Status

- Design is complete. See DESIGN.md.
- Verification spikes are complete. See spikes/.
- Seam patches 1-9 have landed in patches/. Common code no
  longer imports the transport library, the shared module
  compiles for wasmJs with web actuals and a proxy client,
  and a proxy server module reuses the direct implementation.
  See patches/README.md. Proxy operator notes are in
  docs/proxy.md.
- The web host is deployed as a static bundle:
  static assets on Cloudflare Pages, same-origin API and
  media routes to the proxy. The proven deploy path is
  deploy/cloudflare-pages/deploy.sh over the production
  distribution (`:webApp:wasmJsBrowserDistribution`);
  it refuses a development bundle, whose webpack eval
  devtool needed the `'unsafe-eval'` the CSP no longer
  allows. Deployment is manual through deploy.sh;
  merging to main deploys nothing. See
  deploy/cloudflare-pages/README.md.
- The series runs to patch 0121 (121 patch files,
  renumbered contiguously after folding fixup patches
  into the patches they fix and splitting lump
  patches; the next free number is 0121), on the
  2aee50cc upstream pin. Every subject carries one
  category header: [Web], [Proxy], [Shell],
  [Metrolist], [Brand], or [Tests]. Documentation
  lives in this repository, not in patches. The newest
  patches carry podcasts over the proxy, offer the
  source code by email on the web About page, consume
  browser safe-area insets inside the canvas, restore
  backup import actions on web (provider links parse
  on the proxy), and use the Material Web soft ripple
  and focus ring; podcast and provider-import proxy
  code needs a proxy image rollout before it serves
  live. Earlier patches precache every asset for
  offline boot, show
  the load card only on cold start and update, add
  the Updates and Downloads pages, keep downloads
  that error in playback, mint PO tokens on the
  client device in a sandboxed iframe on its own
  origin (deploy/mint), supplied to the proxy, which
  never mints tokens itself, and rebrand the client
  to neonpolis
  with the same logos. Canonical origin
  neonpolis.yuri.foundation, mint origin
  neonpolis-po.yuri.foundation, API origin
  neonpolis-api.yuri.foundation, with the
  pre-rebrand hostnames redirecting to canonical.
  All three hosts exist; the mint site is deployed
  to its own Pages project (neonpolis-po), and
  device minting is the only attestation path: the
  proxy carries no browser. Listen Together
  and Discord presence were
  removed outright: both were implemented but gated
  off and unavailable under web restrictions, so the
  codec, proxy relay, playback adapter, and presence
  test are gone, the settings entries are hidden, and
  the managers keep their early returns so a restored
  backup or deep link cannot connect. MVP fixes
  and later patches cover service-worker updates,
  the loading shell, form-factor selection, artwork,
  URL routing, attested SABR playback, which is
  the only proxy playback path, keyboard-aware
  navigation, proxy rate limiting, the production
  Binaryen arguments, capability gating for
  post-MVP surfaces, web file picker and export
  actuals with real storage and backup pages, and
  screen wake lock in the player, fullscreen lyrics
  with browser-fullscreen sync, bundled Google Sans
  Flex as the default web font, swipe-down player
  dismissal past the mini player, a build-versioned
  bundle URL,
  complete OPFS downloads recorded in the database
  with offline range playback and stream fallback,
  manual hash edits that navigate after boot with the
  back fragment tracking artist and album routes, and
  a web About page labelled WEB Release, and offline
  navigation that publishes local library and home
  content first, with downloaded deep links resolving
  from the database, and proxy resilience: idle
  session and media-entry expiry, single-use supplied
  attestation identities with bounded teardown, and
  one stream re-resolve on audio error
  so an expired media token resumes instead of
  failing, and a lone song followed by its radio
  queue as suggested entries with chips and
  continuation instead of stopping after one track,
  and lyrics preferences honoured by the proxy: the
  prefer-word-synced setting sent per request, an
  explicit LYPRIO miss answering empty instead of a
  500, and AUTO trying providers in the client's
  order, and playlist pagination that stops at the
  last page instead of continuing a complete page
  forever, and cold-start preloads so the bundle and
  both Wasm modules start downloading with the shell
  parse instead of after the end-of-body script runs,
  and a cold tab deep link such as #library seeding
  the first composition instead of booting home and
  switching after a delay, and
  the add-to-playlist picker listing a playlist created
  from it before its flow emits, instead of looking
  empty with Add disabled until the sheet closes, and
  tile taps staying alive while home sections load:
  the secondary-click detector no longer restarts on
  every recomposition, and a home shelf keeps its
  identity when a section publish changes its items,
  and the bundle and Wasm precached by the service
  worker at install, so an update downloads the next
  build in the background while the current one keeps
  playing, applying it reloads from Cache Storage, and
  a repeat visit survives HTTP-cache eviction, with a
  failed precache download failing the install so no
  mixed build can activate, and Media Session seekto,
  so scrubbing in the system media controls seeks
  within the current track instead of doing nothing,
  and busy OPFS writes retried in the sqlite worker,
  so a failed module load answers with its error
  instead of hanging home behind writer timeouts, and
  a write transaction in another tab no longer blocks
  this tab's database queue for the 10 s default, and
  the TV form factor working on web: LocalIsTv is
  provided, arrow keys move focus, and the canvas
  takes browser focus so a remote reaches Compose, and
  the canvas root staying at the layout viewport: patch
  0112's original safe-area/visualViewport root sizing
  squeezed the displayed canvas and offset every touch
  on iPad, so that sizing was folded out of 0112 in
  place, leaving its shell theme sync (guarded by the
  behavior gate's iPad landscape check).
  Known post-MVP gaps are
  tracked in docs/tracked-issues.md.

## Start here

- Read DESIGN.md first. It records every ruling and why.
- Read patches/README.md to compose, verify, and rebase the
  patchset.
- Read READING-NOTES.md for the platform guidance behind the design.
- Read the spike reports for what was proven and what was not.

## Upstream pins

These are recorded, not vendored. Clone them separately.
The Metrolist pin's source of truth is the Justfile; the
copy below is updated by `just export-patches` and verified
by `just check-pins`. See REBASE.md.

- Metrolist: 630437784cb6fa4c706c7c85df2238397f811091
  https://github.com/MetrolistGroup/Metrolist
- InnerTubeX: 96a4731632ef132eee52c8bdfd028c2dd62e194a
  https://github.com/MetrolistGroup/innertubex
- navigation3-browser: b01dcde8552b731e515ad6c3330c9405fec10439
  https://github.com/terrakok/navigation3-browser

## Layout

- DESIGN.md. The design record.
- READING-NOTES.md. Platform guidance notes.
- compose.sh. Clones or fetches the pinned Metrolist commit
  into a target directory, initializes the metroproto
  submodule at the recorded commit, and applies patches/
  in order. The pin is read from the Justfile.
  `./compose.sh --help` shows usage; `--verify` also runs
  the desktop compile/test gate.
- Justfile and scripts/rebase-series.sh. Deterministic
  checkout, classify, rebase, and export for the patch
  series. See REBASE.md. Agents follow
  .agents/skills/rebase-patch-series/SKILL.md.
- patches/. The numbered patchset.
  patches/README.md lists each patch and its purpose,
  the numbering rules, the gate evidence, and the known
  limits.
- deploy/. The Cloudflare Pages deployment: static
  assembly, same-origin proxy functions, and the locked
  deploy script. See deploy/cloudflare-pages/README.md.
- docs/. Tracked post-MVP gaps that are known, not bugs,
  the patch series re-review plan
  (docs/patch-series-rereview.md), the patch-code
  reduction audit (docs/patch-reduction-audit.md), and
  the fixed rebase procedure (REBASE.md).
- tests/behavior/. End-to-end behavior regression gate:
  boot, navigation, search, playback, lyrics, downloads,
  form factor, updates, headers. See its README.md.
- spikes/. Throwaway verification test builds, one folder each.
  - 01-dependency-wasm-audit. Which libraries publish a Wasm variant.
  - 02-wasm-compile. How far the shared code compiles for web.
  - 03-navigation3-history. Browser Back behaviour.
  - 04-room-sqlite-web. Browser database proof.
  - 05-sw-opfs-range. Offline download seeking in Chromium.
  - 05b-sw-opfs-range-webkit. The same suite in WebKit.
  - 06-proxy-proof. Logged-out server fetch and stream proof.
  - 07-ios-background-audio. iPhone background-audio test.

## Contributing

See AGENTS.md. In short:

- Small, one logical change per commit. No Gerrit
  Change-Ids on GitHub.
- Every commit carries an Assisted-By trailer naming the assisting
  company: Assisted-By: Meta. Deterministic daily-rebase bot
  commits are the exception.
- The daily upstream-rebase workflow advances the Metrolist
  pin in chunks of at most 24 commits. See REBASE.md.

## Licensing

See NOTICE.md. In short:

- Muse Spark's work is not copyrightable and is dedicated to the
  public domain under CC0-1.0.
- Patches that modify Metrolist contain GPL-3.0 material.
- The combined patched work is GPL-3.0.
- Upstream projects remain under their own licenses.
