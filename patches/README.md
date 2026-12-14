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
    :shared:compileKotlinWasmJs :proxy:compileKotlin \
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
- The web database builder is a stub: no sqlite-web
  driver yet, so opening the database on web fails until
  the OPFS driver lands. Downloads, the web host app,
  and systematic capability gating in the UI are later
  work; unsupported calls already throw notice text.
- Proxy endpoints are compile-verified and smoke-tested
  for health, hello, unsupported, and bad-token paths.
  Live upstream search, playback, and lyrics through the
  proxy are not yet verified end to end.
- Nothing is deployed. Existing platforms keep the direct
  implementation; the proxy and web client are additive.
