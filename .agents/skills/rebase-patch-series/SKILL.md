---
name: rebase-patch-series
description: Rebase the neonpolis patch series onto a new upstream Metrolist commit. Use for any upstream pin bump, rebase, patch replay, or patch export in this repository. Deterministic commands only, conflicts resolved in the work directory, gated export, no push or deploy without explicit approval.
---

# Rebase the patch series

This skill is the execution checklist. REBASE.md is the
full procedure with the reasons; AGENTS.md holds the patch
folding, warnings, and commit rules. Read both before
starting. If this skill and REBASE.md ever disagree, stop
and surface the disagreement instead of picking one.

## Hard rules, no exceptions

- Never edit a file in patches/ by hand. Patch files change
  only through `just export-patches metrolist`.
- Never resolve a conflict outside
  .work/rebase-metrolist. That directory is the only place
  series code is edited during a rebase.
- Never add a catch-all fix patch on top of the series.
  Every fix folds into the patch that introduced the code.
- Never fix upstream warnings. There is no warnings patch.
  A warning the series introduces is a gate failure.
- Never push, deploy, or bump the pin in a commit without
  explicit approval for that exact step. Rebase approval
  is not push approval, and push approval is not deploy
  approval.
- Never use a short SHA for the tip. Full 40 characters.
- Never skip a gate because a previous rebase skipped it.
  A waiver covers one named rebase only.
- Never run Gradle on a machine that cannot hold the
  Gradle and Kotlin daemons. Builds run on the build
  machine with the bounds in REBASE.md step 5.
- Leave pre-existing untracked files untouched.
- If a step fails in a way this skill does not describe,
  stop and report. Do not improvise a new procedure.

## Inputs to confirm before starting

- The tip: full 40 character upstream SHA, named by the
  person requesting the rebase.
- Scope: rebase only, or rebase plus push, or rebase plus
  push plus deploy. Default is rebase only.
- The build machine for the Gradle gate.

## Sequence

Run these in order. Do not reorder, merge, or skip steps.
Every command is also a script subcommand when no just
binary exists: replace `just <recipe> metrolist` with
`scripts/rebase-series.sh <subcommand> metrolist`, where
export-patches maps to export, changed-patches to changed,
marker-scan to markers, rebase-continue to continue, and
rebase-abort to abort. Gate recipes map as follows:
fast-gate/fast, compile-errors/compile,
baseline-gate/baseline, tip-gate/tip,
patch-gate/patches, patch-warm/warm, and
verify-rebase-tree/verify-tree.

### 1. Record the starting state

```sh
git status --short
git log -1 --oneline
just check-pins
```

Record HEAD, branch, untracked files, pin, patch count.
check-pins must pass before anything else. If it fails,
stop: the pin copies already disagree.

### 2. Classify the upstream range

```sh
just classify metrolist <tip>
```

Record the four counts. Read every SEAM commit before
rebasing. Watch for dead-code removal, signature changes,
new expect declarations, and new interface methods. Those
four classes cause most rebase breakage.

### 3. Replay the series

```sh
just rebase metrolist <tip>
```

The script pre-applies the series at the old pin, resets
to the tip, and replays with git am --3way. Do not try to
shortcut the pre-pass; --3way needs the intermediate patch
blobs it creates.

Exit code 3 means a conflict stopped the replay. That is
expected behaviour, not a failure of the tooling.

### 4. Resolve conflicts, one patch at a time

Start a conflict log outside the work directory before the
first resolution. One line per conflict or fix:

```text
<patch number> <file or area>: <what conflicted, what won, why>
FIX <patch number> <file>: <what the gate found, what changed>
```

For each stop:

1. Read the conflict in .work/rebase-metrolist. Compare
   three versions before deciding: upstream tip, old
   composed series, and the patch being applied.
2. Apply the resolution rules in REBASE.md step 2, in
   order. Upstream behaviour wins for upstream features,
   series behaviour wins where upstream deleted something
   the series still uses, imports resolve as the union.
3. Stage the resolution in the work directory. Check no
   conflict markers remain in the file.
4. Log the resolution.
5. Continue:

```sh
just rebase-continue metrolist
```

Repeat until the replay completes. Never git am --skip a
patch to get past a conflict. A patch that upstream fully
absorbed drops on its own and the script reports the count
change; that is the only legitimate disappearance.

### 5. Fast checks

```sh
just fast-gate metrolist
```

This checks markers and whitespace in the tip and every
replayed commit, the work-tree diff, and JVM-only
dispatchers. Common-code hits fail; cross-linked desktop
hits are saved for review and are not automatically errors.
The changed-patch list is saved under
`.work/gates-metrolist/<tip>/`; use the count and file path
from command output instead of printing the full list.
Run removed-name greps from REBASE.md step 4 in the work
directory.

### 6. Tip gate on the build machine

Sync the work directory to the build machine as a git
bundle of tip..HEAD, verify the checksum, delete the old
build log, then run the exact Gradle command in REBASE.md
step 5. One worker, Gradle heap 8 GB, Kotlin daemon heap
6 GB.

Capture the old-series warning baseline, then gate the tip:

```sh
just baseline-gate metrolist
just tip-gate metrolist
```

The tip gate rejects warning messages absent from the
baseline. Build logs and elapsed times stay under
`.work/gates-metrolist/<tip>/`; terminal output is concise.
If you need more compile diagnostics, use
`just compile-errors metrolist` (`--continue`); it is not a
substitute for the tip gate.

Kotlin LSP is optional if already configured in the editor.
Treat diagnostics as a pre-check only; do not install or
configure a new server during the rebase, and never skip
Gradle gates because LSP is clean.

Gate loop, until green:

1. First failing task, first error only.
2. Root cause against the upstream tip file, then the old
   composed tip.
3. Fix at the tip as an uncommitted change in the work
   directory. Do not amend patches yet.
4. Log the fix with its fold target patch number.
5. Re-run the gate. Batch only understood fixes.

A new series warning is a gate failure; its fix folds into
the introducing patch.

### 7. Per-patch gate, changed patches only

```sh
just patch-gate metrolist
```

The script selects tasks from each commit's Git tree,
initializes metroproto at that commit's gitlink, and builds
offline. Successful SHAs are cached under
`.work/gates-metrolist/<tip>/`; retries skip them and print
only built/reused counts. Logs and per-patch results stay
in that directory. Stop at the first failure, fix it in
that patch, then rerun the same command.

If dependencies are missing, use `just patch-warm metrolist`
to warm and verify the first pending patch, then resume with
`just patch-gate metrolist`.

If the patch count changed during the replay, every patch
counts as changed.

### 8. Fold tip fixes

```sh
git commit --fixup=<target-patch-commit>
GIT_SEQUENCE_EDITOR=true git rebase -i --autosquash <tip>
just verify-rebase-tree metrolist
git diff <green-tip> HEAD --stat
just marker-scan metrolist
```

The diff against the green tip must be empty. Anything
else means a fix was lost or duplicated; stop and find it
before exporting.

### 9. Export

```sh
just export-patches metrolist
```

Export verifies the marker scan, proves a fresh compose
matches the rebased tree, swaps patches/, updates every
pin copy, regenerates the catalogue, and verifies the pins
agree. If export refuses, fix the named cause in the work
directory. Never work around an export refusal by editing
patches/ or pin copies by hand.

### 10. Fresh compose verification

```sh
./compose.sh .work/compose-verify
```

The composed tree must match the rebased HEAD tree. The tip
gate already covers that exact tree; do not run a duplicate
full build after the tree-identity check passes.

### 11. Commit, only within the approved scope

Gerrit style, lines at or under 72 characters, generated
Change-Id, Assisted-By trailer. Two commits, in order:

1. The exported series.
2. The pin bump, saying why.

Then stop. Push and deploy happen only on their own
explicit approvals, through the routes in AGENTS.md.

## Report

Report only when every gate is green. Include:

- Tip hash, old pin, patch count before and after.
- Classification counts from step 2.
- Every conflict and fold location, from the conflict log.
- Tip gate tasks and result, per-patch gate result over
  the changed list, warnings result.
- Gate elapsed times from
  `.work/gates-metrolist/<tip>/timings.tsv`.
- Commit hashes created locally.
- Plainly: whether push and deploy were done or not done,
  and what each would change.
- Open questions, few and short, in their own section.

If any gate is red, report that first, with the first
error and the log lines that explain it. Never report a
rebase as done on a red or skipped gate.
