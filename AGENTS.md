# Agent rules

Rules for anyone, human or agent, working in this repository.

## Commit attribution

- Every commit carries an Assisted-By trailer naming the assisting
  company.
- Current form: Assisted-By: Meta
- The trailer describes AI usage. It does not replace the author.

## Commit style

- Gerrit-style commits: small, one logical change per commit.
- Short summary line, blank line, then explanatory paragraphs.
- Lines stay at or under 72 characters.
- Every commit carries a generated Change-Id footer.
- Generate the Change-Id. Never hand-type one.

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
- The Tangled Spindle workflow
  (.tangled/workflows/deploy.yml) is the full deploy
  path: clean checkout, compose, production build, HEAD
  guard, then the same deploy.sh. Local deploys remain
  the fallback until the spindle path is proven.

## Upstream pins

- Upstream projects are pinned, not vendored.
- Pins live in README.md. Clone upstream separately.
- Do not copy upstream trees into this repository.
- Bump a pin in its own commit and say why.
