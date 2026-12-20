# Patches

The downstream patchset, as numbered `git format-patch` files.
Upstream Metrolist is pinned, not vendored: the patches apply
on top of the pinned commit recorded in the top-level
README.md, currently:

- Metrolist: e30e8da765715f746dbe9710d81bbb345a2ee782
  https://github.com/MetrolistGroup/Metrolist

Patches apply in filename order. Each patch is one logical
change with its own commit message, Change-Id, and
Assisted-By trailer. Fixups fold into the patch they fix;
no fix-on-fix patches. Documentation lives in this
containing repository, not in patches.

Every subject carries exactly one category header:

- `[Web]` web target, browser actuals, web-only behaviour
- `[Proxy]` proxy server module and its contract
- `[Shell]` static host assets, service worker, manifest
- `[Metrolist]` web-agnostic, applies upstream alone
- `[Brand]` product identity and labelling
- `[Tests]` test-only changes

117 patches:

- `0001-Metrolist-Add-account-DTOs-and-session-state-surface.patch` [Metrolist] Add account DTOs and session-state
- `0002-Metrolist-Extract-MusicService-interface-from-reposi.patch` [Metrolist] Extract MusicService interface from
- `0003-Metrolist-Split-client-decorator-out-of-repository.patch` [Metrolist] Split client decorator out of repository
- `0004-Metrolist-Move-direct-implementation-to-nonWebMain.patch` [Metrolist] Move direct implementation to nonWebMain
- `0005-Metrolist-Clone-playback-stream-types-into-common-co.patch` [Metrolist] Clone playback stream types into common
- `0006-Metrolist-Remove-transport-imports-from-common-code.patch` [Metrolist] Remove transport imports from common code
- `0007-Web-Add-wasmJs-target-and-proxy-contract.patch` [Web] Add wasmJs target and proxy contract
- `0008-Web-Add-proxy-client.patch` [Web] Add proxy client
- `0009-Web-Add-webMain-actuals.patch` [Web] Add webMain actuals
- `0010-Proxy-Add-proxy-server-module.patch` [Proxy] Add proxy server module
- `0011-Proxy-Extend-proxy-contract.patch` [Proxy] Extend proxy contract
- `0012-Web-Adapt-proxy-client-to-server-module.patch` [Web] Adapt proxy client to server module
- `0013-Web-Integrate-web-actuals-with-seam-expects.patch` [Web] Integrate web actuals with seam expects
- `0014-Web-Add-webApp-host-module.patch` [Web] Add webApp host module
- `0015-Shell-Add-service-worker-and-OPFS-downloads.patch` [Shell] Add service worker and OPFS downloads
- `0016-Web-Bind-hierarchical-browser-navigation.patch` [Web] Bind hierarchical browser navigation
- `0017-Web-Add-sqlite-web-OPFS-database-driver.patch` [Web] Add sqlite-web OPFS database driver
- `0018-Proxy-Serve-web-distribution-from-proxy.patch` [Proxy] Serve web distribution from proxy
- `0019-Web-Configure-wasmJs-browser-distribution.patch` [Web] Configure wasmJs browser distribution
- `0020-Proxy-Fix-proxy-serialization-and-static-hosting.patch` [Proxy] Fix proxy serialization and static hosting
- `0021-Metrolist-Key-settings-root-groups-by-page-not-title.patch` [Metrolist] Key settings root groups by page, not
- `0022-Metrolist-Log-home-load-failures-with-their-exceptio.patch` [Metrolist] Log home load failures with their
- `0023-Shell-Match-the-loading-shell-to-the-app-layout.patch` [Shell] Match the loading shell to the app layout
- `0024-Metrolist-Do-not-let-local-hydration-block-home-publ.patch` [Metrolist] Do not let local hydration block home
- `0025-Shell-Check-for-updates-via-version.txt-build-hash.patch` [Shell] Check for updates via version.txt build hash
- `0026-Web-Add-form-factor-override-to-Appearance.patch` [Web] Add form factor override to Appearance
- `0027-Shell-Canonicalize-base-URL-on-yuri.foundation.patch` [Shell] Canonicalize base URL on yuri.foundation
- `0028-Web-Fix-contributor-avatars-and-URL-safe-base64-deco.patch` [Web] Fix contributor avatars and URL-safe base64
- `0029-Shell-Guard-shell-builder-and-proxy-no-CORS-artwork.patch` [Shell] Guard shell builder and proxy no-CORS artwork
- `0030-Proxy-Resolve-progressive-streams-before-SABR-in-pro.patch` [Proxy] Resolve progressive streams before SABR in
- `0031-Web-Extract-artwork-seed-colours-on-web.patch` [Web] Extract artwork seed colours on web
- `0032-Web-Sync-browser-URL-with-current-route.patch` [Web] Sync browser URL with current route
- `0033-Proxy-Mint-page-bound-PO-tokens-in-proxy-Chromium.patch` [Proxy] Mint page-bound PO tokens in proxy Chromium
- `0034-Metrolist-Keep-bottom-navigation-clear-of-system-bar.patch` [Metrolist] Keep bottom navigation clear of system
- `0035-Proxy-Remove-progressive-fallback-from-proxy-playbac.patch` [Proxy] Remove progressive fallback from proxy
- `0036-Web-Hide-bottom-navigation-while-keyboard-is-up.patch` [Web] Hide bottom navigation while keyboard is up
- `0037-Proxy-Add-basic-rate-limiting-to-the-public-proxy.patch` [Proxy] Add basic rate limiting to the public proxy
- `0038-Proxy-Race-attestation-identities-and-reuse-accepted.patch` [Proxy] Race attestation identities and reuse
- `0039-Web-Use-proven-Os-arguments-for-production-Binaryen.patch` [Web] Use proven -Os arguments for production
- `0040-Web-Gate-unsupported-capabilities-in-the-UI.patch` [Web] Gate unsupported capabilities in the UI
- `0041-Web-Add-web-file-picker.patch` [Web] Add web file picker
- `0042-Web-Add-web-settings-and-backup-pages.patch` [Web] Add web settings and backup pages
- `0043-Web-Add-web-font-manager.patch` [Web] Add web font manager
- `0044-Web-Add-web-diagnostics-log.patch` [Web] Add web diagnostics log
- `0045-Web-Wire-web-file-picker-into-host.patch` [Web] Wire web file picker into host
- `0046-Web-Keep-the-screen-awake-in-the-web-player.patch` [Web] Keep the screen awake in the web player
- `0047-Web-Add-fullscreen-lyrics-view-on-web.patch` [Web] Add fullscreen lyrics view on web
- `0048-Web-Bundle-Google-Sans-Flex-as-the-web-default-font.patch` [Web] Bundle Google Sans Flex as the web default font
- `0049-Web-Dismiss-the-player-on-swipe-down-past-the-mini-p.patch` [Web] Dismiss the player on swipe down past the mini
- `0050-Shell-Load-the-web-bundle-under-a-build-versioned-UR.patch` [Shell] Load the web bundle under a build-versioned
- `0051-Web-Download-complete-files-over-proxy-media-ranges.patch` [Web] Download complete files over proxy media ranges
- `0052-Web-Keep-the-root-history-entry-on-the-tab-fragment.patch` [Web] Keep the root history entry on the tab fragment
- `0053-Web-Apply-manual-hash-edits-after-boot.patch` [Web] Apply manual hash edits after boot
- `0054-Brand-Label-the-web-About-page-WEB-Release.patch` [Brand] Label the web About page WEB Release
- `0055-Web-Publish-browser-network-state-on-web.patch` [Web] Publish browser network state on web
- `0056-Web-Resolve-downloaded-deep-links-from-the-database.patch` [Web] Resolve downloaded deep links from the database
- `0057-Metrolist-Publish-local-library-and-home-before-refr.patch` [Metrolist] Publish local library and home before
- `0058-Web-Apply-density-and-app-language-on-web.patch` [Web] Apply density and app language on web
- `0059-Web-Gate-crash-reporting-and-honour-diagnostic-loggi.patch` [Web] Gate crash reporting and honour diagnostic
- `0060-Proxy-Send-the-audio-quality-setting-to-the-proxy.patch` [Proxy] Send the audio-quality setting to the proxy
- `0061-Web-Honour-Player-settings-in-the-web-controller.patch` [Web] Honour Player settings in the web controller
- `0062-Web-Persist-and-restore-the-web-playback-queue.patch` [Web] Persist and restore the web playback queue
- `0063-Web-Crossfade-and-skip-silence-on-web.patch` [Web] Crossfade and skip silence on web
- `0064-Proxy-Expire-idle-proxy-sessions-without-new-request.patch` [Proxy] Expire idle proxy sessions without new
- `0065-Proxy-Bound-attestation-identity-health-and-browser-.patch` [Proxy] Bound attestation identity health and browser
- `0066-Web-Re-resolve-the-web-stream-once-on-audio-error.patch` [Web] Re-resolve the web stream once on audio error
- `0067-Web-Follow-a-lone-song-with-its-radio-on-web.patch` [Web] Follow a lone song with its radio on web
- `0068-Web-Stop-playlist-pagination-at-the-last-page-on-web.patch` [Web] Stop playlist pagination at the last page on
- `0069-Web-Checkpoint-qualified-history-while-a-song-plays-.patch` [Web] Checkpoint qualified history while a song plays
- `0070-Shell-Preload-the-web-bundle-and-Wasm-on-cold-start.patch` [Shell] Preload the web bundle and Wasm on cold start
- `0071-Web-Seed-the-initial-tab-from-the-URL-fragment-on-we.patch` [Web] Seed the initial tab from the URL fragment on
- `0072-Web-Gate-Discord-presence-on-web.patch` [Web] Gate Discord presence on web
- `0073-Metrolist-List-a-picker-created-playlist-before-its-.patch` [Metrolist] List a picker-created playlist before its
- `0074-Shell-Precache-the-bundle-and-Wasm-in-the-service-wo.patch` [Shell] Precache the bundle and Wasm in the service
- `0075-Web-Handle-Media-Session-seekto-on-web.patch` [Web] Handle Media Session seekto on web
- `0076-Web-Make-the-TV-form-factor-work-on-web.patch` [Web] Make the TV form factor work on web
- `0077-Web-Make-the-automotive-form-factor-work-on-web.patch` [Web] Make the automotive form factor work on web
- `0078-Web-Stop-AI-label-checks-against-an-older-proxy-on-w.patch` [Web] Stop AI-label checks against an older proxy on
- `0079-Web-Record-playlist-origin-in-web-history-events.patch` [Web] Record playlist origin in web history events
- `0080-Web-Refresh-the-AI-artist-blocklist-at-web-startup.patch` [Web] Refresh the AI artist blocklist at web startup
- `0081-Metrolist-Show-playlist-search-no-results-once-pagin.patch` [Metrolist] Show playlist search no-results once
- `0082-Web-Offer-PWA-install-in-the-web-app.patch` [Web] Offer PWA install in the web app
- `0083-Shell-Externalize-the-web-shell-scripts.patch` [Shell] Externalize the web shell scripts
- `0084-Shell-Sync-shell-theme-and-retry-fullscreen-lyrics-p.patch` [Shell] Sync shell theme and retry fullscreen lyrics
- `0085-Web-Read-the-web-playback-position-from-the-audio-cl.patch` [Web] Read the web playback position from the audio
- `0086-Web-Run-the-lyrics-progressive-blur-on-web.patch` [Web] Run the lyrics progressive blur on web
- `0087-Metrolist-Keep-regular-lyrics-spacing-in-tall-landsc.patch` [Metrolist] Keep regular lyrics spacing in tall
- `0088-Web-Add-quick-font-downloads-to-the-web-Fonts-page.patch` [Web] Add quick font downloads to the web Fonts page
- `0089-Web-Show-web-download-status-in-the-top-app-bar.patch` [Web] Show web download status in the top app bar
- `0090-Web-Surface-proxy-network-failures-as-exceptions-on-.patch` [Web] Surface proxy network failures as exceptions on
- `0091-Proxy-Carry-upstream-music-API-additions-over-the-pr.patch` [Proxy] Carry upstream music API additions over the
- `0092-Metrolist-Keep-upstream-common-code-off-transport-ty.patch` [Metrolist] Keep upstream common code off transport
- `0093-Shell-Precache-every-asset-in-the-service-worker.patch` [Shell] Precache every asset in the service worker
- `0094-Shell-Show-the-load-card-only-on-cold-start-and-upda.patch` [Shell] Show the load card only on cold start and
- `0095-Web-Badge-pending-updates.patch` [Web] Badge pending updates
- `0096-Web-Add-Updates-page.patch` [Web] Add Updates page
- `0097-Shell-Track-pending-update-in-shell.patch` [Shell] Track pending update in shell
- `0098-Web-Add-Downloads-navigation.patch` [Web] Add Downloads navigation
- `0099-Web-Add-Downloads-page.patch` [Web] Add Downloads page
- `0100-Web-Add-download-queue-controls.patch` [Web] Add download queue controls
- `0101-Web-Keep-a-download-that-errors-in-playback.patch` [Web] Keep a download that errors in playback
- `0102-Proxy-Accept-supplied-PO-tokens.patch` [Proxy] Accept supplied PO tokens
- `0103-Proxy-Carry-supplied-tokens-in-contract.patch` [Proxy] Carry supplied tokens in contract
- `0104-Web-Mint-PO-tokens-on-client-device.patch` [Web] Mint PO tokens on client device
- `0105-Brand-Rebrand-locale-strings-to-neonpolis.patch` [Brand] Rebrand locale strings to neonpolis
- `0106-Brand-Rebrand-shell-and-domains-to-neonpolis.patch` [Brand] Rebrand shell and domains to neonpolis
- `0107-Proxy-Carry-podcasts-over-the-proxy.patch` [Proxy] Carry podcasts over the proxy
- `0108-Web-Offer-the-source-code-by-email-on-the-web-About-.patch` [Web] Offer the source code by email on the web About
- `0109-Web-Consume-browser-safe-area-insets-inside-the-canv.patch` [Web] Consume browser safe-area insets inside the
- `0110-Proxy-Parse-playlist-imports-on-proxy.patch` [Proxy] Parse playlist imports on proxy
- `0111-Metrolist-Move-foreign-library-import-to-common.patch` [Metrolist] Move foreign library import to common
- `0112-Web-Restore-backup-import-UI.patch` [Web] Restore backup import UI
- `0113-Web-Add-web-backup-file-actions.patch` [Web] Add web backup file actions
- `0114-Tests-Cover-foreign-library-import.patch` [Tests] Cover foreign library import
- `0115-Metrolist-Add-Material-Web-soft-ripple.patch` [Metrolist] Add Material Web soft ripple
- `0116-Metrolist-Add-Material-Web-focus-ring.patch` [Metrolist] Add Material Web focus ring
- `0117-Metrolist-Apply-soft-ripple-at-call-sites.patch` [Metrolist] Apply soft ripple at call sites
