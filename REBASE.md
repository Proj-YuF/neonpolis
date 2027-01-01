# Rebase the Metrolist patch series

Run the pipeline in a dedicated checkout on the build host. It needs
Git, Bash 4+, GNU utilities, Python 3.10+ on Linux and the project's
Temurin 25 JDK on PATH. It uses the Gradle wrapper. Keep credentials,
machine addresses and tool installations outside the repository.
Allow space for two build trees, the compose proof and Gradle caches.
Use one worker with 8 GiB Gradle and 6 GiB Kotlin heap limits.
Check memory availability and swap pressure before a cold run.

| Action | Command | Without just |
|---|---|---|
| Discover and review | `just upstream-check` | `python3 scripts/rebase-run.py --check` |
| Start approved replay | `just upstream-rebase <sha>` | `python3 scripts/rebase-run.py --tip <sha>` |
| Continue after a fix | `just upstream-resume` | `python3 scripts/rebase-run.py --resume` |
| Tip gate at the pin | `just verify` | `./compose.sh --verify .work/verify-metrolist` |

Add `--fast-only` to a Python start or resume command to pause before
Gradle. Use `--resume` without that flag to finish verification and export.
Add `--no-gradle` to replay and export without local Gradle proof;
that mode exists for CI, where the verify workflow gates the PR,
and is never a local waiver.

`--check` exits 0 when current and 3 on drift. Its state line is
machine-readable: pin, capped target, drift, advance, and remaining.
One run advances at most 24 upstream commits, so a large backlog
catches up in daily chunks instead of one replay.

Review the full SHA, highlighted changes, affected patch features and
scope before starting. No command commits in this repository, pushes or
deploys. The last stage replaces exported patches and updates pin copies.
The lower-level commands below are diagnostic tools. Starting with a
standalone replay omits the manifest required for export.

The runner locks the pipeline, records the base branch, HEAD, pin file,
patch digest and target, then checks them on resume. Keep the outer
checkout unchanged. Inspect `.work/run-metrolist.jsonl` for stage results
and conflict paths, `.work/stage-<name>.log` for stage output and
`.work/gates-metrolist/<tip>/timings.tsv` for Gradle invocations.
Inspect the first failed stage only. Never restart an identical failure.

## Review and replay

Classification logs overlapping commits. Inspect the bounded declaration
diffs in `.work/contracts-metrolist.log` for potential compatibility risks.
The scan uses text patterns and can miss multiline signatures.
Review changed contracts and deleted declarations with live callers.
The old series is applied at the pin first to create three-way ancestors
and refs/rebase/old. Replay then uses git am in filename order on the
reviewed descendant. The gitlink determines the metroproto checkout.
An email failure without unmerged files requires inspection.

Use `.work/conflict.diff` for the current conflict. Compare the upstream
tip, refs/rebase/old and `git am --show-current-patch` in
`.work/rebase-metrolist`. The runner trims new Kotlin EOF blank lines
reported by Git and carries that exact cleanup across later edits.
It merges independent Kotlin import
additions only when all non-import content agrees. Stage other resolutions
there, check `git diff --cached --check`, then resume from the outer root.

Resolution rules, in order:

1. Upstream behaviour wins for upstream features. Take the
   upstream side, then re-apply the seam this series needs:
   interface types instead of concrete types, the platform
   dispatcher instead of a JVM dispatcher in common code,
   capability gates instead of direct calls.
2. Series behaviour wins where upstream deleted something
   the series still uses. Keep the code, and record why in
   the conflict log.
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


Append each manual decision to `.work/conflicts-metrolist.log` with the
patch filename, path, reason and fold target. Never skip a patch.
If the count changes, inspect the dropped emails against upstream.
A count change requires explicit review and the full patch matrix.
Preserve interrupted work. A pending git am can resume after staging.
An interrupted autosquash needs `git rebase --continue` in the replay.
Archive a completed replay outside the active path before starting
another. The low-level abort command deletes its entire work directory.

## Gates and recovery

1. Fast checks scan the upstream tree and marker-changing commits,
   check whitespace in the series and inspect common dispatchers.
   Review desktop hits against the web source set. The changed list
   compares ordered zero-context verbatim patch IDs. Count changes
   select every commit. Inspect changed-patches.txt in the gate logs.
2. The baseline uses the old composed tree. The tip runs the shared
   desktop and Wasm compilers, desktop app, web app, proxy compile,
   proxy tests and shared desktop tests. Gradle continues independent
   tasks after errors. Inspect the bounded error summary first.
   Optional Kotlin LSP diagnostics can guide fixes. They cannot
   establish a passing gate. No editor or LSP installation is required.
3. Compare Kotlin warning messages by path and frequency. Gradle omits
   compiler diagnostics on cache hits. When verified evidence is absent,
   baseline and tip force fresh task execution. A fully compiled passing
   tip supplies the next baseline for that tree. Never silence upstream
   warnings or edit evidence. Unchanged compiler failures stop before
   another Gradle invocation. Read the named log and fix the cause.
4. Apply fixes in the replay and resume. Once the tip passes, fold each
   working change into its introducing commit with git commit --fixup
   and autosquash onto the reviewed SHA. Resolve overlaps individually.
   Compare the resulting Git tree with green-tree via
   `scripts/rebase-series.sh verify-tree metrolist`. Inspect mismatches
   before resuming. Keep the replay clean after folding.
5. The runner recomputes changed commits after folding. Each builds
   offline in a scratch clone with tasks selected from its Git tree.
   Fix failures in their original commits and resume. For an uncached
   dependency use `scripts/rebase-series.sh warm metrolist` with
   authorized network access. It retries offline before recording a pass.
6. Export rechecks the manifest, markers, passing tree and changed patch
   results. It applies the new emails in a separate checkout and requires
   the same tree before swapping patch files and verifying all pin copies.
   Backups are under `.work/export-backup-metrolist`. Inspect the backup
   and destination if a filesystem operation fails during the swap.

Build records include the tree or commit, tasks, gate implementation,
platform, Java version, Gradle properties and relevant environment.
Keep caches local. Archive `.work/gates-metrolist` before rerunning
if external dependencies, toolchain contents or untracked build inputs
changed outside the recorded inputs.

## Daily workflow

The upstream-rebase workflow runs daily at 11:17 UTC, and on
dispatch with an optional target override. Each attempt uses a
dated `rebase-YYYY-MM-DD` branch and a PR titled
`Rebase YYYY-MM-DD` against main. There is no staging branch.

The rebase job replays and exports with `--no-gradle`, commits
patches and pin separately as github-actions[bot], dispatches
the verify workflow on the branch, opens the PR, and arms
squash auto-merge. Verify is dispatched rather than triggered
by the PR because a PR opened with GITHUB_TOKEN does not
trigger pull_request workflows. Verify runs `just verify`:
check-pins, compose at the new pin, desktop, Wasm, web host
and proxy compiles, proxy tests, and shared desktop tests,
plus shell and mint checks when those paths change. It is a
required check, so auto-merge waits for it. Baseline warning
comparison and per-patch builds remain local gates above;
CI runs the tip gate only.

Clean replay with mechanical resolutions only, disclosed in
the PR body, and green verify auto-merges. A manual conflict
fails the run red, pushes nothing, and preserves the replay
tree and `.work` logs as a conflict artifact for 14 days.
The next day retries fresh; once a new attempt succeeds, the
superseded bot-only PR closes and its branch is deleted. A
rebase PR with human commits blocks new attempts entirely
and is never superseded or deleted by the workflow. Resolve
a conflict from the artifact per the skill, push the
resolution to the dated branch, and that PR goes to review
with the judgement in its body. It never auto-merges.

Merging to main deploys nothing. Deployment stays manual,
one at a time, gated after every deploy.

## Review

Report the old and new revisions, counts, decisions, warning delta,
gate outcomes and durations. Keep waivers specific to the named run.
Never represent a waived gate as passing. Follow AGENTS.md for
commit style. Keep exported patches and the explained pin bump in
separate commits. A rebase PR contains only the pin and patches;
workflow, AGENTS.md, and skill changes go in separate PRs.
Obtain explicit approval for the pin commit, push and deployment
independently, outside the daily workflow's own bot commits.
