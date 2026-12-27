# Shell parity checklist

Every behaviour the pre-rewrite shell had, and where it
is enforced. Reviewed before push, tests enforce after.

- [x] Cold open heals to the new build automatically
- [x] Mid-session update prompts, never force-reloads
- [x] Load card only on first cold start or updating
- [x] Skeleton otherwise, no load card flash
- [x] Skeleton matches tab, detail, and player routes
- [x] Skeleton matches inferred form factor
- [x] Load card shows elapsed, resources, bytes, percent
- [x] Stall retry appears after 30 seconds
- [x] Error card with Reload and Dismiss, no reporting
- [x] Theme tokens apply pre-paint from saved theme
- [x] Seed handoff: no default-scheme frame on cold start
- [x] Install prompt captured before bundle boots
- [x] Window Controls Overlay title bar and no-drag holes
- [x] Service worker precaches every asset atomically
- [x] serveShell matches "/" before "/index.html"
- [x] Old worker with new build boots, regression test
- [x] Offline reload works
- [x] Sqlite worker OPFS contract unchanged
- [x] Hashed assets immutable, stable names no-cache
- [x] Source map at /sm/<version>-shell.map
