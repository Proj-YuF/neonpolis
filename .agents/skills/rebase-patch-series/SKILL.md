---
name: rebase-patch-series
description: Review upstream Metrolist changes, replay the patch series, resolve conflicts and verify export.
---

# Rebase the patch series

Run at the repository root on the build host. Use Python 3.10+, Bash,
Git and the project's JDK. No local agent skills or global Gradle are
required. See REBASE.md for recovery and AGENTS.md for commit rules.

## Review first

1. Run `python3 scripts/rebase-run.py --check`. Read the summary and the
   relevant declarations in `.work/contracts-metrolist.log`. Highlight upstream
   changes and review our affected features with the requester.
2. Confirm the full upstream SHA, scope and build host. Keep additional
   feature requests separate. Default to local verification and export.
3. Run `python3 scripts/rebase-run.py --tip <full-sha>`. Wait for exit.
   On a stop, use only the named log or affected hunks. A successful
   stage needs no further inspection. Keep the source checkout intact.
4. After resolving a stop run `python3 scripts/rebase-run.py --resume`.
   Never retry an unchanged failure or restart a replay to clear a stop.

## Decisions at stops

- Edit series code only in `.work/rebase-metrolist`. Never edit exported
  patches, skip an email, delete existing work or bypass verification.
- Conflict. Read `.work/conflict.diff` and the affected function on the
  reviewed tip, refs/rebase/old and the current email. Keep upstream
  behavior with the platform adaptations. Preserve deleted code only
  with a live caller. Review import aliases and removals manually.
  Stage resolved paths there and run `git diff --cached --check`.
- Compiler. Group independent diagnostics by cause. Implement new
  interface members and expect/actual pairs on all affected targets.
  Use the established unsupported stub where the feature is gated.
  Fix at the working tip first. Record the introducing commit now.
- Warnings. Compare normalized records to the old series. Leave upstream
  warnings alone. Investigate any missing coverage or unexpected delta.
- Fold. Commit each verified change with `git commit --fixup=<owner>`
  and run `GIT_SEQUENCE_EDITOR=true git rebase -i --autosquash <tip>`
  inside the replay. Resolve overlaps there. Verify the passing tree
  before resuming. Never stack a catch-all patch.
- Offline cache miss. If network access is authorized, run
  `scripts/rebase-series.sh warm metrolist` once, then resume.
- Record the reason for each manual decision in the conflict log per
  REBASE.md. Report unexpected failures, changed counts or ambiguous
  ownership with the smallest useful excerpt. Never infer a waiver.

## Handoff

Report the range, patch counts, conflicts, fold targets, timing, warning
delta, offline results and export proof. Identify skipped or blocked
checks explicitly. A failed or waived check is not a verified rebase.
Commit the series and pin separately only within the approved scope.
Pin commits, pushes and deployments each require explicit approval.

## Daily workflow

- Drift: `just upstream-check`, exit 0 current, 3 drift, other
  error. The state line carries the capped target, at most 24
  upstream commits per run, plus drift and remaining counts
- The upstream-rebase workflow runs daily at 11:17 UTC on a
  dated `rebase-YYYY-MM-DD` branch against main. There is no
  staging branch. A dispatch target override skips the cap
- The rebase job replays and exports with `--no-gradle` only.
  The verify workflow runs the tip gate, `just verify`, on
  the PR and is a required check. Deploy stays manual;
  merging to main deploys nothing
- Clean replay, mechanical resolutions only (independent
  import additions, EOF cleanup, listed in the PR body),
  green verify: auto-merge squash
- Manual conflict: red run, nothing pushed, conflict artifact
  with the replay tree and `.work` logs, retained 14 days.
  A red day retries fresh the next day; once a new attempt
  succeeds, the superseded bot-only PR closes and its branch
  is deleted
- A rebase PR with human commits blocks new attempts and is
  never superseded or deleted by the workflow. Agent-resolved
  conflicts land as a human-touched PR for review, judgement
  in the PR body, never auto-merge
- Bot commits are authored by github-actions[bot], patches
  and pin separate, no Assisted-By trailer. A rebase PR
  contains only the pin and patches

## Conflict resume, any agent

1. Find the failed upstream-rebase run, read the summary:
   target, drift, remaining
2. Download the conflict artifact, extract, verify `.git`,
   git am state, manifest, and journal are present
3. Validate identity: fork base, pin, target SHA, patch
   series, and failed patch match the summary; reject mismatch
4. Resolve in the preserved tree per the decisions above,
   fold fixes into introducing patches, stage, then resume
   with `just upstream-resume` on a checkout of the dated
   branch, or export with `just upstream-resume --no-gradle`
   and let CI verify gate the PR
5. Push the resolution to the dated branch as a human commit.
   That blocks further daily attempts until it merges or closes
6. Never homebrew, never push a rebase straight to main,
   never deploy from a rebase
