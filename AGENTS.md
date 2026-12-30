# Agent rules

Rules for anyone, human or agent, working in this repository.

## Commit attribution

- Every commit carries an Assisted-By trailer naming the assisting
  company.
- Use the assisting company, for example `Assisted-By: OpenAI`.
- The trailer describes AI usage. It does not replace the author.

## Commit style

- Gerrit-style commits: small, one logical change per commit.
- Short summary line, blank line, then explanatory paragraphs.
- Lines stay at or under 72 characters.
- Every commit carries a generated Change-Id footer.
- Generate the Change-Id. Never hand-type one.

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
  series still applies with compose.sh. Emergency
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
- The Tangled Spindle workflow is disabled: its
  trigger is manual-only, pushes run nothing, because
  its runs keep failing on memory and compute limits.
  Spindle reads every file in .tangled/workflows
  regardless of extension, renaming does not disable
  it. Deploys are local through deploy.sh.

## Upstream pins

- Upstream projects are pinned, not vendored.
- The Metrolist pin lives in the Justfile. README.md and
  patches/README.md carry copies that export updates and
  `just check-pins` verifies. Clone upstream separately.
- Do not copy upstream trees into this repository.
- Bump a pin in its own commit and say why.
- Follow REBASE.md. Start with `just upstream-check`, then
  `just upstream-rebase <sha>` and `just upstream-resume`.
  Never edit patch files by hand.
  Agents use the skill at
  .agents/skills/rebase-patch-series/SKILL.md for any
  pin bump, rebase, patch replay, or patch export.
