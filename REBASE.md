# Rebasing the patch series onto a new upstream commit

This is the fixed procedure for moving the patch series from
one pinned upstream commit to a newer one. The mechanics are
deterministic scripts, following the Turrim architecture
(github.com/Proj-YuF/Turrim): pins in the Justfile, one work
directory per rebase, conflicts resolved only there, export
swaps patches and pin together. No Turrim code is vendored;
the implementation is scripts/rebase-series.sh, and every
recipe also runs directly as a script subcommand when no
just binary is available.

Judgement enters only where it must: conflict resolution,
gate fixes, and the report. Everything else is a command
with a checked result, so a trivial rebase costs no tokens
and no wild goose chases.

Nothing in this procedure pushes or deploys. Push and deploy
are separate decisions with their own approval.

## Terms

- Pin: the upstream commit the series currently sits on. It
  lives in the Justfile as metrolist_pin. README.md and
  patches/README.md carry copies; compose.sh reads the
  Justfile directly.
- Tip: the newer upstream commit being rebased onto, always
  a full 40 character SHA. Short hashes do not fetch
  reliably on every machine.
- Work directory: .work/rebase-metrolist, a partial clone
  (blob:none) where the series replays onto the tip, one
  commit per patch. All conflict work happens there, never
  in this repository and never in patch files by hand.
- Introducing patch: the earliest patch that introduced the
  code a fix touches. Fixes fold there, per AGENTS.md.
- Gate: the compile and test tasks in compose.sh --verify,
  run on a machine with enough memory for the Gradle and
  Kotlin daemons.

## 0. Record the starting state

Write down, before touching anything:

- This repository's HEAD, branch, and working tree status.
  Untracked files that predate the rebase stay untouched.
- The patch count and the pin: `just check-pins` prints
  both and verifies every pin copy agrees.

## 1. Classify the upstream range

```sh
just classify metrolist <tip>
```

This prints the commit count in pin..tip, split into
translation-only, seam-touching, and other, then lists every
non-translation commit with SEAM marking the ones that touch
files our patches also touch. Read the seam-touching commits
before rebasing. Note dead-code removal especially: code that
is dead upstream can be live here through the proxy or a
shim, and that is the usual source of breakage.

## 2. Replay the series onto the tip

```sh
just rebase metrolist <tip>
```

The script fetches the pin and tip, pre-applies the series
cleanly at the pin in the work directory, then resets to
the tip, initializes metroproto at the gitlink the tip
records, and applies patches in filename order with
git am --3way, one patch at a time. The pre-pass is load
bearing: --3way builds a fake ancestor from the blobs patch
index lines name, and intermediate patch blobs exist only
after the old series has been applied once in that object
store. A patch upstream absorbed drops out and
the count change is reported. State lives in
.work/rebase-metrolist/.git/neonpolis-replay.

A conflict stops the script and names the patch and the
conflicted files. Resolve in the work directory only, stage
the resolution, and continue:

```sh
just rebase-continue metrolist
```

Resolution rules, in order:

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

Because each patch is its own commit while it applies, a
resolution folds into the introducing patch by construction.
Do not add a catch-all fix patch on top. Do not fix upstream
warnings. There is no warnings patch.

To abandon a rebase and delete its work directory:

```sh
just rebase-abort metrolist
```

## 3. Keep a conflict log

Keep one plain-text log outside the work directory for the
whole rebase. One line per conflict or fix:

```text
<patch number> <file or area>: <what conflicted, what won, why>
FIX <patch number> <file>: <what the gate found, what changed>
```

The log is the source for the final report and for deciding
where each gate fix folds. If it is not in the log, it did
not happen.

## 4. Fast checks before building

```sh
just fast-gate metrolist
```

This runs the marker/whitespace scan, checks the current
work-tree diff, and checks JVM-only dispatchers. Common
code hits fail the gate. Hits in cross-linked desktop code
are written to `.work/dispatchers-metrolist.log` for
review; they are not automatically errors because some
JVM-only code is valid there.

The marker scan checks the upstream tip once, then inspects
only replayed commits whose diffs touch marker lines; this
also catches a marker introduced and removed by later
patches. `git log --check` checks whitespace over every
replayed commit. Changed patches are identified by
zero-context patch-id, so moving
context does not trigger another build. The detailed list
is saved to `.work/gates-metrolist/<tip>/changed-patches.txt`;
the command prints its count and path rather than the full
list. Successful gate output stays in `.work`, not in the
agent's context.

Check that names upstream removed are really gone, and that
names the series needs still exist. One grep per name from
the step 1 reading list.

If Kotlin LSP is already configured in the editor, inspect
diagnostics for the work directory before the first build
and after each fix batch. The server is an optional
pre-check, not a repository-managed dependency or gate:
there is no verified standalone diagnostics command for
this multiplatform build. A clean result never skips a
Gradle gate. Do not spend time installing or configuring a
new server mid-rebase.

## 5. Tip gate feedback loop

Sync the work directory to the build machine as a git bundle
of tip..HEAD. It is small, carries exact commits, and
verifies itself. Verify a checksum after any chunked
transfer. The gate commands truncate their own logs before
each run; for manual Gradle runs, clear the old log first so
a watcher never reads stale output.

Bound the build so it cannot OOM the machine: one worker,
Gradle heap 8 GB, Kotlin daemon heap 6 GB.

First capture the old-series baseline on the build machine,
then gate the new tip:

```sh
just baseline-gate metrolist
just tip-gate metrolist
```

Both use the same tasks and memory bounds. The baseline
inventory is saved under `.work/gates-metrolist/<tip>/`.
The tip gate compares normalized warning messages against
that inventory and fails on any new warning. Gradle output
and elapsed times are saved in the same directory; the
terminal shows only the result, warning count, and log path.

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
2. Find the root cause in the work directory. Compare
   against the upstream tip version of the file and against
   the old composed tip, in that order. Most failures are
   one of: a removed upstream declaration the series used, a
   changed upstream signature, a new expect with no actual,
   a JVM-only type in cross-linked code, or a missing import
   after a conflict resolution.
3. Fix at the tip first, as an uncommitted working-tree
   change. Do not amend patches during the loop; folding is
   step 7, done once, with the full fix list known.
4. Log the fix with its fold target: the introducing patch
   number, decided now while the cause is fresh.
5. Re-run the gate. Incremental compiles make later rounds
   fast; a fix in common or web code recompiles the shared
   module and is the slow case.
6. Batch only fixes that are already understood. One
   unknown at a time; a batch of guesses hides which fix
   worked.

Warnings that exist upstream or predate the rebase stay. A
new series warning is a gate failure; its fix folds into
that patch in step 7. If a compile fails and collecting
independent diagnostics would help, run
`just compile-errors metrolist`. It uses Gradle
`--continue` across the compile tasks; it is diagnostic
only and does not replace the tip gate.

## 6. Per-patch build gate, changed patches only

Run the changed-patch gate on the build machine:

```sh
just patch-gate metrolist
```

It checks out each changed patch commit in order and
selects tasks from that commit's Git tree, not directories
left behind by a later Gradle build. It builds what exists
at that point:

- Always: :shared:compileKotlinDesktop.
- When webApp/ exists: :shared:compileKotlinWasmJs and
  :webApp:compileKotlinWasmJs.
- When proxy/ exists: :proxy:compileKotlin.
- When desktopApp/ exists: :desktopApp:compileKotlinJvm.

The gate initializes metroproto at each checkout's gitlink
and builds offline with the same worker and heap bounds as
step 5. If dependencies are missing, use
`just patch-warm metrolist`; it warms the first pending
patch online and then verifies it offline. Resume with
`just patch-gate metrolist`.

Passed results are cached by commit SHA under
`.work/gates-metrolist/<tip>/`; rerunning the gate skips
those exact commits and prints only built/reused counts.
Logs and one-line-per-patch results (index, hash, exit
code, warnings, duration, subject) stay in that directory.
Stop at the first failure. Fix it in that patch and rerun;
the same SHA is retried until it passes.

Unchanged patches keep their previous per-patch result:
their diff is identical, only its context moved. When the
patch count changed, pairing by order is unsafe and every
patch counts as changed.

## 7. Fold tip fixes into introducing patches

With the tip green, fold every uncommitted fix into its
introducing patch. Commit each fix as a fixup of its target
patch subject, then autosquash:

```sh
git commit --fixup=<target-patch-commit>
GIT_SEQUENCE_EDITOR=true git rebase -i --autosquash <tip>
```

A fix that does not apply cleanly at its target because a
later patch overlaps the same hunks is the one documented
exemption in AGENTS.md: say so, and fold at the next rebase.

After folding, the working tree is clean and the tip tree
is byte-identical to the green tip from step 5. Verify that
identity before continuing. An empty diff is required.

```sh
just verify-rebase-tree metrolist
git diff <green-tip> HEAD --stat
```

Re-run the marker scan after folding.

## 8. Export patches and bump the pin

```sh
just export-patches metrolist
```

Export refuses to run until the replay is fully applied,
the work directory is clean, and the marker scan passes. It
format-patches the series with stable zero-commit headers,
preserves current filenames in order when the patch count
holds (legacy duplicate numbers included), and renumbers
the whole series when the count changed. Before touching
patches/, it applies the exported files onto the tip in a
clean tree and requires the same tree as the rebased HEAD.
Then it swaps patches/, updates the pin in the Justfile,
README.md, and patches/README.md, regenerates the patch
catalogue, and verifies every pin copy agrees. The old
patch files stay backed up under .work/.

Export never commits. Commit in this repository in Gerrit
style, lines at or under 72 characters, with the
Assisted-By trailer and a generated Change-Id. The series
is one commit; the pin bump is its own commit and says why,
per AGENTS.md. Leave pre-existing untracked files
untracked.

Do not push. Do not deploy.

## 9. Fresh compose verification

Compose from the exported patches at the new pin into a
clean tree and confirm it matches the rebased tip.

```sh
./compose.sh .work/compose-verify
```

The fresh compose must match the rebased tree. The tip gate
already covers that exact tree; do not run a duplicate full
build after the tree-identity check passes.

## 10. Report

Report only when every gate above is green:

- New tip hash and patch count.
- Classification counts from step 1.
- Conflicts and fold locations, from the conflict log.
- Gate results: tip gate tasks, per-patch gate result over
  the changed list, warnings result.
- Push and deploy effect: what each would change, stating
  plainly that neither was done.
- Open questions, few and short, in their own section.
