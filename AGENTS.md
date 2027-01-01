# Agent rules

Rules for anyone, human or agent, working in this repository.

## Commit attribution

- Every commit carries an Assisted-By trailer naming the assisting
  company.
- Use the assisting company, for example `Assisted-By: Meta`.
- The trailer describes AI usage. It does not replace the author.
- No AI tool as co-author, no Gerrit Change-Ids on GitHub.
- Deterministic bot commits from the daily rebase workflow are
  authored by github-actions[bot] and carry no Assisted-By
  trailer, because no AI is involved in those runs.

## Commit style

- Small, one logical change per commit.
- Short summary line, blank line, then explanatory paragraphs.
- Lines stay at or under 72 characters.
- Comments say less, specific where it matters.

## Patch folding gate

- Before committing a new patch, check whether it only
  corrects, completes, or restyles what an earlier patch
  introduced. Compare the files it touches against the
  earlier patches: same files, same feature, no new
  logical change means it belongs in that earlier patch.
  See the fold criterion in docs/patch-series-rereview.md.
- If it belongs earlier, do not stack a numbered fixup
  patch. Fold it in instead: edit the earlier patch's
  commit in the composed tree, drop the fixup commit,
  re-export that one patch file, and confirm the whole
  series still applies with `just verify`. Emergency
  mitigations fold first too; urgency is not an exemption.
- A stacked fix-on-fix patch is a commit-gate failure,
  not a style choice: it bloats the series and defeats
  cherry-picking one feature back upstream. The only
  exemption is a fold that cannot replay cleanly because
  later patches overlap the same hunks; say so in the
  commit message, and fold at the next rebase instead.
- This is a patch set on top of Metrolist, not a patch
  set on top of ourselves. A fix for an issue a patch
  introduced edits that patch. Never fold rebase or seam
  fixes into a later catch-all patch to avoid conflicts.
  Conflicts during folding are resolved in the composed
  tree, patch by patch, not bypassed.

## Warnings gate

- Do not fix warnings that already exist upstream.
  There is no warnings patch.
- A patch must not introduce new warnings. Compare
  warning counts before and after the series; any new
  warning is a gate failure and its fix folds into the
  patch that introduced it.

## Licensing position

- Muse Spark's work is not copyrightable.
- Original work here is dedicated to the public domain under
  CC0-1.0. See LICENSE-CC0.txt and NOTICE.md.
- This project patches Metrolist, which is GPL-3.0.
- GPL-3.0 applies to upstream Metrolist material contained in
  patches and to the combined patched work as a whole.
- The CC0 dedication does not remove GPL-3.0 obligations for
  upstream material or for the combined work.

## Deployment

- Only one deployment runs at a time. Concurrent deploys
  race on dist assembly and overwrite each other, which
  regresses and re-forwards fixes unpredictably.
- Deploy only through deploy/cloudflare-pages/deploy.sh.
  It holds an flock for the whole run; waiters queue and
  the lock releases if a holder dies.
- Never run wrangler pages deploy directly, and never
  bypass or delete the lock file to jump the queue.
- Deploys are manual and local through deploy.sh.
  Merging to main, including a daily rebase auto-merge,
  deploys nothing. One deployment at a time, gated
  after every deploy.

## Upstream pins and the rebase pipeline

- Upstream projects are pinned, not vendored.
- The Metrolist pin lives in the Justfile. README.md and
  patches/README.md carry copies that export updates and
  `just check-pins` verifies. Clone upstream separately.
- Do not copy upstream trees into this repository.
- Use the pipeline. Never homebrew a rebase.
- Start with `just upstream-check`, then
  `just upstream-rebase <sha>` and `just upstream-resume`,
  or dispatch the upstream-rebase workflow. Never edit
  patch files by hand. Follow REBASE.md.
- Each daily attempt gets a dated branch,
  `rebase-YYYY-MM-DD`, capped at 24 upstream commits.
  A red day retries fresh the next day; once the new
  attempt succeeds, the superseded bot-only PR closes
  and its branch is deleted. A rebase PR with human
  commits blocks new attempts and is never superseded
  or deleted by the workflow.
- Rebase PRs target main. There is no staging branch.
  Clean replay, mechanical resolutions only, green
  verify: auto-merge squash. Manual conflicts push
  nothing and preserve a conflict artifact; an
  agent-resolved PR is for review, judgement in the
  PR body, and never auto-merges.
- The rebase job replays and exports only. The verify
  workflow runs the tip gate on the PR and is a
  required check. Baseline warning comparison and
  per-patch builds stay local gates in REBASE.md.
- Bump a pin in its own commit and say why. Patch
  export and pin bump are separate commits. A rebase
  PR contains only the pin and patches; workflow,
  AGENTS.md, and skill changes go in separate PRs.
- Agents use the skill at
  .agents/skills/rebase-patch-series/SKILL.md for any
  pin bump, rebase, patch replay, or patch export.

## Workflows

- Actions pinned by full commit SHA with version
  comment, latest version, Dependabot daily.
- Least permission always: top-level
  `permissions: {}`, explicit scopes per job.
- just installs via taiki-e/install-action pinned
  SHA, fallback none, checksum default.
