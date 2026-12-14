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

## The seam patches (1-4)

These four carve the seam a web target needs: shared code
talks to a service interface, and the direct transport
implementation sits behind it in a source set the web target
will not include. They are behaviour-preserving; no web
target exists yet.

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
    :desktopApp:compileKotlinJvm :shared:desktopTest
```

Gate evidence recorded when patches 1-4 landed:

- Desktop compilation passed after each patch, so every
  patch in the series builds on its own.
- The desktop app compile (`:desktopApp:compileKotlinJvm`)
  passed on the full series.
- `:shared:desktopTest` ran 647 tests with 6 failures,
  recorded as environmental (Skiko/native loading and
  running as root), not patch regressions.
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
- `commonMain` is not yet web-clean: 35 files there still
  import the transport library (InnerTubeX) directly. Files
  common UI, state, or playback code still references stay
  in `commonMain` for now, including auth, session and like
  state, global wiring, the stream resolver contract, SABR
  fetch and renewal, lyrics providers, and error and
  diagnostic helpers. They move behind stubs or the service
  surface in later patches.
- No web target, proxy, or deployment exists yet. These
  patches only make the seam; they change no user-visible
  behaviour on existing platforms.
