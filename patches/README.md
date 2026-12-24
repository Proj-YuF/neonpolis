# Patches

The downstream patchset, as numbered `git format-patch` files.
Upstream Metrolist is pinned, not vendored: the patches apply
on top of the pinned commit recorded in the top-level
README.md, currently:

- Metrolist: 2aee50ccd2d797bf6d29ed9959a780c45cabfd47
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

130 patches:

- `0001-Metrolist-Add-account-DTOs-and-session-state-surface.patch` [Metrolist] Add account DTOs and session-state surface
- `0002-Metrolist-Extract-MusicService-interface-from-reposi.patch` [Metrolist] Extract MusicService interface from repository
- `0003-Metrolist-Split-client-decorator-out-of-repository.patch` [Metrolist] Split client decorator out of repository
- `0004-Metrolist-Move-direct-implementation-to-nonWebMain.patch` [Metrolist] Move direct implementation to nonWebMain
- `0005-Metrolist-Clone-playback-stream-types-into-common-co.patch` [Metrolist] Clone playback stream types into common code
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
- `0021-Metrolist-Key-settings-root-groups-by-page-not-title.patch` [Metrolist] Key settings root groups by page, not title
- `0022-Metrolist-Log-home-load-failures-with-their-exceptio.patch` [Metrolist] Log home load failures with their exception
- `0023-Shell-Match-the-loading-shell-to-the-app-layout.patch` [Shell] Match the loading shell to the app layout
- `0024-Metrolist-Do-not-let-local-hydration-block-home-publ.patch` [Metrolist] Do not let local hydration block home publish
- `0025-Shell-Check-for-updates-via-version.txt-build-hash.patch` [Shell] Check for updates via version.txt build hash
- `0026-Web-Add-form-factor-override-to-Appearance.patch` [Web] Add form factor override to Appearance
- `0027-Shell-Canonicalize-base-URL-on-yuri.foundation.patch` [Shell] Canonicalize base URL on yuri.foundation
- `0028-Web-Fix-contributor-avatars-and-URL-safe-base64-deco.patch` [Web] Fix contributor avatars and URL-safe base64 decode
- `0029-Shell-Guard-shell-builder-and-proxy-no-CORS-artwork.patch` [Shell] Guard shell builder and proxy no-CORS artwork
- `0030-Proxy-Resolve-progressive-streams-before-SABR-in-pro.patch` [Proxy] Resolve progressive streams before SABR in proxy
- `0031-Web-Extract-artwork-seed-colours-on-web.patch` [Web] Extract artwork seed colours on web
- `0032-Web-Sync-browser-URL-with-current-route.patch` [Web] Sync browser URL with current route
- `0033-Metrolist-Keep-bottom-navigation-clear-of-system-bar.patch` [Metrolist] Keep bottom navigation clear of system bars
- `0034-Proxy-Remove-progressive-fallback-from-proxy-playbac.patch` [Proxy] Remove progressive fallback from proxy playback
- `0035-Web-Hide-bottom-navigation-while-keyboard-is-up.patch` [Web] Hide bottom navigation while keyboard is up
- `0036-Proxy-Add-basic-rate-limiting-to-the-public-proxy.patch` [Proxy] Add basic rate limiting to the public proxy
- `0037-Proxy-Split-playback-into-a-disposable-identity.patch` [Proxy] Split playback into a disposable identity
- `0038-Web-Use-proven-Os-arguments-for-production-Binaryen.patch` [Web] Use proven -Os arguments for production Binaryen
- `0039-Web-Gate-unsupported-capabilities-in-the-UI.patch` [Web] Gate unsupported capabilities in the UI
- `0040-Web-Add-web-file-picker.patch` [Web] Add web file picker
- `0041-Web-Add-web-settings-and-backup-pages.patch` [Web] Add web settings and backup pages
- `0042-Web-Add-web-font-manager.patch` [Web] Add web font manager
- `0043-Web-Add-web-diagnostics-log.patch` [Web] Add web diagnostics log
- `0044-Web-Wire-web-file-picker-into-host.patch` [Web] Wire web file picker into host
- `0045-Web-Keep-the-screen-awake-in-the-web-player.patch` [Web] Keep the screen awake in the web player
- `0046-Web-Add-fullscreen-lyrics-view-on-web.patch` [Web] Add fullscreen lyrics view on web
- `0047-Web-Bundle-Google-Sans-Flex-as-the-web-default-font.patch` [Web] Bundle Google Sans Flex as the web default font
- `0048-Web-Dismiss-the-player-on-swipe-down-past-the-mini-p.patch` [Web] Dismiss the player on swipe down past the mini player
- `0049-Shell-Load-the-web-bundle-under-a-build-versioned-UR.patch` [Shell] Load the web bundle under a build-versioned URL
- `0050-Web-Download-complete-files-over-proxy-media-ranges.patch` [Web] Download complete files over proxy media ranges
- `0051-Web-Keep-the-root-history-entry-on-the-tab-fragment.patch` [Web] Keep the root history entry on the tab fragment
- `0052-Web-Apply-manual-hash-edits-after-boot.patch` [Web] Apply manual hash edits after boot
- `0053-Brand-Label-the-web-About-page-WEB-Release.patch` [Brand] Label the web About page WEB Release
- `0054-Web-Publish-browser-network-state-on-web.patch` [Web] Publish browser network state on web
- `0055-Web-Resolve-downloaded-deep-links-from-the-database.patch` [Web] Resolve downloaded deep links from the database
- `0056-Metrolist-Publish-local-library-and-home-before-refr.patch` [Metrolist] Publish local library and home before refresh
- `0057-Web-Apply-density-and-app-language-on-web.patch` [Web] Apply density and app language on web
- `0058-Web-Gate-crash-reporting-and-honour-diagnostic-loggi.patch` [Web] Gate crash reporting and honour diagnostic logging
- `0059-Proxy-Send-the-audio-quality-setting-to-the-proxy.patch` [Proxy] Send the audio-quality setting to the proxy
- `0060-Web-Honour-Player-settings-in-the-web-controller.patch` [Web] Honour Player settings in the web controller
- `0061-Web-Persist-and-restore-the-web-playback-queue.patch` [Web] Persist and restore the web playback queue
- `0062-Web-Crossfade-and-skip-silence-on-web.patch` [Web] Crossfade and skip silence on web
- `0063-Proxy-Expire-idle-proxy-sessions-without-new-request.patch` [Proxy] Expire idle proxy sessions without new requests
- `0064-Web-Re-resolve-the-web-stream-once-on-audio-error.patch` [Web] Re-resolve the web stream once on audio error
- `0065-Web-Follow-a-lone-song-with-its-radio-on-web.patch` [Web] Follow a lone song with its radio on web
- `0066-Web-Stop-playlist-pagination-at-the-last-page-on-web.patch` [Web] Stop playlist pagination at the last page on web
- `0067-Web-Checkpoint-qualified-history-while-a-song-plays-.patch` [Web] Checkpoint qualified history while a song plays on
- `0068-Shell-Preload-the-web-bundle-and-Wasm-on-cold-start.patch` [Shell] Preload the web bundle and Wasm on cold start
- `0069-Web-Seed-the-initial-tab-from-the-URL-fragment-on-we.patch` [Web] Seed the initial tab from the URL fragment on web
- `0070-Web-Gate-Discord-presence-on-web.patch` [Web] Gate Discord presence on web
- `0071-Metrolist-List-a-picker-created-playlist-before-its-.patch` [Metrolist] List a picker-created playlist before its flow emits
- `0072-Shell-Precache-the-bundle-and-Wasm-in-the-service-wo.patch` [Shell] Precache the bundle and Wasm in the service worker
- `0073-Web-Handle-Media-Session-seekto-on-web.patch` [Web] Handle Media Session seekto on web
- `0074-Web-Make-the-TV-form-factor-work-on-web.patch` [Web] Make the TV form factor work on web
- `0075-Web-Make-the-automotive-form-factor-work-on-web.patch` [Web] Make the automotive form factor work on web
- `0076-Web-Stop-AI-label-checks-against-an-older-proxy-on-w.patch` [Web] Stop AI-label checks against an older proxy on web
- `0077-Web-Record-playlist-origin-in-web-history-events.patch` [Web] Record playlist origin in web history events
- `0078-Web-Refresh-the-AI-artist-blocklist-at-web-startup.patch` [Web] Refresh the AI artist blocklist at web startup
- `0079-Metrolist-Show-playlist-search-no-results-once-pagin.patch` [Metrolist] Show playlist search no-results once paging ends
- `0080-Web-Offer-PWA-install-in-the-web-app.patch` [Web] Offer PWA install in the web app
- `0081-Shell-Externalize-the-web-shell-scripts.patch` [Shell] Externalize the web shell scripts
- `0082-Shell-Sync-shell-theme-and-retry-fullscreen-lyrics-p.patch` [Shell] Sync shell theme and retry fullscreen lyrics plainly
- `0083-Web-Read-the-web-playback-position-from-the-audio-cl.patch` [Web] Read the web playback position from the audio clock
- `0084-Web-Run-the-lyrics-progressive-blur-on-web.patch` [Web] Run the lyrics progressive blur on web
- `0085-Metrolist-Keep-regular-lyrics-spacing-in-tall-landsc.patch` [Metrolist] Keep regular lyrics spacing in tall landscape windows
- `0086-Web-Add-quick-font-downloads-to-the-web-Fonts-page.patch` [Web] Add quick font downloads to the web Fonts page
- `0087-Web-Show-web-download-status-in-the-top-app-bar.patch` [Web] Show web download status in the top app bar
- `0088-Web-Surface-proxy-network-failures-as-exceptions-on-.patch` [Web] Surface proxy network failures as exceptions on web
- `0089-Proxy-Carry-upstream-music-API-additions-over-the-pr.patch` [Proxy] Carry upstream music API additions over the proxy
- `0090-Metrolist-Keep-upstream-common-code-off-transport-ty.patch` [Metrolist] Keep upstream common code off transport types
- `0091-Shell-Precache-every-asset-in-the-service-worker.patch` [Shell] Precache every asset in the service worker
- `0092-Shell-Show-the-load-card-only-on-cold-start-and-upda.patch` [Shell] Show the load card only on cold start and update
- `0093-Web-Badge-pending-updates.patch` [Web] Badge pending updates
- `0094-Web-Add-Updates-page.patch` [Web] Add Updates page
- `0095-Shell-Track-pending-update-in-shell.patch` [Shell] Track pending update in shell
- `0096-Web-Add-Downloads-navigation.patch` [Web] Add Downloads navigation
- `0097-Web-Add-Downloads-page.patch` [Web] Add Downloads page
- `0098-Web-Add-download-queue-controls.patch` [Web] Add download queue controls
- `0099-Web-Keep-a-download-that-errors-in-playback.patch` [Web] Keep a download that errors in playback
- `0100-Proxy-Accept-supplied-PO-tokens.patch` [Proxy] Accept supplied PO tokens
- `0101-Proxy-Carry-supplied-tokens-in-contract.patch` [Proxy] Carry supplied tokens in contract
- `0102-Web-Mint-PO-tokens-on-client-device.patch` [Web] Mint PO tokens on client device
- `0103-Brand-Rebrand-locale-strings-to-neonpolis.patch` [Brand] Rebrand locale strings to neonpolis
- `0104-Brand-Rebrand-shell-and-domains-to-neonpolis.patch` [Brand] Rebrand shell and domains to neonpolis
- `0105-Proxy-Carry-podcasts-over-the-proxy.patch` [Proxy] Carry podcasts over the proxy
- `0106-Web-Offer-the-source-code-by-email-on-the-web-About-.patch` [Web] Offer the source code by email on the web About page
- `0107-Web-Consume-browser-safe-area-insets-inside-the-canv.patch` [Web] Consume browser safe-area insets inside the canvas
- `0108-Proxy-Parse-playlist-imports-on-proxy.patch` [Proxy] Parse playlist imports on proxy
- `0109-Metrolist-Move-foreign-library-import-to-common.patch` [Metrolist] Move foreign library import to common
- `0110-Web-Restore-backup-import-UI.patch` [Web] Restore backup import UI
- `0111-Web-Add-web-backup-file-actions.patch` [Web] Add web backup file actions
- `0112-Tests-Cover-foreign-library-import.patch` [Tests] Cover foreign library import
- `0113-Metrolist-Add-Material-Web-soft-ripple.patch` [Metrolist] Add Material Web soft ripple
- `0114-Metrolist-Add-Material-Web-focus-ring.patch` [Metrolist] Add Material Web focus ring
- `0115-Metrolist-Apply-soft-ripple-at-call-sites.patch` [Metrolist] Apply soft ripple at call sites
- `0116-Metrolist-Add-soft-ripple-overlay-helper.patch` [Metrolist] Add soft ripple overlay helper
- `0117-Metrolist-Soft-ripple-for-buttons-and-FABs.patch` [Metrolist] Soft ripple for buttons and FABs
- `0118-Metrolist-Soft-ripple-for-icon-buttons.patch` [Metrolist] Soft ripple for icon buttons
- `0119-Metrolist-Soft-ripple-for-menus.patch` [Metrolist] Soft ripple for menus
- `0120-Metrolist-Soft-ripple-for-toggle-buttons-and-chips.patch` [Metrolist] Soft ripple for toggle buttons and chips
- `0121-Metrolist-Soft-ripple-for-selection-controls.patch` [Metrolist] Soft ripple for selection controls
- `0122-Metrolist-Soft-ripple-for-cards.patch` [Metrolist] Soft ripple for cards
- `0123-Metrolist-Soft-ripple-for-list-items-and-rows.patch` [Metrolist] Soft ripple for list items and rows
- `0124-Metrolist-Soft-ripple-for-navigation.patch` [Metrolist] Soft ripple for navigation
- `0125-Metrolist-Soft-ripple-for-small-FAB.patch` [Metrolist] Soft ripple for small FAB
- `0126-Metrolist-Soft-ripple-for-selectable-menu-items.patch` [Metrolist] Soft ripple for selectable menu items
- `0127-Metrolist-Soft-ripple-for-segmented-list-items.patch` [Metrolist] Soft ripple for segmented list items
- `0128-Metrolist-Soft-ripple-for-sheets-and-snackbar.patch` [Metrolist] Soft ripple for sheets and snackbar
- `0129-Metrolist-Outward-focus-ring-for-buttons.patch` [Metrolist] Outward focus ring for buttons
- `0130-Web-Complete-playlist-pages-in-getPlaylist.patch` [Web] Complete playlist pages in getPlaylist
