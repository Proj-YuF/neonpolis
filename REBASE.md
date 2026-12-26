# Rebasing the patch series onto a new upstream commit

This is the fixed procedure for moving the patch series from
one pinned upstream commit to a newer one. Follow it in
order, whether the work is done by hand or by an agent. The
point is that every rebase runs the same steps, the same
checks, and the same feedback loop, so results do not depend
on who or what ran it.

Nothing in this procedure pushes or deploys. Push and deploy
are separate decisions with their own approval.

## Terms

- Pin: the upstream commit the series currently sits on. It
  is recorded in compose.sh, README.md, and
  patches/README.md.
- Tip: the newer upstream commit being rebased onto.
- Composed tree: a scratch checkout of upstream with every
  patch applied in order, one commit per patch. All rebase
  work happens there, never in this repository.
- Introducing patch: the earliest patch that introduced the
  code a fix touches. Fixes fold there, per AGENTS.md.
- Gate: the compile and test tasks in compose.sh --verify.

## 0. Record the starting state

Write down, before touching anything:

- This repository's HEAD, branch, and working tree status.
  Untracked files that predate the rebase stay untouched.
- The patch count: the number of files in patches/.
- The pin and the tip, as full hashes. Short hashes do not
  fetch reliably on every machine.
- The upstream range size: the commit count in pin..tip.

Check the range size.

```sh
git rev-list --count <pin>..<tip>
```

Read the upstream commits in the range. Note the ones that
touch seams this series owns: interfaces the series extracts,
expect declarations, settings, backup, playback, and any
dead-code removal. Dead-code removal is the usual source of
breakage, because code that is dead upstream can be live
here through the proxy or a shim.

## 1. Compose the current series

Compose the series at the current pin into a scratch tree.

```sh
./compose.sh <scratch-dir>
```

Confirm the composed tree has one commit per patch and a
clean working tree. Record the composed tip hash. This tree
is the rebase input; the patch files are not edited by hand.

## 2. Rebase onto the tip

Fetch the tip into the composed tree, branch, and rebase
the whole series onto it.

```sh
git fetch <upstream-remote> <tip>
```

```sh
git checkout -b rebase-<short-tip>
```

```sh
git rebase --onto <tip> <pin>
```

Resolve each conflict in the patch where it stops. Rules
for resolution, in order:

1. Upstream behaviour wins for upstream features. Take the
   upstream side, then re-apply the seam this series needs:
   interface types instead of concrete types, the platform
   dispatcher instead of a JVM dispatcher in common code,
   capability gates instead of direct calls.
2. Series behaviour wins where upstream deleted something
   the series still uses. Keep the code, and record why in
   the conflict log (step 3).
3. New upstream interface methods get implementations in
   every series implementation of that interface, in the
   patch that introduced that implementation. Unsupported
   on a platform means the existing unsupported stub shape,
   not new feature code.
4. New upstream expect declarations get actuals in the
   patch that introduced that platform's actuals. A
   capability-gated feature gets an unsupported actual.
5. Import conflicts resolve as the union, deduplicated,
   in the file's existing import order. Kotlin imports sort
   with kotlin.* last.
6. Never leave conflict markers in a commit, including
   markers a patch already carried before the rebase. A
   marker found in patch N is fixed in patch N, even if a
   later patch used to clean it up.

Do not add a catch-all fix patch on top. Do not fix
upstream warnings. There is no warnings patch.

## 3. Keep a conflict log

Keep one plain-text log outside the composed tree for the
whole rebase. One line per conflict or fix:

```text
<patch number> <file or area>: <what conflicted, what won, why>
FIX <patch number> <file>: <what the gate found, what changed>
```

The log is the source for the final report and for deciding
where each gate fix folds. If it is not in the log, it did
not happen.

## 4. Fast checks before building

Run these after the rebase completes and after every fix
batch. They are seconds, not minutes, and they catch the
classes of error a full build reports one at a time.

Check for conflict markers in the tip tree.

```sh
git grep -n '^<<<<<<< \|^>>>>>>> ' -- .
```

Sweep common code for JVM-only dispatchers. Common code
uses the platform dispatcher seam, never Dispatchers.IO.

```sh
grep -rn 'Dispatchers\.IO\|kotlinx\.coroutines\.IO' \
  shared/src/commonMain --include='*.kt'
```

Sweep cross-linked desktop UI and state for the same. Those
files compile for web, where Dispatchers.IO does not exist.

```sh
grep -rn 'Dispatchers\.IO' desktopApp/src/jvmMain/kotlin/\
com/metrolist/desktop/ui \
  desktopApp/src/jvmMain/kotlin/com/metrolist/desktop/state \
  --include='*.kt'
```

Check that names upstream removed are really gone, and that
names the series needs still exist. One grep per name from
the step 0 reading list.

```sh
grep -rn '<removed-name>' shared/src desktopApp/src \
  webApp/src --include='*.kt'
```

### Language server pre-check

Where a Kotlin language server is available, run it over
the composed tree before the first build and after each
fix batch, and treat its diagnostics as the fast check for
unresolved references, missing actuals, signature changes,
and unused imports. It reports many errors at once, where
the compiler stops at the first failing task.

The language server is a pre-check, not a gate. It does not
replace any build below, and a clean language server result
never skips a gate. Where no language server is available,
the grep sweeps above plus the incremental build loop in
step 5 are the substitute, in that order.

## 5. Tip gate feedback loop

Builds run on a machine with enough memory for the Gradle
and Kotlin daemons. Bound the build so it cannot OOM the
machine: one worker, Gradle heap 8 GB, Kotlin daemon heap
6 GB.

Run the full gate at the composed tip.

```sh
./gradlew --max-workers=1 \
  -Dorg.gradle.jvmargs=-Xmx8g \
  -Dkotlin.daemon.jvmargs=-Xmx6g \
  :shared:compileKotlinDesktop \
  :desktopApp:compileKotlinJvm \
  :shared:compileKotlinWasmJs \
  :webApp:compileKotlinWasmJs \
  :proxy:compileKotlin :proxy:test \
  :shared:desktopTest
```

The loop, repeated until the gate is green:

1. Read the first failing task and its first error only.
   Later errors in the same log are usually fallout.
2. Find the root cause in the composed tree. Compare
   against the upstream tip version of the file and
   against the old composed tip, in that order. Most
   failures are one of: a removed upstream declaration the
   series used, a changed upstream signature, a new expect
   with no actual, a JVM-only type in cross-linked code, or
   a missing import after a conflict resolution.
3. Fix at the tip first, as an uncommitted working-tree
   change. Do not amend patches during the loop; folding is
   step 6, done once, with the full fix list known.
4. Log the fix with its fold target: the introducing patch
   number, decided now while the cause is fresh.
5. Re-run the gate. Incremental compiles make later rounds
   fast; a fix in common or web code recompiles the shared
   module and is the slow case.
6. Batch only fixes that are already understood. One
   unknown at a time; a batch of guesses hides which fix
   worked.

Syncing the composed tree to the build machine: prefer a
git bundle of pin..HEAD over a tarball. It is small, it
carries exact commits, and it verifies itself. Small fix
patches sync as a single diff file applied on top of a
clean checkout. Verify a checksum after any chunked
transfer, and delete the old build log before each run so
a watcher never reads a stale result.

Record warnings from the green run. Warnings that exist
upstream or predate the rebase stay. A warning introduced
by a series patch is a gate failure; its fix folds into
that patch in step 6.

## 6. Fold tip fixes into introducing patches

With the tip green, fold every uncommitted fix into its
introducing patch in one interactive rebase pass over
tip..HEAD, with an edit stop at each patch named in the
conflict log.

At each stop, apply only the fixes logged for that patch,
amend, and continue. A fix that does not apply cleanly at
its stop because a later patch overlaps the same hunks is
the one documented exemption in AGENTS.md: say so, and
fold at the next rebase.

After folding, the working tree is clean, the patch count
is unchanged unless a patch legitimately emptied, and the
tip tree is byte-identical to the green tip from step 5.
Verify that identity before continuing.

```sh
git diff <green-tip> HEAD --stat
```

An empty diff is required. Anything else means a fix was
lost or duplicated in folding.

## 7. Marker scan over every patch

Scan every commit in the series, not only the tip. Every
patch tree must be marker-free, because every patch must
build at its own point in the series.

```sh
for c in $(git rev-list --reverse <tip>..HEAD); do
  git grep -l '^<<<<<<< ' "$c" -- . && echo "markers in $c"
done
```

## 8. Per-patch build gate

Check out each commit in order on the build machine and
build what exists at that point:

- Always: :shared:compileKotlinDesktop.
- When webApp/ exists: :shared:compileKotlinWasmJs and
  :webApp:compileKotlinWasmJs.
- When proxy/ exists: :proxy:compileKotlin.
- When desktopApp/ exists: :desktopApp:compileKotlinJvm.

Initialize the metroproto submodule at the commit each
checkout records before building. Run offline with the
same worker and heap bounds as step 5. Log one line per
patch: index, hash, exit code, warning count, subject.
Stop at the first failure.

A per-patch failure is fixed in that patch, by the same
loop as step 5, then the per-patch gate restarts from that
patch. Fixes here fold immediately; there is no second
folding pass.

Early patches have no web target; the desktop compile is
the meaningful gate there. The final report states which
tasks ran for which patch range.

## 9. Export patches and bump the pin

Export the series as patch files and replace patches/.

```sh
git format-patch <tip>..HEAD -o <export-dir>
```

Confirm the exported count matches the series count.
Update the pin in compose.sh, README.md, and
patches/README.md, and regenerate the patch catalogue in
patches/README.md if subjects or filenames changed.

Commit in this repository in Gerrit style, lines at or
under 72 characters, with the Assisted-By trailer and a
generated Change-Id. The pin bump is its own commit and
says why, per AGENTS.md. Leave pre-existing untracked
files untracked.

Do not push. Do not deploy.

## 10. Fresh compose verification

Compose from the exported patches at the new pin into a
clean tree and confirm the composed HEAD content matches
the rebased tip.

```sh
./compose.sh <clean-dir>
```

Run the gate on the fresh compose if the per-patch gate
did not already cover the tip with the same tasks.

## 11. Report

Report only when every gate above is green:

- New tip hash and patch count.
- Conflicts and fold locations, from the conflict log.
- Gate results: tip gate tasks, per-patch gate result,
  warnings result.
- Push and deploy effect: what each would change, stating
  plainly that neither was done.
- Open questions, few and short, in their own section.
