# Patches

The downstream patchset, as numbered `git format-patch` files.
Upstream Metrolist is pinned, not vendored: the patches apply
on top of the pinned commit recorded in the top-level
README.md, currently:

- Metrolist: e30e8da765715f746dbe9710d81bbb345a2ee782
  https://github.com/MetrolistGroup/Metrolist

Patches apply in filename order. Each patch is one logical
change with its own commit message, Change-Id, and
Assisted-By trailer. Keep it that way: small changes, one
thing per patch, refactoring separate from behaviour change.

## The seam patches (1-9)

Patches 1-4 carve the seam a web target needs: shared code
talks to a service interface, and the direct transport
implementation sits behind it in a source set the web target
will not include. Patches 5-9 clear the remaining transport
imports from common code, add the wasmJs target with web
actuals and a proxy client, add the proxy server module,
and integrate the two. Patch order follows dependencies:
playback type clones land before the transport-import
removal that needs them.

1. `0001-Add-account-DTOs-and-session-state-surface.patch`
   Project-owned account DTOs (`AccountInfo`,
   `AccountListItem`) and a session-state surface
   (`MusicLocale`, `SessionState`) replace transport-library
   account and session types in repository and UI signatures.
   No credential leaves the mapping from the transport
   session, and the session key hash input is unchanged, so
   persisted cache entries stay valid.

2. `0002-Extract-MusicService-interface-from-repository.patch`
   The repository public surface is extracted verbatim as
   the `MusicService` interface in common code, and call
   sites are retyped to it. Transport types leave its
   signatures: playlist pages and suggestions carry the
   project session state, playback tracking becomes project
   types, and shelf continuations return the project
   `ItemsPage` type. This is the interface a proxy-backed
   implementation will implement.

3. `0003-Split-client-decorator-out-of-repository.patch`
   Offline database fallback, blocked-content filtering, and
   settings and session defaults move out of the repository
   into `ClientMusicService`, a common-code decorator
   wrapping any `MusicService`. Client behaviour then lives
   once, on every platform, and a proxy-backed implementation
   does not replicate it. Service DTOs split into their own
   file, and the direct implementation is constructed
   through an expect/actual factory.

4. `0004-Move-direct-implementation-to-nonWebMain.patch`
   A `nonWebMain` intermediate source set is added between
   `commonMain` and the platform source sets (Android,
   desktop, and iOS all include it), the transport
   dependency declaration moves there from `commonMain`, and
   the direct implementation files move behind the interface
   as pure renames, with a matching `nonWebTest` source set
   for their tests.

5. `0005-Clone-playback-stream-types-into-common-code.patch`
   Project clones of the playback stream types
   (`AudioQuality`, `ContentHints`, diagnostics, stream
   errors) replace transport types in common signatures.
   The SABR bootstrap becomes an opaque handle whose
   non-web actual is the transport type; it is never a
   common or serializable type. The minimal web playback
   DTO (`WebPlaybackResource`: signed media URL, format,
   duration, loudness) lands here, with the non-web
   mapping. A platform capability surface and a typed
   unsupported-feature exception land here too: post-MVP
   features stay present but disabled with a notice, not
   hidden.

6. `0006-Remove-transport-imports-from-common-code.patch`
   The remaining transport imports leave common code:
   account and session handling move behind expect ports,
   session state carries hashed keys instead of transport
   snapshots, the global wiring splits into a common
   facade and a platform backend, and pure helpers (URL
   parsing, cookie parsing) are reimplemented locally.
   Lyrics, swipe, and romanizer seams become expect
   declarations; their transport dependencies move to the
   non-web source set. After this patch, common code
   imports the transport library zero times.

7. `0007-Add-wasmJs-target-and-webMain-skeleton.patch`
   Bare `wasmJs()` target on the shared module (the
   browser host owns `browser()` later), web actuals for
   the expect surface, and a proxy-backed `MusicService`
   client. MVP methods post typed JSON to same-origin
   endpoints; post-MVP methods throw the typed
   unsupported error. Session and locale are per client:
   a hello call establishes them, and future paste-cookies
   login keeps cookies in client custody, sent per
   request and never stored server-side. The MVP is
   logged out.

8. `0008-Add-proxy-server-module.patch`
   A JVM proxy module in the patchset reuses the direct
   implementation and parsers server-side and returns
   DTOs, including every lyrics provider. Continuation
   state lives server-side behind per-client handles with
   expiry. Errors use one typed DTO with codes; full
   diagnostics stay in server logs. Playback resolves to
   the minimal DTO with a signed media URL; SABR is
   handled proxy-side by a from-start streaming segment
   cache that serves seeks from cached bytes, because
   mid-track SABR sessions demand attestation. The client
   never sees SABR.

9. `0009-Integrate-web-actuals-with-seam-expects.patch`
   Web actuals for the expects patches 5-6 added
   (capabilities all false, proxy-backed backend, identity
   romanizer, unsupported SABR fetch), the client/server
   contract unified, and the remaining wasm compile
   blockers fixed. `Dispatchers.IO` does not exist on
   wasmJs, so common code uses an `ioDispatcher`
   expect/actual.

## The web host patches (10-16)

Patches 10-16 build the web host on the seam: the PWA
shell and playback, offline storage, browser history,
the OPFS database, and same-origin serving from the
proxy.

10. `0010-Add-webApp-host-module.patch`
    A `webApp` module owns `browser()` and the executable
    binary; shared stays a library. The host renders the
    shared `MobileApp` through `ComposeViewport` into a
    minimal inline HTML skeleton with an M3 loading
    indicator, manifest, and icons, removed on the first
    frame. Playback is one reused HTML audio element with
    Media Session, resolving signed media URLs through
    the proxy. Lyrics fetch through the proxy. Sign-in
    stays present but disabled; the MVP is logged out.
    The root clean task moves to the base plugin:
    registering it by hand breaks `browser()` with a
    LifecycleBasePlugin clean collision.

11. `0011-Add-service-worker-and-OPFS-downloads.patch`
    Versioned precache of the shell, runtime cache-first
    for bundler assets and artwork, proxy API and media
    never cached. Updates wait for the user: no blind
    `skipWaiting`, an update prompt applies on restart.
    Downloads stream into OPFS files; the worker serves
    them under `/downloads/` with byte ranges (spike 05).
    Playback prefers the downloaded copy.

12. `0012-Bind-hierarchical-browser-navigation.patch`
    Browser Back pops the app hierarchy via
    navigation3-browser hierarchical mode, bound once in
    the same dispatcher subtree as the app back handlers,
    with no always-on root handler (spike 03 adapter
    rules). The fragment is display-only and does not
    track the internal route stack. Song deep links
    apply after the binding and start playback.

13. `0013-Add-sqlite-web-OPFS-database-driver.patch`
    Room installs the sqlite-web worker driver over a
    host-supplied worker implementing the driver protocol
    on the official sqlite-wasm build, persisting to
    OPFS (spike 04). The npm package is pinned by version
    and SHA-256 and fetched at build time; assets are not
    vendored. Cross-origin isolation headers are
    load-bearing.

14. `0014-Serve-web-distribution-from-proxy.patch`
    The proxy hosts the web distribution same-origin from
    `WEB_ROOT` (bundled by `installDist`), with SPA
    fallback, COOP/COEP/CORP isolation headers on every
    response, and cache policy: shell and bundle
    revalidate, icons and sqlite assets cacheable, API
    and media no-store. API-only when no distribution is
    present.

15. `0015-Configure-wasmJs-browser-distribution.patch`
    Shared declares the browser environment so npm
    resolution works through it, and settings declares
    the Node, Yarn, and Binaryen distribution
    repositories as ivy with content filters under
    PREFER_SETTINGS, because the Kotlin JS plugin's
    project repositories are rejected by
    FAIL_ON_PROJECT_REPOS.

16. `0016-Fix-proxy-serialization-and-static-hosting.patch`
    Live verification fixes: the proxy contract uses
    `kind` as the polymorphic discriminator because
    `AlbumItem.type` collides with the default, which
    broke search serialization; static hosting serves
    existing files itself instead of the shell for every
    path, with explicit wasm, module script, and
    manifest content types.

## The MVP fix patches (17-23)

Patches 17-23 come from the first real-browser pass over
the deployed dev bundle: home showed its error state,
opening Search crashed composition, Settings crashed on
a duplicate lazy-list key, and the loading shell did
not match the app layout.

17. `0017-Add-rich-install-screenshots-to-the-manifest.patch`
    Fuller manifest description, categories, display
    override, and six labelled narrow/wide screenshots
    for rich install prompts.

18. `0018-Return-benign-empties-for-unsupported-web-reads.patch`
    Post-MVP reads in the proxy client return benign
    empties instead of throwing: search history (the
    Search crash), account list, history, playback
    reporting, library sync, uploads, podcast reads,
    and user playlists. Library sync is empty-complete
    only while logged out, so reconciliation cannot
    delete local items. Only explicit remote writes
    still throw the unsupported notice.

19. `0019-Key-settings-root-groups-by-page-not-title.patch`
    Settings root groups key by first page id, not by
    title: on web the title string resources resolve
    asynchronously, every group briefly titles "", and
    the duplicate lazy-list key crashed Settings.

20. `0020-Log-home-load-failures-with-their-exception.patch`
    Home request failures and the loadHomeData catch
    log the exception; the web logger appends the full
    stack trace. A failing home load is diagnosable
    from the console.

21. `0021-Match-the-loading-shell-to-the-app-layout.patch`
    The HTML shell mirrors the home layout: compact
    header, chip row, banner card, section, three-column
    grid, mini-player pill, and a three-item bottom
    nav; a 96px rail from 600px, wider padding from
    840px, a 220px rail from 1200px, content capped at
    1200px. dvw/dvh sizing, interactive-widget, no
    overscroll, safe-area padding.

22. `0022-Do-not-let-local-hydration-block-home-publish.patch`
    Optional local database reads between home decode
    and publish (stored-song hydration, liked count)
    log and degrade instead of turning a successful
    remote load into the error state.

23. `0023-Match-shell-skeleton-to-home-placeholder.patch`
    The HTML shell rebuilds HomeLoadingPlaceholder with
    its own formulas (chip widths, speed-dial layout,
    carousel tile size) inside the scaffold chrome, and
    colors come from Material Web --md-sys-color-*
    tokens. No banner or mini-player: neither exists
    in the placeholder or at boot.

Gate evidence recorded when patches 17-22 landed, on
the build host in a rootless Podman JDK container:

- Clean build of the development browser distribution
  plus desktop, shared wasmJs, webApp wasmJs, and
  proxy compile. One earlier clean attempt failed
  without a captured cause; the rerun passed.
- Headless Chromium against the locally served build
  and against the deployment image itself: home
  publishes content, Search opens and returns results
  for a typed query, a result plays (player resolution
  200, media session state playing), and Settings
  renders all five root groups. No page errors.
- The deployed bundle that failed home did not match
  the patchset source: the same source tree built
  fresh publishes home, and the home API payload is
  structurally identical between the deployed proxy
  and a local one. The failure was in the shipped
  bundle, not the contract; patch 20 names any
  recurrence in the console.
- `git am` of patches 17-22 on the patch-16 tree
  reproduces the composed tree exactly.

## The shell, update, and playback patches (24-52)

Patches 24-52 come from running the deployed build:
service-worker cache poisoning and mixed-version
updates, the loading shell, form-factor selection,
artwork CORS, browser URL routing, and attested SABR
playback in the proxy. Several early patches in this
range are superseded in part by later ones; the entry
says so where that matters, and the final state is the
one the last patch in each chain leaves.

- `0024-Bump-service-worker-cache-version.patch`
  Cache version v1 to v2: the Pages Wasm bundle changed
  content under the same file name when its optimization
  flags were corrected, and runtime cache-first serving
  would have kept the broken bundle.

- `0025-Use-Material-Symbols-SVGs-in-shell-skeleton.patch`
  Hand-drawn shell icons become vendored Material
  Symbols Rounded SVG path data (Apache-2.0), filled
  home for the selected destination, matching the app
  navigation and top-bar icons.

- `0026-Add-initial-load-progress-card-to-shell.patch`
  A centered card over the skeleton tracks elapsed
  time, resources, and bytes via PerformanceObserver,
  with totals injected at deploy time. It fades when
  the first Compose frame removes the shell and offers
  retry after a 30 second stall.

- `0027-Restyle-load-card-to-surface-no-shadow.patch`
  The load card uses the surface colour, drops its
  shadow, and takes a 16px corner radius.

- `0028-Evict-poisoned-service-worker-cache-entries.patch`
  A cached HTML body under a .wasm URL breaks streaming
  compile on every later load. Content type is checked
  against the URL, mismatches are evicted and refetched
  past every cache, and mismatched responses are never
  cached. Cache version v3.

- `0029-Check-for-updates-via-version.txt-build-hash.patch`
  Deploy stamps one build hash into version.txt, the
  shell, and the service worker. The shell checks it
  past every cache on load, every 15 minutes, and on
  tab visibility; a mismatch updates the worker and
  surfaces the apply-on-restart prompt, which never
  interrupts playback. Per-build cache names give an
  accepted update clean caches; artwork survives.

- `0030-Add-form-factor-override-to-Appearance.patch`
  Appearance gains Auto, Touch, Desktop, TV, and
  Automotive. Auto infers from Client Hints with a
  matchMedia fallback on web; the choice switches
  layout at runtime through AdaptiveFormFactor.

- `0031-Canonicalize-base-URL-on-yuri.foundation.patch`
  Manifest id, start_url, and scope and the shell
  canonical and Open Graph URLs name the public base
  URL rather than the deployment hostname. The manifest
  half is reverted by patch 32; the shell tags stay.

- `0031-Place-form-factor-under-Display-density.patch`
  The form-factor setting moves under Display density
  in Appearance. Second patch numbered 0031; see
  Numbering below.

- `0032-Keep-manifest-URLs-same-origin-relative.patch`
  Absolute canonical manifest id/start_url/scope are
  ignored as cross-origin when served from the
  deployment hostname. Relative paths work on both
  deployments; the canonical base URL remains in the
  shell canonical and Open Graph tags.

- `0033-Back-off-sessionHello-retries-on-origin-failure.patch`
  Every API call funnels through ensureHello and
  failures were not cached, so an origin outage turned
  each caller into an immediate retry loop. Failures
  are negative-cached with exponential backoff from
  5s capped at 60s, reset on success.

- `0034-Scope-service-worker-cache-to-the-current-build.patch`
  caches.match() searched every cache, so a waiting
  update could pair new Wasm with the previous build's
  composeResources at the same stable URL, rendering
  truncated and mojibake strings. Matching is scoped
  to this build's caches, non-octet-stream .cvr bodies
  are rejected, and composeResources fetch past the
  HTTP cache on a miss.

- `0035-Fix-contributor-avatars-and-URL-safe-base64-decode.patch`
  Contributor avatars load from the avatar CDN, which
  sends CORS headers, instead of the redirecting
  profile URL. Base64 decoding becomes tolerant of
  both alphabets, with or without padding, at the
  lyrics and device-connect sites; a URL-safe payload
  had failed home load outright.

- `0036-Disable-tap-highlight-in-the-web-shell.patch`
  The shell suppresses the mobile tap highlight; the
  app draws its own pressed states.

- `0037-Pass-SABR-token-supplier-to-media-collection.patch`
  Media collection passed a null token supplier, so
  SABR demanded attestation part-way through a track
  and later range requests failed. The resource token
  supplier passes through. Its direct-URL range
  fallback is removed by patch 52.

- `0038-Guard-shell-builder-and-proxy-no-CORS-artwork.patch`
  The skeleton builder and load-card render guard
  against running after the first frame removed the
  shell. Artwork hosts without CORS headers route
  through the same-origin /artwork proxy in the
  service worker, cached under the proxy URL.

- `0038-Resolve-progressive-streams-before-SABR-in-proxy.patch`
  Progressive streams resolve first and serve ranges
  upstream, SABR as fallback. Superseded: patch 47
  makes SABR first with attestation, and patch 52
  removes progressive playback entirely. Second patch
  numbered 0038; see Numbering below.

- `0039-Extract-artwork-seed-colours-on-web.patch`
  Dynamic colour works on web: the Coil-decoded Skia
  bitmap is sampled through the same seed selection
  desktop uses, and the player service extracts
  dominant and gradient colours. No canvas, so
  cross-origin artwork cannot taint extraction.

- `0040-Force-service-worker-self-heal-on-version-mismatch.patch`
  A stale worker serving a stale shell only prompted
  in-app, so mixed-version clients stayed broken. The
  initial version check force-activates the new worker
  and reloads once per target hash, purging old caches
  if no worker waits. Shell documents are
  network-first so the shell cannot pin itself.

- `0041-Send-no-referrer-from-the-web-shell.patch`
  A no-referrer meta policy keeps the serving domain
  out of third-party fetches, images, and media.

- `0042-Purge-caches-and-bypass-HTTP-cache-on-update-apply.patch`
  Applying an update purges build caches, activates
  the waiting worker, and reloads under a cache-busting
  URL. The worker purges other builds before
  activating, precaches past the HTTP cache, and
  fetches stable URLs versioned and no-store, so an
  update no longer pairs with HTTP-cached resources
  from the previous build.

- `0043-Sync-browser-URL-with-current-route.patch`
  The app reports its current route fragment, using
  the paths the deep-link resolver accepts, with the
  expanded player as its own destination. The web host
  writes the fragment on tab switches, which never
  change back-stack depth, and feeds initial and
  manually edited hashes back in as deep links.

- `0044-Read-route-fragment-live-in-history-binding.patch`
  The history binding captured its destination lambda
  once, so every emission rewrote the URL back to the
  initial fragment. The fragment is held in a state
  object and read live.

- `0045-Add-form-factor-strings-to-values-en.patch`
  The en locale resources gain the form-factor labels
  patch 30 reads, so the setting renders its title,
  description, and mode names.

- `0045-Observe-route-fragment-with-snapshotFlow.patch`
  Tab state is read in child scopes, so the scope
  holding the SideEffect never recomposed on tab
  switches. The fragment is observed with snapshotFlow.
  Second patch numbered 0045; see Numbering below.
  Patches 48-49 finish this chain.

- `0046-Route-music.youtube.com-artwork-via-proxy.patch`
  Mix artwork from music.youtube.com, which sends no
  CORS headers, routes through the same-origin artwork
  proxy like the other no-CORS artwork hosts.

- `0047-Mint-page-bound-PO-tokens-in-proxy-Chromium.patch`
  The proxy mints page-bound PO tokens in headless
  Chromium over the DevTools protocol, with Fetch
  interception allowing only the single document
  request, so the interpreter runs in a real origin
  with almost no network. Tokens mint locally; no
  external token service. Playback resolves SABR-first
  with a progressive fallback, which patch 52 removes.
  Verified in the container image: attested SABR
  collection completed and all probed ranges answered
  206 with no attestation failure.

- `0048-Hold-tab-and-player-state-as-state-objects.patch`
  Tab and player state are held in explicit state
  objects so the route-fragment snapshotFlow reads
  current values instead of the initial ones; existing
  use sites are unchanged.

- `0049-Notify-route-fragment-at-mutation-sites.patch`
  Route-fragment notification happens imperatively
  where navigation mutates: tab selection, route open
  and back, player visibility, and player sheet anchor
  and navigation actions. This is what makes tab
  switches move the URL.

- `0050-Add-manifest-shortcuts-for-main-tabs.patch`
  The installed app offers home, search, and library
  shortcuts over the verified deep-link fragments,
  reusing the existing app icon.

- `0051-Keep-bottom-navigation-clear-of-system-bars.patch`
  The slim navigation bar applies height before
  window-inset padding, so it grows by the inset
  instead of squeezing its items on edge-to-edge
  displays. The shell pins the Compose host element to
  100dvw/100dvh so the canvas tracks the dynamic
  viewport.

- `0052-Remove-progressive-fallback-from-proxy-playback.patch`
  Attested SABR is the only proxy playback path.
  Resolution fails with typed attestation errors when
  no browser can mint or no attested profile results;
  the tokenless progressive re-resolve and direct-URL
  serving are deleted. Mint acceptance is a
  per-visitor lottery, so resolution retries with a
  fresh attestation identity, bounded, until collection
  answers protection status 1, and only then hands out
  the media path. Verified in the container image over
  four fresh runs: all probed ranges 206, collection
  byte-complete, no 502; with no browser, resolution
  answers 503 attestation-unavailable.

- `0053-Hide-bottom-navigation-while-keyboard-is-up.patch`
  VirtualKeyboard geometrychange, with a visualViewport
  fallback, hides the bottom navigation and mini player
  while the keyboard is up, matching Android IME parity.

- `0054-Add-basic-rate-limiting-to-the-public-proxy.patch`
  The public site has no access gateway, so the proxy
  rate limits itself: token buckets per client address
  and per client session, a global backstop, stricter
  player limits with concurrency caps, generous media
  limits, environment overrides, and a stable
  per-browser client id from the web client. Live 429
  behaviour is unverified until a new image deploys.

- `0055-Race-attestation-identities-and-reuse-accepted-ones.patch`
  Playback runs under a disposable attestation identity
  (fresh visitor, own Chromium profile). An identity
  SABR has accepted is kept and reused across tracks;
  otherwise fresh identities race in parallel waves of
  four, the first protection status 1 wins, and losers
  are cancelled and closed. Sixteen attempts total, then
  a typed attestation error; no progressive fallback.
  tini runs as PID 1 in the proxy image to reap orphaned
  Chrome descendants. Verified in the container image:
  four tracks in one session answered 200 with 206
  ranges, accepted-identity reuse at 0.36-0.45 s, a
  fresh client racing in 1.6 s, waves at 1.6-6.5 s, and
  zero zombies.

- `0056-Remove-stray-static-routes-from-HEAD-media-handler.patch`
  Patch 0014 left two webStaticFiles calls inside the
  HEAD /media handler, so every HEAD media request
  re-registered the static routes on the live routing
  tree. Both are removed; the routing-level
  registration remains.

- `0057-Use-proven-Os-arguments-for-production-Binaryen.patch`
  The Kotlin plugin's default Binaryen arguments run
  whole-program passes that never completed for this
  app, so the production distribution never built.
  BinaryenExec.binaryenArguments is overridden in
  webApp/build.gradle.kts with the deploy.sh-proven
  -Os set and only the feature flags the module
  uses; custom-descriptors, tail-call, and
  extended-const stay off. The production
  distribution then builds in 7m 50s on the build
  host (rootless Podman JDK container, 6 GiB,
  4 CPUs): 112 files, 41,546,025 bytes, app Wasm
  21,842,409 bytes (gzip 6,014,501), metrolist.js
  948,643 bytes minified (gzip 153,435). Both Wasm
  modules validate under Binaryen 132 with only the
  proven flags and under Node's
  WebAssembly.validate.

- `0058-Gate-unsupported-capabilities-in-the-UI.patch`
  PlatformCapabilities gains cast, deviceConnect,
  listenTogether, screenshotBlocking, videoPlayback,
  animatedCovers, wrappedAudio, and
  lyricsRomanization, all false on web. Cast,
  screenshot-privacy, video, animated-cover,
  romanization, DeviceConnect, and Listen Together
  entry points stay visible but disabled with the
  unsupported notice instead of looking enabled and
  failing silently, opening a blank surface, or
  reconnect-churning a session whose codec throws.
  The web controller reports audio processing and
  pitch unavailable and implements the sleep timer
  through the shared controller; a failed statistics
  export shows its failure notice. Verified on the
  build host in a rootless Podman JDK 25 container:
  desktop, desktop app, shared wasmJs, webApp
  wasmJs, and proxy compile in one run; desktopTest
  647 tests with 7 environmental failures and 3
  skipped.

- `0059-Add-web-file-picker-and-export-actuals.patch`
  One shared web picker actual (showOpenFilePicker
  where available, transient input element otherwise,
  cancel detection on both paths) plus anchor-download
  export. Playlist cover pick/save, statistics PNG
  export, font import into OPFS, log export, and
  MetroEQ profile import stop being stubs; the storage
  page reports OPFS usage by category and clears
  downloads, and the backup page exports and restores
  the shared zip format with a new WEB platform value,
  staging the restored database in OPFS and swapping
  it in at startup before Room opens it. Legacy
  preference-file settings, database version 1, WAL
  sidecars, foreign backups, and playlist-file import
  remain unsupported on web. Verified headless against
  the development distribution for every surface
  except statistics export, whose share action needs
  play data; Safari picker behaviour is unverified.

- `0060-Keep-the-screen-awake-in-the-web-player.patch`
  The keep-screen-on setting (Never, Player, Lyrics, or
  both) now works on web through the Screen Wake Lock
  API, under the same rule as Android and iOS: expanded
  player, playing, and the mode allows the current
  lyrics state, so fullscreen lyrics stay awake in
  Lyrics and both modes. The lock releases on pause,
  player collapse, setting change, or page hide, and
  re-acquires when the page becomes visible again while
  the rule still holds; a request resolving after pause
  or hide is released at once. Browsers without
  navigator.wakeLock and refused requests degrade to
  no lock. Verified with a headless mock of the API
  (acquire, pause and hide release, visible re-acquire,
  deferred acquire, refusal, pending races, system
  release, unsupported browser) and shared and webApp
  wasmJs compiles on the build host; the desktop
  compile failure in that copied tree (unresolved
  Listen Together proto import) is pre-existing there.

- `0061-Add-fullscreen-lyrics-view-on-web.patch`
  Expanded lyrics were fullscreen only inside the app.
  Expanding now requests browser fullscreen for the app
  root and collapsing exits it; leaving browser
  fullscreen by Esc or system gesture collapses the
  in-app view too. A refused or unavailable request (no
  user activation, iPhone Safari) leaves the expanded
  view up, and Esc still collapses it. F toggles
  expansion while lyrics are visible, ignoring modified
  keys and text entry, and only fullscreen this sync
  entered is exited by it, so F11 and video fullscreen
  are left alone. Landscape lyrics expansion and
  overlay controls are enabled in the mobile host, as
  on Android phones, so wide windows get the view; the
  fullscreen root pads by the safe-area insets over the
  100dvw/100dvh shell. The lyrics are the shared view,
  word-timed sync included, and non-web platforms keep
  their in-app fullscreen through a no-op actual.
  Verified on the build host in a rootless Podman JDK
  25 container: desktop, desktop app, shared wasmJs,
  webApp wasmJs, and proxy compile in one run, and the
  sync logic passes a headless DOM test (enter, browser
  exit, collapse without echo, refused request, Esc, F,
  foreign fullscreen, unsupported browser). Real-browser
  fullscreen behaviour is unverified.

- `0062-Bundle-Google-Sans-Flex-as-the-web-default-font.patch`
  Google Sans Flex (SIL OFL 1.1) ships with the web
  distribution as vendored static instances for Regular,
  Medium, SemiBold, and Bold, instantiated from the
  googlefonts/googlesans-flex v5.000 variable font, with
  the license beside the files. It is the default web
  family in Compose typography and in the loading shell,
  precached by the service worker, with no runtime font
  CDN. The Fonts page lists it and System default above
  the import and reset actions from 0059; the choice
  persists in a webFontChoice setting, an imported font
  still wins over both, and choosing a listed family
  clears the import. Verified headless against the
  development distribution: all four weights fetch
  same-origin, Google Sans Flex shows active by default,
  and choosing System default persists across reload.

- `0063-Dismiss-the-player-on-swipe-down-past-the-mini-player.patch`
  Android dismisses the player sheet when it is swiped
  down past the mini player and stops playback; the
  shared mobile shell never wired that up, so on web the
  mini player dragged down and sprang back. The playback
  controller gains prepareDismissal, mirroring Android:
  it captures the current track and returns the stop
  action for a completed dismissal, or null where
  unsupported, and the sheet preparation may decline.
  The shell passes it through except for a Listen
  Together guest and exposes Android's Stop accessibility
  action on the mini player. The web controller stops by
  halting and unloading the audio element, cancelling
  the sleep timer, clearing the queue and current song,
  and clearing Media Session metadata, which also gains
  a stop action; a track started during the dismiss
  animation is not stopped. Swipe down on the expanded
  player still collapses to the mini player. Verified
  on the build host in a rootless Podman JDK 25
  container: desktop, desktop app, shared wasmJs,
  webApp wasmJs, and proxy compile in one run with the
  development distribution, and headless Chromium
  against that distribution and the proxy: expanded
  swipe down collapses to the mini player, a small
  mouse drag on the mini player springs back with the
  track kept, and mouse and touch swipes down on the
  mini player dismiss it, clear the track, and clear
  Media Session state. The stream itself answered 503
  in that run, so audible playback stopping is
  unverified.


- `0064-Add-Listen-Together-codec-and-relay-for-web.patch`
  Listen Together gains a web codec and a proxy relay,
  but stays gated off pending deploy verification. The
  portable protobuf codec iOS uses is already common
  code; web now uses it with a pure-Kotlin gzip (full
  RFC 1951 inflate inbound, stored-block deflate
  outbound, so plain envelopes are sent), because Okio
  has no gzip on wasmJs and the browser compression API
  is asynchronous while the codec is synchronous. The
  second blocker is Origin: browsers always send one on
  the WebSocket handshake and the default server answers
  403 to any Origin value, verified live, so the manager
  dials a same-origin relay on web and the proxy opens
  the upstream socket with no browser headers. The relay
  is allowlist-only (LISTEN_TOGETHER_RELAY_HOSTS,
  default the default server, wss only), frame-capped
  at the 256 KiB envelope limit, and counted against
  the API rate limit plus connection caps. Verified on
  the build host in a rootless Podman JDK 25 container:
  shared wasmJs, webApp wasmJs, desktop, desktop app,
  and proxy compile; gzip tests pass against zlib
  fixtures and a captured live server_capabilities
  payload; relay tests pass, including Origin dropping;
  and a live capability handshake through the relay
  against the real server succeeds with a browser Origin
  on the client side. Unverified: the deployed Pages
  101 pass-through and a browser session end to end, so
  the 0058 gate stays until those are checked.

- `0065-Load-the-web-bundle-under-a-build-versioned-URL.patch`
  The shell loaded metrolist.js at its plain stable URL,
  which shared edge caches served stale and immutable
  across builds: a current shell paired with a previous
  build's bundle, which compiled a Wasm file the current
  deploy no longer contained and never booted, or garbled
  string resources when it did. Found by an exhaustive
  headless route pass against the live site, where fresh
  profiles alternately booted, garbled, and stuck on the
  loading card depending on which cache generation their
  location was served; blocking the service worker and
  forcing the versioned bundle URL booted clean in
  seconds with no garbled text on any route. The bundle
  URL now carries a __v placeholder stamped with the
  build hash at deploy, and precache fetches go out under
  the versioned query, stored under the original URL.
  Assembly refuses to ship without the placeholder, and
  the deploy gate asserts the live shell loads the
  versioned URL.

- `0066-Download-complete-files-over-proxy-media-ranges.patch`
  Web downloads kept only the first proxy media range:
  the media endpoint answers every request, including
  one with no Range header, with a bounded 206, and the
  single fetch stored that prefix and indexed it as a
  complete download. Verified live: a 3,449,447 byte
  track downloaded as 1,048,576 bytes. The download is
  now a range loop verifying each chunk and the stored
  size against the Content-Range total before indexing,
  retrying transient failures from the same offset and
  an expired media token once with a fresh URL, naming
  the file from the response content type, requesting
  persistence before writing, checking the total
  against quota before creating the file, and removing
  partial files on failure.

- `0067-Record-web-downloads-in-the-database.patch`
  A web download wrote an OPFS file and a localStorage
  index entry and no database record, so the badge,
  menu state, library downloaded list, and offline
  gating never saw it. A completed download now writes
  the iOS record: song and artists when absent, a
  KIND_DOWNLOAD cached_audio row, and the song marked
  downloaded. Removal and clear-all delete the record
  with the file. Startup reconciliation drops rows
  whose file is missing or the wrong size, index
  entries with no row (unverifiable downloads from
  before recording, which kept only the first media
  range), and orphan files, and restores a lost index
  entry for a valid row.

- `0068-Fall-back-to-the-stream-when-a-download-cannot-play.patch`
  Playback preferred the downloaded copy on its index
  entry alone and ignored the audio element error, so
  a missing or corrupt copy failed silently on every
  play. The poll loop now watches the error: a failing
  download drops its index entry and record and falls
  back to the stream once; a stream error surfaces as
  unavailable. A downloaded song also resolves from
  its database row when the metadata fetch cannot
  answer. Service-worker range serving answers 416
  for an empty file instead of a negative
  Content-Range end, ignores malformed or multi-range
  headers with the whole file per RFC 9110, and drops
  the year-long immutable cache header on OPFS files.
  Verified headless on the build host against the
  development distribution with the live proxy behind
  it: stream playback, a menu download stored at the
  exact resolved size (3,157,436 bytes), the menu then
  offering removal, the full range matrix, quota
  reporting (persist() not granted in the headless
  profile), offline OPFS playback with a seek to
  183 seconds, persistence across a browser restart
  offline, legacy and orphan reconciliation, and
  fallback to the stream when the file is deleted
  under a live index entry. App-level offline
  navigation still stays on its loading skeleton; see
  docs/tracked-issues.md. Desktop, desktop app, shared
  and webApp wasmJs, and proxy compile in one run;
  desktopTest reaches the known Skiko native-library
  environmental failure only.

- `0069-Keep-the-root-history-entry-on-the-tab-fragment.patch`
  Opening an artist or album notified its fragment
  before the hierarchical navigation binding pushed its
  current entry, so the fragment was written into the
  root entry. Backing out landed on that root entry
  still naming the route just left, and the URL lagged
  the app until the next navigation. Route-fragment
  notification now also reports whether the destination
  is the root tab; the web host skips writing a pushed
  fragment into the root entry and lets the binding
  push carry it, so the root entry keeps the tab
  fragment backing out returns to.

- `0070-Apply-manual-hash-edits-after-boot.patch`
  A manual URL edit fires popstate with a null state
  and then hashchange, verified in headless Chromium,
  so the listener that suppressed hashchange near any
  popstate suppressed manual edits too: editing the
  fragment after boot never navigated. The listener now
  reports the preceding popstate's marker. An empty
  marker is a manual edit and navigates as a deep link,
  with the entry the edit created stamped root or
  current by whether the fragment names a tab, since
  the binding refuses unmarked entries. A binding
  marker while a route is open is the binding's own
  traversal and stays suppressed; at the root it lands
  on an entry a manual edit created and is followed
  chronologically. A cleared fragment goes home.
  Verified headless against the production distribution
  on the build host: boot at #home on the root entry, a
  URL-bar-style edit to #settings navigated and stamped
  the current entry, Back returned to #home on the root
  entry, an edit to #artist/<id> navigated, Back
  returned to #home with no lag, edits to #about and
  then #search navigated, and Back from #search
  followed chronologically to #about, with no page
  errors. Desktop, desktop app, shared and webApp
  wasmJs, and proxy compile in one run, and the merged
  series through this patch compiles shared and webApp
  wasmJs and desktop.

- `0071-Label-the-web-About-page-WEB-Release.patch`
  The About badges read the visitor's machine and the
  build type. On web the architecture actual returned
  navigator.platform, so the deployed PWA called
  itself "LINUX X86_64" on a Linux desktop, and the
  release-task check stamping BuildConfig.DEBUG did
  not recognize wasmJsBrowserDistribution, so the
  production bundle also called itself "Debug". The web
  architecture is now "web" and BrowserDistribution
  counts as a release task; development executables
  still stamp DEBUG=true. Verified in the same headless
  run: the production distribution's generated
  BuildConfig stamps DEBUG=false and the About badges
  read the version, WEB, and Release.

- `0072-Publish-browser-network-state-on-web.patch`
  The shared offline paths key off
  PlaybackNetworkStateStore, and only the iOS and JVM
  monitors published to it, so on web the store kept
  its connected default forever. With the network off,
  home, library, and search waited on network refresh
  and retry instead of publishing local content first.
  The web host now publishes navigator.onLine before
  composition and on the browser online and offline
  events, with a fresh scope per transition. Home
  takes its offline snapshot path, search and playlist
  reads fall back to the local database, and library
  sync waits for reconnect.

- `0073-Resolve-downloaded-deep-links-from-the-database.patch`
  A song deep link resolved metadata over the network
  first and only fell back to the database row when
  that fetch failed, so offline a downloaded song, its
  record, and its OPFS file could all be present and
  the link still never played. A downloaded song now
  resolves from the database first, as does any known
  song while offline. Online without a download,
  metadata stays first so it stays fresh.

- `0074-Publish-local-library-and-home-before-refresh.patch`
  Library local content only loaded while the library
  was on screen and the startup refresh waits on the
  network, so offline the library stayed on its
  loading skeleton despite a download record and file,
  and a refresh retry could put the skeleton back over
  downloaded songs. The local library now loads once
  at startup under the observed-reload mutex, refresh
  requests a local reload before the network, and the
  skeleton stays off local content while refresh runs.
  Home likewise publishes its restored snapshot while
  the session is unknown, which offline is permanent,
  instead of discarding it for a network answer; the
  first known session refreshes it rather than
  clearing it, and a known different session still
  discards it. Verified headless on the build host
  against the development distribution with the live
  proxy behind it, fresh profile: stream playback, a
  menu download at the exact resolved size, then with
  the network off the song deep link plays the
  download in the app, a seek past the first media
  range answers, the download plays again after a
  browser restart still offline, home publishes its
  restored snapshot in offline mode, and the library
  renders local content and its Downloaded tile
  reaches the song, which plays from the download.
  Desktop, desktop app, shared and webApp wasmJs, and
  proxy compile in one run with the development
  distribution.

- `0075-Apply-density-and-app-language-on-web.patch`
  Settings audit: display density persisted but no web
  consumer read it, the app-language picker wrote
  nothing on web (the platform actual was a no-op the
  shared host relied on to persist), home-section
  visibility never rendered because the host supplied
  no sections, and the mobile-data animated-artwork
  switch stayed live while animated covers are gated
  off. The web appearance provider now scales density,
  window info, and touch targets, applies the selected
  language to the resource environment and layout
  direction, and the language actual persists the
  choice. Home sections render and toggle, and the
  animated-artwork switch is capability-gated.

- `0076-Gate-crash-reporting-and-honour-diagnostic-logging.patch`
  The Sentry switch rendered live with no Sentry client
  on web, resume-on-Bluetooth-connect rendered live
  with no browser audio-route event, and diagnostic
  logging persisted while the web log retained and
  exported lines regardless. Crash reporting and
  Bluetooth resume are capability-gated with unsupported
  notices; the diagnostics log records and exports only
  while logging is enabled.

- `0077-Send-the-audio-quality-setting-to-the-proxy.patch`
  Audio quality persisted but the proxy client hardcoded
  auto quality and AAC. Resolution now sends the setting
  and prefers Opus when the browser can play it; the
  proxy maps low and high onto the Opus branch and
  rejects unknown values. Downloads follow the same
  choice.

- `0078-Honour-Player-settings-in-the-web-controller.patch`
  The web playback controller read no settings. It now
  honours keep-paused-on-song-change, auto-skip on
  error, Media Session seek duration, varispeed and
  persisted playback speed, SponsorBlock skipping,
  loudness normalization, pause on mute,
  prevent-duplicate queue tracks, real shuffle with
  legacy and persistent modes, auto-load-more radio,
  local listen-history recording under the history
  settings, and auto-download on like.

- `0079-Persist-and-restore-the-web-playback-queue.patch`
  Persistent queue, resume-on-open, and
  remember-shuffle-and-repeat persisted with no web
  checkpoint behind them. The controller checkpoints
  queue, index, position, and modes into the existing
  persistent state setting and restores on boot:
  ask, continue, or paused per resume-on-open, with
  shuffle and repeat only when remembered.

- `0080-Crossfade-and-skip-silence-on-web.patch`
  Crossfade with duration and gapless-album exemption
  preloads the next song on a second element, rides the
  shared equal-power gains, and swaps elements without
  reloading; manual changes cancel the fade. Skip
  silence taps the element output through captureStream
  into an analyser, a copy that never reroutes
  playback, and steps forward through silence;
  browsers without the tap degrade to no skipping.
  Gate for 0075-0080: desktop, desktop app, shared
  and webApp wasmJs, and proxy compile in one run on
  the build host, and patches 0081-0085 apply cleanly
  on top. Runtime behaviour in a real browser is not
  yet verified.

- `0081-Expire-idle-proxy-sessions-without-new-requests.patch`
  Proxy session eviction only ran on new requests, so
  idle sessions held browsers open indefinitely in quiet
  periods, LRU eviction could close a session mid-
  resolve, media range requests created full sessions
  for rotating identities, and continuation handles
  had no total cap. A background sweep expires idle
  sessions, busy sessions are never evicted, media
  requests take no session, and handles are capped in
  total with least-recently-used eviction.
- `0082-Expire-media-entries-and-fix-cache-accounting.patch`
  Failed or abandoned media collections held their
  segments and cache budget forever, and the expired-
  token path removed entries without cancelling the
  collector or returning bytes. One removal path now
  does both exactly once; entries sweep at token
  expiry and after failed collection, and budget
  eviction prefers failed, completed, then abandoned
  entries. Readers are never evicted.
- `0083-Bound-attestation-identity-health-and-browser-teardown.patch`
  Accepted attestation identities were reused until
  SABR rejected them mid-track, and infrastructure
  failures retried the same broken identity forever.
  Identities now retire on age (twelve hours by
  default) or repeated infrastructure failures, a dead
  browser is replaced in-call, and teardown closes the
  bridge pipe first so Chrome is reaped by its parent;
  the bridge kills Chrome when its stdin ends, so a
  dead proxy leaves no orphaned browser.
- `0084-Re-resolve-the-web-stream-once-on-audio-error.patch`
  An expired media token after a long pause, an
  evicted cache entry, or a proxy restart turned
  resume or seek into a dead player. The web player
  re-resolves once and resumes at the same position
  before auto-skip or unavailable. Attested SABR
  only; no progressive fallback.

- `0085-Keep-Chrome-temp-dirs-inside-the-identity-profile.patch`
  Chrome leaves com.google.Chrome.* temp dirs in
  TMPDIR per launch when killed, accumulating under
  identity churn. The bridge spawns Chrome with
  TMPDIR inside the identity profile, so profile
  deletion cleans them. Found in load testing.

- `0086-Follow-a-lone-song-with-its-radio-on-web.patch`
  A lone song played as a one-item queue and stopped:
  headless Chromium against the live site showed a song
  deep link playing with no radio request at all and
  pausing at the end of the track. Auto-load-more
  appended one radio page to the queue near its end,
  but recommendations never showed as suggested queue
  entries, the radio chips never appeared, and no
  continuation kept the feed going. The radio queue now
  bootstraps for a lone song, an explicit radio, a
  multi-song queue, and a restored queue, honouring
  the classic recommendations and auto-load-more
  settings, with a finite queue deferring the fetch
  until it can be extended. Suggestions are filtered
  like iOS, chips select their feed, the continuation
  extends the feed near the end of the queue, and the
  end of the queue promotes the next suggestion,
  fetching a page first when none is loaded. playQueue
  keeps its title and startRadio keeps the playing seed
  track and its position. Verified headless on the
  build host against the development distribution with
  the live proxy behind it: a song deep link plays,
  startRadioQueue answers, and seeking to the end
  advances into the first radio suggestion with a
  second player resolution. Desktop, desktop app,
  shared and webApp wasmJs, and proxy compile in one
  run with the development distribution, and compose.sh
  applies the series through this patch cleanly.

- `0087-Honour-lyrics-preferences-in-the-web-proxy.patch`
  The prefer-word-synced setting persisted on web but
  the lyrics request never sent it, so the proxy always
  used its word-synced default; the fetcher now sends
  it per request with the provider order, enabled set,
  and caption preference. An explicit LYPRIO request
  answered a proxy 500 when LYPRIO was not configured
  server-side or its upstream failed, because the
  direct client throws for both; explicit LYPRIO now
  answers empty, so the caller's provider loop falls
  back to the next provider, while other providers
  keep the failure signal the provider search relies
  on and cancellation still propagates. AUTO also
  reordered the client's providers, putting LYPRIO and
  its fallbacks first whatever order the client sent;
  AUTO now tries providers in the client's order, with
  only the YouTube fallbacks last. Verified on the
  build host: new proxy tests cover client order,
  disabled providers, and explicit LYPRIO empty
  answers, desktop, shared and webApp wasmJs, and
  proxy compile in the same run, and compose.sh
  applies the series through this patch cleanly.

- `0088-Stop-playlist-pagination-at-the-last-page-on-web.patch`
  Every playlist page on web reported more pages to
  load, including the last one: the proxy put a
  continuation handle on every playlist page DTO and
  the web client derived hasMore from handle presence
  instead of the DTO hasMore field, so loaders looping
  while hasMore -- complete() behind play-all, shuffle,
  and download -- requested the same complete page
  forever, and playlist suggestions always reported
  canReload. Handles are now issued only for pages
  that can continue, and the client trusts hasMore and
  canReload over handle presence, so either side alone
  stops the loop against an older peer. Found by a
  search and browse parity pass against the live
  proxy: all nine search filters, filtered
  continuation, summary, suggestions, home chips and
  chip feed, browse pages, shelf continuation, and
  artist and album pages answered correctly, while a
  playlist continuation loop showed hasMore false with
  a handle present on every iteration. Verified on the
  build host: proxy compile and tests and shared
  wasmJs compile pass in one run.

- `0089-Checkpoint-qualified-history-while-a-song-plays-on-web.patch`
  Local listen history was recorded only when playback
  advanced to another song or stopped. Closing the tab
  mid-track is the normal end of a web session, so a
  qualified play was lost entirely: in a library and
  playlists CRUD pass against the live deployment, a
  38-second play left no history entry after the tab
  closed, while create, rename, delete, add and remove
  songs, like, history on skip, and offline local
  playlists all passed. The history event is now
  written as soon as the play qualifies under the
  history-duration setting, and its play time and the
  total-play-time counter are checkpointed every ten
  seconds of further play; writes for one session are
  chained so a checkpoint and the final flush cannot
  insert two events. Restarting the same song through
  playIndex also flushes first instead of discarding
  the accumulated play. Verified on the build host:
  shared and webApp wasmJs compile with the
  development distribution, and headless Chromium
  against that distribution played a song past the
  threshold, closed the tab without advancing, and
  showed the history entry on reopen. Desktop compile
  in the same run failed before this change's code on
  an unresolved Listen Together proto import in the
  composed tree.

- `0090-Preload-the-web-bundle-and-Wasm-on-cold-start.patch`
  The shell preloaded only the regular font. The bundle
  script sat at the end of the body and the two Wasm
  modules were discovered only once it ran, so the
  largest cold-start downloads started last, in series
  behind the HTML, the script, and its parse. Live
  measurement (build 30267b30ac866d6a): shell 27,323
  bytes, metrolist.js 968,965 bytes (163,637 brotli),
  Wasm modules 5,960,139 and 3,013,626 bytes on the
  wire, initial-load estimate 41 files and 35,539,468
  bytes. The head now preloads the versioned bundle and
  leaves a placeholder deploy stamps with one fetch
  preload per hashed Wasm module in dist, largest
  first; the preloads carry no crossorigin attribute
  because both instantiateStreaming fetches use
  same-origin credentials and an anonymous preload
  would download each module a second time. Deploy
  fails assembly without the placeholder and the
  verify gate asserts every preload, live and in dist.
  Verified by composing the full series cleanly and a
  dry-run deploy assembly stamping both preloads; the
  live cold-start gain is unmeasured until this build
  deploys.

- `0091-Seed-the-initial-tab-from-the-URL-fragment-on-web.patch`
  A cold #library deep link booted the home tab, which
  notified its fragment and rewrote the URL to #home,
  and only applied the library link after a 500 ms
  delay. A reload in that window -- an update apply is
  the observed case, from a library and playlists CRUD
  pass against the live deployment -- landed on home
  and lost the deep link, and the library became active,
  and started publishing local content, only after the
  switch, so the cold library sat on its spinner behind
  home. The web host now reads a tab fragment from the
  URL before first composition and seeds the initial
  tab and route fragment with it; a tab is the root
  destination, so the history binding's root entry keeps
  the same fragment, pushed routes still apply after
  the bind, and an exact tab fragment is not re-applied,
  which would run the same-tab refresh. Verified on the
  build host: shared and webApp wasmJs compile in one
  run, and compose.sh applies the series through this
  patch cleanly.

- `0092-Gate-Discord-presence-on-web.patch`
  Discord rich presence was reachable in web settings
  even though it cannot work there. Verified first:
  the integration defaults off, the gateway is plain
  wss with JSON encoding and compression off in the
  identify payload, which a browser could open, and
  the op 3 presence payload carries since, activities,
  status, and afk with Discord field limits applied.
  But the web host never initialises DiscordRpcManager,
  so the login action dereferenced its uninitialised
  auth client and surfaced a misleading no-browser
  error, login cannot complete in a tab because
  Discord redirects to the metrolist-auth custom
  scheme, and nothing on web drives presence updates.
  A discordPresence capability is now true off web and
  false on web: the page subtitle and master switch
  carry the not-available notice, the switch reads off
  even when a restored backup enabled the integration,
  the account, login, refresh, and preview surfaces
  stay disabled, and the manager refuses to start
  where the capability is missing, so a restored token
  cannot connect silently. A presence payload test
  pins the wire shape and field limits with no account
  or gateway. Verified on the build host: compose.sh
  applies the series through this patch cleanly,
  shared and webApp wasmJs compile in one run, and the
  presence test passes standalone against the composed
  sources. Desktop compile in the same run failed
  before this change's code on the unresolved Listen
  Together proto import already recorded under 0089,
  which also blocks the proxy and test compiles.

- `0093-List-a-picker-created-playlist-before-its-flow-emits.patch`
  Creating a playlist from the add-to-playlist picker
  auto-adds the song and closes the sheet, but on web
  the add transaction takes seconds and the
  editable-playlists flow requery queues behind it on
  the single database worker. Until the sheet closed,
  the picker listed no new playlist -- with no other
  playlists it looked empty -- and Add stayed disabled
  with no visible selection, even though the song was
  being added; a library and playlists CRUD pass
  against the live deployment recorded the empty
  picker, and a repeat pass showed the created
  playlist missing for the whole busy period before
  the added snackbar. The picker now also lists
  selected playlists the flow has not emitted yet, so
  the created playlist shows checked while the add
  runs, and stays listed with Add enabled for a retry
  if the add fails. Verified: compose.sh applies the
  series through this patch cleanly, and shared and
  webApp wasmJs compile on the build host. Desktop
  compile in the same run failed on the unresolved
  Listen Together proto import recorded under 0089.

- Number 0094 is a gap. That patch kept tile taps alive
  while home sections loaded; upstream absorbed both
  halves before bb608008 (the secondary-click detector
  became a modifier node whose callback updates in
  place, and home shelves are keyed by shelf identity in
  the lazy list), so the rebase dropped the patch and
  kept the number empty rather than renumbering 0095
  and later.


- `0095-Precache-the-bundle-and-Wasm-in-the-service-worker.patch`
  The worker precached only the shell, manifest, icons,
  and fonts; the bundle and Wasm were runtime-cached on
  first controlled load, but the worker registers after
  first boot, so a first visit populated no runtime
  entries, the bundle is no-store, and the Wasm HTTP
  entry is evictable. A repeat visit after HTTP
  eviction re-downloaded the whole bundle, and an update
  downloaded it in the foreground on the apply reload,
  because a waiting worker had fetched only the shell.
  Apply also purged every build cache from the page,
  deleting the waiting build's precache, and the update
  check flagged a reload stub after three seconds,
  before a bundle-sized install could finish. Deploy
  now stamps the bundle (build-versioned URL) and every
  Wasm module in dist, sqlite included, into a
  BUNDLE_URLS list the worker precaches at install into
  its per-build cache: HTTP-cache reuse when first boot
  already downloaded a module, otherwise a low-priority
  no-store fetch under the versioned query, content
  type validated so poisoned HTML never enters the
  precache. A failed download fails the install and
  drops the partial per-build cache, so the previous
  build keeps serving whole and a waiting worker means
  the next build is already downloaded. Apply no longer
  purges from the page when a worker waits, the heal
  fallback keeps the target build's caches and waits a
  minute for the precache, and the update check waits
  for install to finish or fail. Install also no longer
  skips waiting whenever a previous build's caches
  exist, which is every update: that auto-activated and
  reloaded mid-playback and made the prompt unreachable;
  the initial version check still force-activates a
  trapped stale shell before playback can start. Assembly refuses to
  ship without the placeholder or bundle, and the
  deploy gate asserts the exact precache list live and
  in dist. Verified by composing the series cleanly, a
  dry-run assembly stamping the list (and failing
  without the placeholder), a Node simulation of the
  worker, and headless Chromium against an assembled
  dist: v1 precache complete, offline repeat visit
  served from it, a v2 worker waiting with its precache
  already downloaded in the background, and apply
  purging only v1 and serving v2 offline.


- `0096-Handle-Media-Session-seekto-on-web.patch`
  A keyboard and accessibility parity audit against
  the original app: tab order on the live deployment
  runs navigation, top-bar actions, chips, banner,
  section headers, then tiles row by row, with the
  page scrolling to follow focus; focus is visible
  throughout, as an outline on chips and tiles and a
  state layer on navigation and top-bar controls; the
  semantics tree carries the shared labels and roles;
  and the original shortcut set -- Tab traversal,
  Enter and Space activation of the focused element,
  Menu and Shift+F10 context menus, Ctrl/Cmd+Z in the
  lyrics editor, Escape clearing lyrics selection,
  and F toggling fullscreen lyrics -- is present with
  no new shortcuts added, per the accessibility
  ruling. The one complete loss was media keys: the
  web Media Session registered play, pause, stop,
  next, previous, and seek backward and forward, and
  published position state, but no seekto handler, so
  scrubbing in the system media controls did nothing,
  where the Android media session accepts a seek
  within the current item. Seekto is now registered
  with the other handlers; its target rides with the
  action name and the poll loop applies the latest
  one through the player's seekTo, so a scrub stream
  coalesces to its final position. A missing or
  non-finite target is ignored, and a seek with no
  current song does not move the position state.
  Verified: compose.sh applies the series through
  this patch cleanly; shared and webApp wasmJs
  compile and the development distribution builds on
  the build host, desktop, desktop app, and proxy
  compile in the same tree once metroproto is
  initialized, and headless Chromium against that
  distribution records all eight handlers, writes and
  coalesces seekto targets, ignores a missing or NaN
  target, and consumes the action in the poll loop.
  An audible seek against the live proxy is
  unverified: the deep-link stream did not start in
  that run.

- `0097-Retry-busy-OPFS-writes-in-the-sqlite-worker.patch`
  Headless runs showed Room writer-acquisition
  timeouts every 30 s with home stuck on its skeleton.
  The sqlite worker loaded sqlite-wasm with a static
  import, so a failed module load -- a bad .mjs MIME
  type in the test harness, a poisoned cache entry in
  the field -- left no message handler at all: the
  first open hung forever, the single connection stayed
  checked out, and every writer queued behind it timed
  out in turn. The module now loads dynamically after
  the handler is installed, and a load failure answers
  each request with the error. Contention proper is
  cross-tab: transactions are already short (boot steps
  measure in milliseconds), but a write transaction in
  another tab holds the OPFS file lock, and the
  sqlite-wasm default busy_timeout of 10 s blocks the
  worker's serialized request queue for that long. Each
  connection now gets a 250 ms busy_timeout, and a busy
  open, prepare, or step retries from the tail of the
  queue with backoff for up to 15 s, so queued requests
  run while it waits; a step that already produced rows
  is never retried. Verified: compose.sh applies the
  series through this patch cleanly; desktop, desktop
  app, proxy, shared wasmJs, and webApp wasmJs compile
  and the development distribution builds on the build
  host; headless Chromium on a fresh profile publishes
  home with zero writer timeouts across boot, reload,
  and a second tab; a cross-tab probe holding a write
  transaction for 12 s sees the other tab's insert land
  after the commit; and a wrong .mjs MIME type now
  fails open immediately with no writer timeouts.

- `0098-Make-the-TV-form-factor-work-on-web.patch`
  The Appearance override could select the television
  layout on web, but MobileApp never provided
  LocalIsTv, so every shared TV branch stayed off: no
  focus highlight, no initial focus requests, and the
  search, queue, lyrics, and player TV key handlers
  inert. Arrow keys also had nowhere to go, because
  Android moves focus for D-pad keys itself and its
  host wires rail, content, and mini-player focus,
  while the web host did none of that and browser
  focus sat on the body at boot. MobileApp now
  provides LocalIsTv from the resolved form factor
  and, in TV mode, mirrors the Android host: selected
  rail item initial focus, TV highlight with explicit
  directional targets, content focus group exiting to
  the rail, detail-route initial focus, mini-player
  focus below the rail, and expanded-player
  play/pause focus. A root bubble-phase handler moves
  focus for arrows no item handler consumed. The web
  host focuses the Compose canvas in TV mode and
  refocuses it when focus leaves the app. Verified:
  compose.sh applies the series through this patch
  cleanly; shared and webApp wasmJs, shared desktop,
  desktop app, and proxy compile and the development
  distribution builds on the build host; headless
  Chromium with the TV override boots with Home
  focused, arrows move the rail, Enter opens Search,
  typing and down reach the suggestion, left returns
  to the rail, and Settings arrows move through its
  rows; the Desktop override is unchanged. A real TV
  browser and remote, and mini-player and
  expanded-player focus with a song playing, are
  unverified.

- `0099-Make-the-automotive-form-factor-work-on-web.patch`
  The automotive layout rendered on web (expanded
  rail, or a bottom bar on short, wide screens), but
  nothing navigated it: Android treats automotive as
  directional navigation like TV, without the TV
  branches, while the web host had no initial focus,
  no arrow-key focus movement, and browser focus on
  the body at boot. The floating navigation bar could
  also apply, and landscape lyrics expansion and
  overlay controls stayed on. MobileApp now derives
  usesDirectionalNavigation as the Android host does
  and applies the TV focus wiring through it, with
  bar geometry on short screens; LocalIsTv stays
  television-only. The web host focuses the Compose
  canvas for both directional form factors. Verified:
  compose.sh applies the series through this patch
  cleanly; shared and webApp wasmJs, shared desktop,
  desktop app, and proxy compile and the development
  distribution builds on the build host; headless
  Chromium with the automotive override moves
  expanded-rail focus and opens Search at 1280x800,
  moves along the bottom bar and enters the search
  field at 1280x400; the Desktop override is
  unchanged. A real car browser and controls, and
  mini-player and expanded-player focus with a song
  playing, are unverified.

- `0100-Stop-AI-label-checks-against-an-older-proxy-on-web.patch`
  Live verification after the bb608008 rebase found the
  deployed proxy predating the fetchAiLabel operation:
  it answers unsupported, and the caller retries a
  failed check every minute for every visible song, so
  one home load produced 27 identical 501 responses.
  One unsupported answer now disables the check for
  the session and returns null, the unknown the caller
  already handles. A proxy implementing the operation
  is unaffected; redeploying the proxy from the
  current series restores the labels. Verified:
  shared wasmJs compiles on the build host; the patch
  applies cleanly after 0099. The fixed client is not
  deployed yet.

- `0101-Size-web-artwork-to-its-layout-bucket.patch`
  The web image loader registered only the Ktor
  fetcher; Android, iOS, and desktop also register
  ArtworkSizingInterceptor, which rewrites a thumbnail
  URL to the size bucket matching the layout size that
  asked for it. Without it, home tiles and song rows
  downloaded and decoded the raw thumbnail URL at full
  size: the live harness logged proxied artwork of
  90-166 KB apiece, over 1 MB for the proxied subset
  of one home load, before the direct
  googleusercontent artwork it does not log. The web
  loader now registers the interceptor ahead of the
  fetcher, so a 48 dp song row fetches the 256 px
  bucket and a home card the 256 or 544 px bucket;
  the player still resolves the larger buckets.
  Verified: webApp wasmJs compiles on the build host;
  the patch applies cleanly after 0100. The fixed
  client is not deployed yet, so the home-load saving
  is unmeasured live.

- `0102-Record-playlist-origin-in-web-history-events.patch`
  Upstream parity check of the new library sort: albums
  and playlists sort by most recently played, reading
  the playlist id stored on each local history event.
  The other hosts record the queue's playlist there;
  the web controller inserted its events without it, so
  web plays never moved a playlist up that sort. Album
  sorting joins through the song's album and was
  unaffected. The event now records
  song.queuePlaylistId, and the persistent-queue
  checkpoint keeps it beside the queue, since the field
  is transient on SongItem. Verified: shared and webApp
  wasmJs, shared desktop, desktop app, and proxy
  compile on the build host; the series applies cleanly
  through 0104. The fixed client is not deployed yet.

- `0103-Refresh-the-AI-artist-blocklist-at-web-startup.patch`
  The AI filter has two halves: per-song labels, which
  patch 0100 covers against an older proxy, and the
  artist blocklist Android and iOS refresh at startup.
  The web host never refreshed it, so its cache stayed
  empty and the default-on filter matched nothing until
  the setting was toggled off and on. The web host now
  launches the same refresh beside its other startup
  wiring. The list is served with CORS headers, so the
  browser fetch needs no proxy; an over-quota cache
  write keeps the in-memory entries for the session and
  refetches next load. Verified: the compile gate above
  passes. The fixed client is not deployed yet.

- `0104-Show-playlist-search-no-results-once-paging-ends.patch`
  Playlist search itself works on web, verified live
  against an 86-song playlist: a matching query
  filtered to its song. A non-matching query left a
  blank list instead of the no-results text, which was
  gated on paginationContent being absent while the
  mobile playlist screen always passes that lambda.
  The gate is now hasMoreSongs, which the caller
  reports from the same page state: while pages remain
  the pagination row shows its spinner or retry, and
  once paging ends an empty search says so. The artist
  hero needed no patch: the header, banner, and
  controls are common code, the banner host serves
  CORS headers for the direct fetch, and the Apple
  Music logo and video stay behind settings the web
  host does not expose, as on iOS. Verified: the
  compile gate above passes. The fixed client is not
  deployed yet.

- `0105-Use-opfs-sahpool-for-the-web-database-on-WebKit.patch`
  Headless WebKit against the live build never
  published home: Room's concurrent connections stalled
  on the plain OPFS VFS until acquisition timed out,
  and the first service-worker claim reloaded the page
  mid-boot. The sqlite worker now picks its VFS per
  engine: Chromium keeps oo1.OpfsDb at the OPFS root,
  WebKit (every iOS browser shell) uses opfs-sahpool.
  A root database file on WebKit, pre-sahpool or a
  staged restore, imports into the pool on open.
  Backup export posts an export command to Room's
  worker, and first controller acquisition no longer
  reloads. Verified headless on the build host: WebKit
  legacy import, concurrent opens, export, restore
  re-import, and the built dist publishing home on
  both visits; Chromium unchanged and publishing. The
  fixed client is not deployed yet.

- `0106-Offer-PWA-install-in-the-web-app.patch`
  Installability audit: the manifest is rich-install
  ready (narrow and wide screenshots, Home/Search/
  Library shortcuts, maskable icon), the offline
  shell precaches bundle and Wasm, and the update
  flow waits, precaches, and applies without a
  foreground download. The gap was the install
  prompt itself: nothing captured
  beforeinstallprompt, so installing depended on
  browser chrome, which iOS Safari does not offer.
  The shell now captures the event before boot and
  the app offers Install beside the update prompt,
  never stacked with it; iOS Safari gets the
  Share-sheet route as text. Standalone, installed,
  and dismissed states suppress the offer for 30
  days. Verified: :webApp:compileKotlinWasmJs on
  the build host and a Node simulation of the
  install-state logic. Not deployed yet.

- `0107-Bound-proxy-request-bodies-and-identity-headers.patch`
  Security pass, proxy half: the rate limiter counts
  requests, not bytes, so unbounded typed JSON
  bodies, a trickled body holding its player
  concurrency slot, unbounded client-identity and
  cookie headers, one getSongsMetadata request
  fanning out into unbounded upstream lookups, and
  media tokens base64-decoded at any length all let
  one caller spend pod memory the buckets never
  charged for. Bodies now must be application/json,
  cap at 1 MiB declared and while streaming, and
  must arrive within 30 seconds (413 oversize,
  retryable 408 on a trickle); identity headers cap
  at 128 chars, the cookie header at 32 KiB,
  videoIds at 500 per request, and media tokens at
  512 chars before decoding. The edge-proxy and
  static-shell halves are plain commits in this
  repository, not patches. Verified on the build
  host: :proxy:compileKotlin and :proxy:test pass,
  including the new RequestBoundsTest; the patch
  applies cleanly after 0106. Not deployed yet.

- `0108-Do-not-block-web-downloads-on-the-persist-prompt.patch`
  Headless Firefox audit (Firefox 144, persistent
  profile, live build): boot publishes home, the
  OPFS database opens on the plain VFS and persists
  across reload and a second tab, service-worker
  download range serving answers 200/206/416 and
  seeks, Opus playback advances with Media Session
  state, the input[type=file] picker fallback
  returns the chosen file, fullscreen enters and
  exits, and WakeLock acquires and releases. The
  one stall: downloads awaited
  navigator.storage.persist() before writing, and
  Firefox answers persist() with a permission
  prompt whose promise stays pending until the
  user answers it (Chromium answers heuristically,
  no prompt), so an unnoticed prompt meant a
  download that never started and never errored.
  The request now starts at the same moment but
  the write proceeds in parallel, with a 250 ms
  grace wait before reporting the persisted flag;
  the grant is origin-wide whenever it lands.
  Verified headless in Firefox against the live
  origin (old shape pending past 4 s, new shape
  wrote and reported in about 1.2 s with the
  prompt unanswered) and :shared and :webApp
  compileKotlinWasmJs pass on the build host.
  Not deployed yet.

- `0109-Externalize-the-web-shell-scripts.patch`
  CSP tightening: the shell's five inline scripts
  forced `'unsafe-inline'` in `script-src`. The build
  hash, load totals, install-prompt capture, and
  update check move to `shell-head.js`, loaded
  synchronously from the head before the style sheet;
  the skeleton builder and load card move to
  `shell.js`, synchronous at the end of the body
  after their markup and before the bundle, preloaded
  from the head. Both load under build-versioned URLs
  deploy stamps, and the service worker precaches
  those exact URLs with the bundle and Wasm. Deploy
  stamps hash and totals into `shell-head.js` instead
  of injecting inline scripts, fails assembly if an
  inline script returns, drops `'unsafe-inline'`
  from `script-src`, and the deploy gate asserts the
  exact directive, no inline script or handler, and
  the versioned, stamped, precached shell scripts.
  `'unsafe-eval'` stays for the deployed development
  bundle, a webpack eval-devtool bundle that does not
  boot without it; the production bundle boots home
  and library with no eval allowance, so it can go
  when the production deploy path is proven.
  Verified on the build host: development and
  production distributions build, deploy assembly
  dry-runs stamp and precache both shell scripts,
  and headless Chromium boots the assembled
  development build under the tightened policy and
  the production build with `'unsafe-eval'` also
  removed, service worker activated with the shell
  scripts precached. Not deployed yet.

- `0110-Externalize-the-web-shell-style-sheet.patch`
  CSP tightening, style half: the shell's inline style
  sheet forced `'unsafe-inline'` in `style-src`. It
  moves to `shell.css`, linked from the head where the
  inline sheet sat, under a build-versioned URL deploy
  stamps, precached by the service worker with the
  shell scripts, bundle, and Wasm. Deploy fails
  assembly if inline style returns, drops
  `'unsafe-inline'` (and the unused
  `fonts.googleapis.com` source) from `style-src`, and
  the deploy gate asserts the exact directive, no
  inline style element or attribute, and the versioned,
  precached `shell.css`. Compose assessment: it
  injects one shadow-root style element (host
  user-select, canvas sizing, backing text field),
  fixed by the pinned Compose version and allowed by
  its sha256 hash in the policy; its style attributes
  and the shell scripts' element styles are CSSOM-set,
  which CSP does not govern, so no `style-src-attr`
  allowance is needed. Verified on the build host:
  development distribution builds with `shell.css`,
  deploy assembly dry-runs stamp and precache it, and
  headless Chromium boots the assembled build home,
  search (including a typed query), and library under
  the tightened policy with zero style violations, the
  shell styled from the external sheet before boot.
  Not deployed yet.

- `0111-Route-googleusercontent-artwork-via-the-proxy.patch`
  Fresh-boot home artwork on yt3.googleusercontent.com
  was blocked by a CORS preflight: Coil probes artwork
  with a `cache-control: only-if-cached` request (its
  network-cache-disabled read), googleusercontent and
  ggpht send `Access-Control-Allow-Origin` but no
  `Access-Control-Allow-Headers`, and `cache-control`
  is not an allowed request header there, so the probe
  failed while the plain fetch succeeded. The service
  worker now routes googleusercontent and ggpht
  subdomains through the same-origin `/artwork` proxy
  like the no-CORS hosts (0038, 0046); the proxy
  already allowlisted exactly those suffixes, and the
  artwork gains the bounded worker artwork cache. The
  deploy gate asserts the worker routing in dist and
  live `sw.js` and that the proxy serves a yt3
  thumbnail same-origin, on top of the fresh-profile
  boot console check that caught this. Verified on the
  build host: production distribution builds, deploy
  through `deploy.sh` under its lock shipped build
  `bdb1c5b814278f94`, the gate passed including the
  fresh-profile boot, and a repeat fresh-profile probe
  showed no CORS errors.

- `0112-Sync-shell-theme-and-retry-fullscreen-lyrics-plainly.patch`
  Owner device reports: fullscreen lyrics kept the
  iPad status bar, and theme-color and the skeleton
  stayed on the baseline palette. Nothing published
  the app palette to the shell, and Safari refused
  the fullscreen options form asynchronously with no
  plain retry. The app publishes its palette as a
  `metrolist-theme` event; the shell applies it to
  the skeleton tokens, theme-color metas, and root
  color-scheme, and persists it for the next cold
  start. Manifest theme/background stay fixed: the
  platform reads them before page script. Fullscreen
  lyrics asks plainly through the webkit-prefixed API
  and retries plainly on refusal, keeping the refusal
  reason for diagnosis; a standalone home-screen app
  may still refuse, which no page code can override.
  This patch originally also padded #root by the
  safe-area insets and sized it from visualViewport
  to fix standalone-launch clipping and short-canvas
  reports. That sizing regressed iPad Mini 6 touch
  alignment (side strips, every touch off-position):
  Compose sizes the scene and canvas backing store
  from #root.clientWidth, padding included, while CSS
  displays the canvas at the content-box size, and a
  stale visualViewport leaves the root at the wrong
  orientation size. Measured in Chromium at 1133x744:
  canvas rect 47,24,1039x700 against a 2266x1488
  backing store with insets overridden, and
  #root.clientWidth 744x1133 with a stale portrait
  visualViewport. The sizing is folded out of this
  patch in place (per the AGENTS.md folding gate);
  safe-area padding stays on the loading shell until
  insets can be consumed inside the canvas. Verified:
  the series composes clean, the production
  distribution builds, and the behavior gate's iPad
  landscape check fails on the old sizing and passes
  on a locally assembled dist.

- `0113-Read-the-web-playback-position-from-the-audio-clock.patch`
  Word-by-word lyrics lagged during a song but were
  smooth in the settings preview. The web controller
  never overrode `currentPositionMs`, so the lyrics
  clock's live reader returned the polled UI state,
  which only moves in the 500 ms poll loop; the smooth
  clock trusts a reader over its own interpolation, so
  words stepped twice a second. The preview has no
  reader and interpolates, hence the contrast. The
  reader now reads the audio element's clock directly,
  as the other platforms read their live player
  position; while a song loads the element still holds
  the previous one, so the reset state position stands
  until it plays.
- `0114-Run-the-lyrics-progressive-blur-on-web.patch`
  Progressive lyrics blur did nothing on web: the
  actual was identity and the lyrics view gated the
  effect on native blur support, which web reports as
  false. The vertical progressive blur now runs the
  same two-pass SkSL as desktop through Skiko's
  runtime shader on the wasm canvas, rebuilding the
  effect only when its uniforms change. The lyrics
  effect gets its own support gate so artwork blurs
  stay identity on web and the scrim and
  prepared-artwork fallbacks keyed on native blur keep
  their behaviour. Verified headless on the build
  host: the lyrics settings preview with the setting
  seeded on shows neighbouring lines blurred; frame
  cost in software rendering is not representative of
  a device GPU and needs owner retest.
- `0115-Keep-regular-lyrics-spacing-in-tall-landscape-window.patch`
  Landscape lyrics on a tablet read as compressed
  against a phone: compact lyrics applied to every
  two-pane window, with 2 dp line padding and item gap
  instead of 12 and 16, text at 0.9 scale, and 48 dp
  controls. Compact packing is for short windows where
  vertical space is scarce, so it is now also gated on
  the landscape layout's compact-height bound. Phone
  landscape keeps the packed lines; a tall landscape
  window keeps regular spacing, text size, and
  controls. Upstream nightly had no fix to cherry-pick:
  one commit past the pin, unrelated; the phone
  difference is the Android host's live position
  reader, native blur, and non-compact layout.

- `0116-Add-quick-font-downloads-to-the-web-Fonts-page.patch`
  The web Fonts page was a stub next to the Android host:
  only the bundled Google Sans Flex and the system family,
  no Google Sans or other quick fonts, a reset action
  disabled unless a custom font was imported, and a
  bundled load that latched its first failure, so one
  failed fetch left the session in the system family while
  the page claimed Google Sans Flex was active. The page
  now offers the Android quick fonts (Google Sans, Lato,
  Roboto, Comic Neue, Atkinson Hyperlegible Next): the
  same regular and bold TTFs from fonts.gstatic.com,
  fetched only on explicit tap, validated with Skia
  before caching in OPFS, and loaded from there on later
  visits; only a family that actually loaded becomes the
  persisted choice. Google Sans Flex stays the default,
  reset returns to it, and the bundled load retries after
  a failure and rejects non-font bytes. The deploy gate
  asserts all four bundled weights serve live as TTFs.
  Verified on the build host: the development
  distribution builds, and headless Chromium against it
  shows Google Sans Flex active by default, Google Sans
  downloading and activating, persisting across reload
  from the OPFS cache with no second download, and reset
  restoring Google Sans Flex active.

- `0117-Show-web-download-status-in-the-top-app-bar.patch`
  Web downloads were queue-and-pray: the OPFS range loop
  reported nothing, failures only reached the console,
  and a database record failure still counted as
  downloaded. Upstream shows this state on both other
  hosts -- Android adds a downloads button to the
  Library top app bar while a download is runnable,
  opening its downloads list, and desktop shows a
  progress pill in the top bar opening a per-download
  list with retry and dismiss -- but neither lives in
  shared code, so the web host never got it. Every web
  download is now tracked from queueing through byte
  progress to completion or failure, with the Android
  failure codes, and the desktop-style pill sits in the
  shared top app bar through a host-supplied actions
  slot other hosts leave empty. The pill opens the
  per-download list: queued, percentage and progress
  bar, completed, and failed with its error, detail,
  retry, and dismiss. A record failure now fails the
  download and drops the index so retry really retries.
  Verified on the build host: shared desktop and
  wasmJs and webApp wasmJs compile, the development
  distribution builds, the series composes cleanly
  through 0117, and headless Chromium against the live
  API with a mocked player/media range endpoint shows
  the pill at 0/1 while downloading, the menu at 66%
  with its progress bar, completion indexed in OPFS, a
  forced media 500 as a failed entry with error,
  detail, retry, and dismiss, and retry completing
  the download. A real resolve failure (proxy 502)
  also surfaced as a failed entry instead of silence.
  Not deployed yet.

- `0118-Surface-proxy-network-failures-as-exceptions-on-web.patch`
  A rejected fetch surfaced from the Ktor Js engine as
  a JsException, a Throwable but not an Exception, so
  every caller's catch (Exception) missed it. Offline,
  the sessionHello negative cache never recorded the
  failure and each caller retried the hello at once,
  and the uncaught failure cancelled the shared
  view-model scope: a cold offline #library sat on its
  spinner forever and the restored queue sat paused,
  even though the download, its record, and its OPFS
  file were all correct. Transport failures in the
  proxy client's post funnel now convert to a retryable
  ProxyException, a gateway 502 answering HTML keeps
  its retryable shape, the web transport check
  recognises proxy network failures, the player's
  best-effort album enrichment fails quietly, and a
  retryable playback resolve retries once after a beat
  instead of parking on unavailable. The retry is the
  same attested SABR resolve; there is no progressive
  fallback. Verified on the build host: the production
  distribution builds and deploys through the locked
  deploy script with its gate passing, a cold offline
  #library renders local content with one sessionHello
  attempt and no page error, and the full behavior
  tier passes 18/0/0 against the live site, including
  the OPFS download playing offline from /downloads/.

- `0085-Precache-every-asset-in-the-service-worker.patch`
  (numbered in the renumbered series; catalogue entries
  above keep their pre-fold numbers.) Install precaches
  every deployed asset atomically, composeResources and
  the sqlite worker included, so one online visit boots
  offline and an update downloads whole in the
  background. Deploy stamps the exact asset list and
  the gates assert it.

- `0086-Show-the-load-card-only-on-cold-start-and-update.patch`
  The initial-load card paints only on the first cold
  start and on an update reload; a repeat load from the
  precache shows the skeleton only. The decision is
  made in shell-head.js before first paint.

- `0087-Badge-pending-updates-and-add-the-Updates-page.patch`
  A still-running previous build could fetch lazy
  string, font, and worker resources from the next
  build and garble text before any update prompt. On
  top of the atomic precache, the service worker
  refuses next-build bytes to a superseded build, the
  shell
  flags a pending update as soon as the deployed
  version disagrees, and the pending update badges the
  profile picture with the Android exclamation and
  opens a dedicated Updates page ported from Android,
  nightly target included, replacing the filled corner
  button.

- `0088-Add-the-Downloads-page-and-queue-controls-on-web.patch`
  The download status popup is replaced by the Android
  Downloads page: empty state, queue rows, and the
  downloaded-collection queue panel with See all. The
  indicator pill, the panel, and a #downloads deep link
  open it. Downloads gain pause, resume, cancel, retry,
  and pause-all, resume-all, and cancel-all; a paused
  download holds its OPFS writable and resumes by range
  from the written offset.

- `0089-Keep-a-download-that-errors-in-playback.patch`
  Playing a downloaded song that errored in the audio
  element deleted its index and record, so it vanished
  from the Downloaded folder. Playback now falls back
  to the stream for that play only and keeps the
  download; startup reconciliation stays the authority
  that drops missing or wrong-size files. Downloaded
  copies also play from an OPFS object URL instead of
  depending on service-worker media interception. Not
  folded into the earlier download patch: replaying the
  overlapping playback patches to fold a small fix
  would churn the series for no behavioural gain.

- `0090-Mint-PO-tokens-on-the-client-device-for-web-playback.patch`
  PO tokens mint on the client device in a sandboxed
  iframe on the neonpolis-po origin (deploy/mint) and
  are supplied to the proxy ahead of the server-minted
  identity race, which stays as fallback until a
  real-device iframe mint is confirmed. Server Chrome
  minting is not deleted yet.

- `0091-Rebrand-the-web-client-to-neonpolis.patch`
  The downstream client cannot carry the Metrolist name
  in its branding or URLs. The app name, every locale
  string that names the app, the shell title and loading
  text, the PWA manifest, and the bundle file name
  (now neonpolis.js) say neonpolis; the logos are
  unchanged. Package names, storage keys, and other
  internal identifiers keep their names so existing
  installs keep their data, and upstream attribution
  links stay. Deploy-side, the canonical domain,
  Pages project, and API hostname move to neonpolis
  names, with the old hostnames redirecting.

- `0092-Carry-podcasts-over-the-proxy.patch`
  The whole podcast surface runs over the proxy,
  mirroring the direct implementation: the complete
  podcast page, the paging flow one page per request,
  the latest episode, library podcasts, saved and new
  episodes, and the save and mark-played writes.
  Library sync reads and writes require sign-in on the
  proxy, matching the direct implementation. Needs a
  proxy image rollout before podcast pages load live.

- `0093-Offer-the-source-code-by-email-on-the-web-About-page.patch`
  The web About page ends with a verbatim source-code
  offer as a mailto link, below every existing section.
  Native builds keep the upstream About page; only the
  web source set sets the offer flag.

- `0094-Consume-browser-safe-area-insets-inside-the-canvas.patch`
  The web host enables Compose's browser window insets,
  so the CSS safe-area insets reach the standard
  WindowInsets APIs shared code already consumes. Top
  bars clear the status bar and player and mini-player
  controls clear the home indicator and side corners,
  as on Android. The mini-player slot and the About
  column gain the inset padding they had no consumer
  for, and in fullscreen lyrics the fullscreen box
  alone sizes the canvas, so a rotation cannot leave
  the scene at the old orientation's height. Not folded
  into the earlier shell, bottom-navigation, or
  keyboard inset patches: later patches overlap the
  same host, scaffold, and shell hunks throughout the
  series, so it folds at the next rebase instead.

- `0095-Restore-backup-import-actions-on-web.patch`
  The web backup page mirrors Android's groups again:
  share backup through the Web Share sheet, foreign
  backup merge (archive, raw database, or BitChord JSON,
  staged in OPFS and read by the shared foreign reader,
  now common and suspend), and playlist imports for
  Spotify, Apple Music, YouTube Music, Deezer, Tidal,
  Amazon Music, and files, in Android's order. Provider
  rows take a pasted public link instead of account
  connection, and provider links parse on the proxy
  because provider sites send no CORS headers; file,
  pasted-text, and YouTube imports stay on the client.
  Automatic backup stays hidden and legacy recovery
  export stays Android only.

- `0096-Use-the-Material-Web-soft-ripple-and-focus-ring.patch`
  Plain clickables, selectables, and toggleables get the
  Material Web soft ripple in each component's content
  colour, installed from the theme roots and nested
  MaterialTheme subtrees, with every explicit ripple()
  call site swapped to it. Keyboard focus draws the
  Material Web focus ring 2dp outward, 3dp secondary at
  rest growing to 8dp then settling over long4; the
  focusOutline modifier is the inward variant in place,
  inside strokes with its contrast logic, keyboard only.
  TV focus keeps its scale, bring-into-view, and inward
  ring. Material3 components keep their internal
  indication.

## Numbering

Numbers 0031, 0038, and 0045 each name two patches, a
legacy collision from parallel work landing without a
shared counter. Renumbering would rewrite every later
patch file for no behavioural gain, so the collisions
stay. Apply order is deterministic regardless:
compose.sh sorts patch filenames bytewise under
LC_ALL=C and applies in that order, so within a
duplicated number the alphabetically first filename
applies first:

- 0031: Canonicalize, then Place.
- 0038: Guard, then Resolve.
- 0045: Add, then Observe.

compose.sh rejects any other duplicated number, a third
patch at a legacy number, and a patch file with no
numeric prefix, before touching the target tree. The
next patch takes the next free number: 0097. After it
lands, the next free number is 0098, and so on; the
compose.sh error message always names the current one.

Known post-MVP gaps are tracked in
`docs/tracked-issues.md`: Listen Together over
WebSocket, the file-picker surfaces, and Discord
presence sign-in on web.


## Compose

From the repository root:

```bash
./compose.sh ../metrolist-composed
```

This clones the pinned upstream commit into the target
directory (or fetches into an existing clean checkout),
checks the pin out, initializes the `metroproto` submodule
at the commit the pin records, and applies `patches/*.patch`
in order with `git am`. The submodule step is load-bearing:
the desktop and proxy compiles generate the Listen Together
protobuf classes from `metroproto/*.proto`, and a fresh
checkout without it fails on unresolved proto imports (the
failure recorded under 0089, 0093, and 0094). The `libopus`
submodule stays uninitialized; only the Android JNI build
needs it. The target is a scratch tree: composing an
existing checkout resets it to the pin first, so never keep
work only in the target. Set `METROLIST_REMOTE` and
`METROPROTO_REMOTE` to local clones or mirrors to compose
offline; the metroproto commit checked out is always the
one the pinned tree records. `./compose.sh --help` shows
the full usage.

## Verify

```bash
./compose.sh --verify ../metrolist-composed
```

`--verify` additionally runs the desktop gate in the
composed tree:

```bash
./gradlew :shared:compileKotlinDesktop \
    :desktopApp:compileKotlinJvm \
    :shared:compileKotlinWasmJs \
    :webApp:compileKotlinWasmJs :proxy:compileKotlin \
    :shared:desktopTest
```

Gate evidence recorded when patches 1-9 landed:

- Desktop compilation passed after patches 1-4 and after
  the playback-clone and transport-removal patches.
- The full compile gate passed on the whole series:
  desktop, desktop app, wasmJs, and proxy compile in one
  run. Common code compiles for wasmJs with no transport
  library on its classpath.
- `:shared:desktopTest` ran 647 tests with 4 failures and
  3 skipped, all environmental native-library loading
  failures, no regressions against the earlier baseline.
- Android and iOS are unverified: the gate environment had
  no Android SDK, and iOS targets do not build on Linux.
  The source-set moves are structured so all three existing
  platforms include `nonWebMain`, but that is reasoning, not
  a build result.

Gate evidence recorded when patches 10-16 landed, on the
build host in a capped rootless Podman JDK container:

- Desktop, desktop app, shared wasmJs, webApp wasmJs, and
  proxy compile in one run. The development browser
  distribution builds and bundles: app Wasm about 64 MiB,
  Skiko Wasm about 7 MiB, JS about 4 MiB, before
  production optimization. Locale subsetting is still
  open work; the bundle is not yet small.
- The production distribution did not finish: the
  Binaryen optimization pass over the unoptimized app
  Wasm ran past twenty minutes under the container caps
  and was stopped. Production bundle size is unmeasured.
- `:shared:desktopTest` ran 647 tests with 6 failures and
  3 skipped, all environmental: Skiko and video native
  library loading, and settings-corruption tests that
  assume a non-root user. No regressions against the
  seam baseline. The reflection-free server suite has
  the same Skiko load failure.
- Live proxy verification against the development
  distribution, logged out: shell, service worker,
  manifest, icons, and sqlite Wasm serve with COOP/COEP
  and correct content types; session hello, home, and
  search return live data; player resolution returns an
  AAC signed media URL and a range request answers 206
  with Content-Range; lyrics return timed lyrics through
  the proxy. One track and locale; age, region, and
  long-run behaviour untested.
- `compose.sh` applies all sixteen patches to the pin
  with clean `git am`.

Gate evidence for the rebase onto bb608008 (616 upstream
commits, database version 70 to 72), on the build host in
a rootless Podman JDK 25 container:

- `compose.sh` applies all 99 patches to the pin with
  clean `git am`; the composed tree matches the rebased
  series tree.
- Desktop, desktop app, shared wasmJs, webApp wasmJs,
  and proxy compile in one run. The seam grew with
  upstream: visitor-data continuation parameters,
  playlist membership and locked-add operations, search
  history progress, and the AI-label fetch are
  `MusicService` operations, with proxy endpoints where
  the web client needs them; playlist management stays
  unsupported on web.
- `:shared:desktopTest` ran 662 tests with 5 failures
  and 3 skipped, all environmental: Skiko and video
  native library loading, and settings-corruption tests
  that assume a non-root user. The reflection-free
  server suite has the same Skiko load failure, so it
  was excluded for that run. Database migration tests
  cover the 70 to 71 to 72 path and pass.
- Android and iOS remain unverified, as above. No live
  browser or deploy verification ran for this rebase.

Re-run the gate after any patch change and update this
section with what actually ran.

## Rebase onto a new pin

Before any large restructuring of the series, read
docs/patch-series-rereview.md: it inventories the
series, names the fold and split candidates, and stages
folding, renumbering, and rebasing as separate steps
with their own gates.

1. Compose the current series, then rebase the composed
   tree onto the new upstream commit:

   ```bash
   ./compose.sh ../metrolist-composed
   cd ../metrolist-composed
   git fetch origin
   git rebase <new-pin>
   ```

   Resolve conflicts patch by patch. Keep each patch one
   logical change; do not fold fixes into the wrong patch.

2. Run the gate (above) on the rebased tree. Compile after
   each patch if the rebase was non-trivial, for example
   with `git rebase --exec`.

3. Export the series back over this directory:

   ```bash
   git format-patch <new-pin>..HEAD \
       -o /path/to/this/repository/patches
   ```

   Delete patch files the export no longer produces, and
   check the numbering: contiguous from `0001` apart from
   no gaps, with the legacy duplicated
   numbers (0031, 0038, 0045) kept in bytewise filename
   order. A format-patch export
   renumbers sequentially, so restore the legacy numbers
   by hand or accept the renumbering as its own reviewed
   change; do not let it slip in unnoticed.

4. Update the pin in the top-level README.md and in
   `compose.sh` in its own commit, saying why the pin moved.
   Land each changed patch file as its own commit, then
   documentation. Every commit follows AGENTS.md:
   Gerrit-style, lines at or under 72 characters, generated
   Change-Id, Assisted-By trailer.

To add a new patch, commit it on top of the composed series,
run the gate, export with `format-patch` as above, rename
the export to the next free number (0097 at the time of
writing; compose.sh names it on a numbering error), and
land the new file as its own commit. Document it in the
catalogue above in the same change or the next one.

## Known limits

- The decorator split in patch 3 is partial. Filtering and
  fallback intertwined with remote parsing remain in the
  direct implementation: playlist and album page section
  filtering, like-state vote checks during browse parsing,
  album cache emission, song metadata offline supplement,
  and session-keyed remote caches. They move only when the
  parsing boundary moves.
- The PWA runs in real browsers against the deployed
  build, and patches 24-52 are the fixes that came out
  of that. Still unverified end to end: Safari and an
  installed iOS PWA, download range playback from OPFS,
  and long-run service-worker update behaviour across
  many builds.
- The production distribution builds since patch
  0057 replaced the Kotlin plugin's default Binaryen
  whole-program passes, which ran past twenty minutes
  in a capped container and were killed in another
  attempt, with the deploy.sh-proven `-Os` set: 7m 50s
  on the build host, app Wasm 21,842,409 bytes,
  metrolist.js 948,643 bytes minified. What has
  deployed so far is the development distribution
  plus deploy.sh wasm-opt `-Os`. The Spindle workflow
  builds the production distribution on push to main,
  but no successful run is recorded; its Alpine
  toolchain step was verified in a container only,
  and the measured build alone exceeds the default
  5-minute workflow timeout. Bundle audit and timeout
  evidence are in deploy/cloudflare-pages/README.md.
  Locale loading
  is already active-locale-only at runtime; the other
  locales stay in dist for the language picker.
  Paste-cookies login is later work; backup
  export/import through file APIs landed in patch
  0059. Unsupported
  entry points are gated with notices since patch
  0058, and unsupported calls throw notice text.
- Attested SABR mint acceptance is a per-visitor
  lottery (patches 52 and 55): an accepted identity is
  reused across tracks, otherwise fresh identities race
  in parallel waves, bounded at sixteen attempts, and
  resolution can still fail with a typed attestation
  error. There is no progressive fallback by design.
  Patch 0090 tries device-minted tokens first (sandboxed
  mint iframe on its own origin, deploy/mint in this
  repository; the app CSP gains only a frame-src for
  that origin) and falls back to the server race on
  rejection. The spike proved device-egress tokens
  attest server SABR, but minting inside a real browser
  iframe on hardware is unconfirmed, so server Chrome
  minting is not deleted yet.
- Existing platforms keep the direct implementation;
  the proxy and web client are additive.
