# Patches

The downstream patchset, as numbered `git format-patch` files.
Upstream Metrolist is pinned, not vendored: the patches apply
on top of the pinned commit recorded in the top-level
README.md, currently:

- Metrolist: 1206383aabd3aa85821f129055bd53357512efb3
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

## The MVP fix patches (17-22)

Patches 17-22 come from the first real-browser pass over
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

Known post-MVP gaps are tracked in
`docs/tracked-issues.md`: Listen Together over
WebSocket and the file-picker surfaces.


## Compose

From the repository root:

```bash
./compose.sh ../metrolist-composed
```

This clones the pinned upstream commit into the target
directory (or fetches into an existing clean checkout),
checks the pin out, and applies `patches/*.patch` in order
with `git am`. The target is a scratch tree: composing an
existing checkout resets it to the pin first, so never keep
work only in the target. Set `METROLIST_REMOTE` to a local
clone or mirror to compose offline. `./compose.sh --help`
shows the full usage.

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

Re-run the gate after any patch change and update this
section with what actually ran.

## Rebase onto a new pin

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
   check the numbering is contiguous from `0001`.

4. Update the pin in the top-level README.md and in
   `compose.sh` in its own commit, saying why the pin moved.
   Land each changed patch file as its own commit, then
   documentation. Every commit follows AGENTS.md:
   Gerrit-style, lines at or under 72 characters, generated
   Change-Id, Assisted-By trailer.

To add a new patch, commit it on top of the composed series,
run the gate, export with `format-patch` as above, and land
the new file as its own commit.

## Known limits

- The decorator split in patch 3 is partial. Filtering and
  fallback intertwined with remote parsing remain in the
  direct implementation: playlist and album page section
  filtering, like-state vote checks during browse parsing,
  album cache emission, song metadata offline supplement,
  and session-keyed remote caches. They move only when the
  parsing boundary moves.
- The web host is compile-verified and the proxy is
  live-verified, but the PWA itself has not been run in
  a browser end to end: first frame, database open in
  OPFS, service worker control, download range playback,
  and hierarchical Back are wired per spikes 03-05 and
  still need a real browser pass, including Safari and
  an installed iOS PWA.
- The bundle is large and production optimization is
  unverified (above). Locale subsetting, artwork
  proxying same-origin, systematic capability gating in
  the UI, paste-cookies login, and backup export/import
  through file APIs are later work. Unsupported calls
  already throw notice text.
- Nothing is deployed. Existing platforms keep the direct
  implementation; the proxy and web client are additive.
