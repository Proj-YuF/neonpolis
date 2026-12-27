# Shell parity checklist

Every behaviour the pre-rewrite shell had, and where it
is enforced. Reviewed before push, tests enforce after.

- [ ] Cold open heals to the new build automatically
- [ ] Mid-session update prompts, never force-reloads
- [ ] Load card only on first cold start or updating
- [ ] Skeleton otherwise, no load card flash
- [ ] Skeleton matches tab, detail, and player routes
- [ ] Skeleton matches inferred form factor
- [ ] Load card shows elapsed, resources, bytes, percent
- [ ] Stall retry appears after 30 seconds
- [ ] Error card with Reload and Dismiss, no reporting
- [ ] Theme tokens apply pre-paint from saved theme
- [ ] Seed handoff: no default-scheme frame on cold start
- [ ] Install prompt captured before bundle boots
- [ ] Window Controls Overlay title bar and no-drag holes
- [ ] Service worker precaches every asset atomically
- [ ] serveShell matches "/" before "/index.html"
- [ ] Old worker with new build boots, regression test
- [ ] Offline reload works
- [ ] Sqlite worker OPFS contract unchanged
- [ ] Hashed assets immutable, stable names no-cache
- [ ] Source map at /sm/<version>-shell.map
