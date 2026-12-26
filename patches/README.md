# Patches

The downstream patchset, as numbered `git format-patch` files.
Upstream Metrolist is pinned, not vendored: the patches apply
on top of the pinned commit recorded in the top-level
README.md, currently:

- Metrolist: 41df673395e294f00d1aa0880617cde73ece25b6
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

133 patches:

- `0001-Metrolist-Add-account-DTOs-and-session-state-surface.patch` [Metrolist] Add account DTOs and session-state surface
- `0002-Metrolist-Extract-MusicService-interface-from-reposi.patch` [Metrolist] Extract MusicService interface from repository
- `0003-Metrolist-Split-client-decorator-out-of-repository.patch` [Metrolist] Split client decorator out of repository
- `0004-Metrolist-Move-direct-implementation-to-nonWebMain.patch` [Metrolist] Move direct implementation to nonWebMain
- `0005-Metrolist-Clone-playback-stream-types-into-common-co.patch` [Metrolist] Clone playback stream types into common code
- `0006-Metrolist-Remove-transport-imports-from-common-code.patch` [Metrolist] Remove transport imports from common code
- `0007-Metrolist-Keep-upstream-common-code-off-transport-ty.patch` [Metrolist] Keep upstream common code off transport types
- `0008-Web-Add-wasmJs-target-and-proxy-contract.patch` [Web] Add wasmJs target and proxy contract
- `0009-Web-Add-proxy-client.patch` [Web] Add proxy client
- `0010-Web-Add-webMain-actuals.patch` [Web] Add webMain actuals
- `0011-Proxy-Add-proxy-server-module.patch` [Proxy] Add proxy server module
- `0012-Proxy-Extend-proxy-contract.patch` [Proxy] Extend proxy contract
- `0013-Web-Adapt-proxy-client-to-server-module.patch` [Web] Adapt proxy client to server module
- `0014-Web-Integrate-web-actuals-with-seam-expects.patch` [Web] Integrate web actuals with seam expects
- `0015-Web-Add-webApp-host-module.patch` [Web] Add webApp host module
- `0016-Proxy-Fix-proxy-serialization-and-static-hosting.patch` [Proxy] Fix proxy serialization and static hosting
- `0017-Proxy-Add-basic-rate-limiting-to-the-public-proxy.patch` [Proxy] Add basic rate limiting to the public proxy
- `0018-Proxy-Expire-idle-proxy-sessions-without-new-request.patch` [Proxy] Expire idle proxy sessions without new requests
- `0019-Web-Surface-proxy-network-failures-as-exceptions-on-.patch` [Web] Surface proxy network failures as exceptions on web
- `0020-Proxy-Carry-upstream-music-API-additions-over-the-pr.patch` [Proxy] Carry upstream music API additions over the proxy
- `0021-Proxy-Carry-podcasts-over-the-proxy.patch` [Proxy] Carry podcasts over the proxy
- `0022-Shell-Add-service-worker-and-OPFS-downloads.patch` [Shell] Add service worker and OPFS downloads
- `0023-Web-Add-sqlite-web-OPFS-database-driver.patch` [Web] Add sqlite-web OPFS database driver
- `0024-Proxy-Serve-web-distribution-from-proxy.patch` [Proxy] Serve web distribution from proxy
- `0025-Web-Configure-wasmJs-browser-distribution.patch` [Web] Configure wasmJs browser distribution
- `0026-Web-Use-proven-Os-arguments-for-production-Binaryen.patch` [Web] Use proven -Os arguments for production Binaryen
- `0027-Shell-Load-the-web-bundle-under-a-build-versioned-UR.patch` [Shell] Load the web bundle under a build-versioned URL
- `0028-Shell-Preload-the-web-bundle-and-Wasm-on-cold-start.patch` [Shell] Preload the web bundle and Wasm on cold start
- `0029-Shell-Precache-the-bundle-and-Wasm-in-the-service-wo.patch` [Shell] Precache the bundle and Wasm in the service worker
- `0030-Shell-Precache-every-asset-in-the-service-worker.patch` [Shell] Precache every asset in the service worker
- `0031-Shell-Externalize-the-web-shell-scripts.patch` [Shell] Externalize the web shell scripts
- `0032-Web-Publish-browser-network-state-on-web.patch` [Web] Publish browser network state on web
- `0033-Shell-Guard-shell-builder-and-proxy-no-CORS-artwork.patch` [Shell] Guard shell builder and proxy no-CORS artwork
- `0034-Proxy-Resolve-progressive-streams-before-SABR-in-pro.patch` [Proxy] Resolve progressive streams before SABR in proxy
- `0035-Proxy-Remove-progressive-fallback-from-proxy-playbac.patch` [Proxy] Remove progressive fallback from proxy playback
- `0036-Proxy-Split-playback-into-a-disposable-identity.patch` [Proxy] Split playback into a disposable identity
- `0037-Proxy-Accept-supplied-PO-tokens.patch` [Proxy] Accept supplied PO tokens
- `0038-Proxy-Carry-supplied-tokens-in-contract.patch` [Proxy] Carry supplied tokens in contract
- `0039-Web-Mint-PO-tokens-on-client-device.patch` [Web] Mint PO tokens on client device
- `0040-Proxy-Send-the-audio-quality-setting-to-the-proxy.patch` [Proxy] Send the audio-quality setting to the proxy
- `0041-Web-Honour-Player-settings-in-the-web-controller.patch` [Web] Honour Player settings in the web controller
- `0042-Web-Persist-and-restore-the-web-playback-queue.patch` [Web] Persist and restore the web playback queue
- `0043-Web-Re-resolve-the-web-stream-once-on-audio-error.patch` [Web] Re-resolve the web stream once on audio error
- `0044-Web-Follow-a-lone-song-with-its-radio-on-web.patch` [Web] Follow a lone song with its radio on web
- `0045-Web-Read-the-web-playback-position-from-the-audio-cl.patch` [Web] Read the web playback position from the audio clock
- `0046-Web-Complete-playlist-pages-in-getPlaylist.patch` [Web] Complete playlist pages in getPlaylist
- `0047-Web-Stop-playlist-pagination-at-the-last-page-on-web.patch` [Web] Stop playlist pagination at the last page on web
- `0048-Web-Download-complete-files-over-proxy-media-ranges.patch` [Web] Download complete files over proxy media ranges
- `0049-Web-Show-web-download-status-in-the-top-app-bar.patch` [Web] Show web download status in the top app bar
- `0050-Web-Add-Downloads-navigation.patch` [Web] Add Downloads navigation
- `0051-Web-Add-Downloads-page.patch` [Web] Add Downloads page
- `0052-Web-Add-download-queue-controls.patch` [Web] Add download queue controls
- `0053-Web-Keep-a-download-that-errors-in-playback.patch` [Web] Keep a download that errors in playback
- `0054-Web-Resolve-downloaded-deep-links-from-the-database.patch` [Web] Resolve downloaded deep links from the database
- `0055-Web-Bind-hierarchical-browser-navigation.patch` [Web] Bind hierarchical browser navigation
- `0056-Web-Sync-browser-URL-with-current-route.patch` [Web] Sync browser URL with current route
- `0057-Metrolist-Keep-bottom-navigation-clear-of-system-bar.patch` [Metrolist] Keep bottom navigation clear of system bars
- `0058-Web-Hide-bottom-navigation-while-keyboard-is-up.patch` [Web] Hide bottom navigation while keyboard is up
- `0059-Web-Keep-the-root-history-entry-on-the-tab-fragment.patch` [Web] Keep the root history entry on the tab fragment
- `0060-Web-Apply-manual-hash-edits-after-boot.patch` [Web] Apply manual hash edits after boot
- `0061-Web-Seed-the-initial-tab-from-the-URL-fragment-on-we.patch` [Web] Seed the initial tab from the URL fragment on web
- `0062-Web-Offer-PWA-install-in-the-web-app.patch` [Web] Offer PWA install in the web app
- `0063-Shell-Sync-shell-theme-and-retry-fullscreen-lyrics-p.patch` [Shell] Sync shell theme and retry fullscreen lyrics plainly
- `0064-Shell-Show-the-load-card-only-on-cold-start-and-upda.patch` [Shell] Show the load card only on cold start and update
- `0065-Web-Badge-pending-updates.patch` [Web] Badge pending updates
- `0066-Web-Add-Updates-page.patch` [Web] Add Updates page
- `0067-Shell-Track-pending-update-in-shell.patch` [Shell] Track pending update in shell
- `0068-Web-Consume-browser-safe-area-insets-inside-the-canv.patch` [Web] Consume browser safe-area insets inside the canvas
- `0069-Shell-Match-the-loading-shell-to-the-app-layout.patch` [Shell] Match the loading shell to the app layout
- `0070-Metrolist-Do-not-let-local-hydration-block-home-publ.patch` [Metrolist] Do not let local hydration block home publish
- `0071-Metrolist-Publish-local-library-and-home-before-refr.patch` [Metrolist] Publish local library and home before refresh
- `0072-Web-Add-web-file-picker.patch` [Web] Add web file picker
- `0073-Web-Wire-web-file-picker-into-host.patch` [Web] Wire web file picker into host
- `0074-Web-Add-web-settings-and-backup-pages.patch` [Web] Add web settings and backup pages
- `0075-Proxy-Parse-playlist-imports-on-proxy.patch` [Proxy] Parse playlist imports on proxy
- `0076-Metrolist-Move-foreign-library-import-to-common.patch` [Metrolist] Move foreign library import to common
- `0077-Web-Restore-backup-import-UI.patch` [Web] Restore backup import UI
- `0078-Web-Add-web-backup-file-actions.patch` [Web] Add web backup file actions
- `0079-Tests-Cover-foreign-library-import.patch` [Tests] Cover foreign library import
- `0080-Web-Add-web-font-manager.patch` [Web] Add web font manager
- `0081-Web-Bundle-Google-Sans-Flex-as-the-web-default-font.patch` [Web] Bundle Google Sans Flex as the web default font
- `0082-Web-Add-quick-font-downloads-to-the-web-Fonts-page.patch` [Web] Add quick font downloads to the web Fonts page
- `0083-Web-Keep-the-screen-awake-in-the-web-player.patch` [Web] Keep the screen awake in the web player
- `0084-Web-Add-fullscreen-lyrics-view-on-web.patch` [Web] Add fullscreen lyrics view on web
- `0085-Web-Dismiss-the-player-on-swipe-down-past-the-mini-p.patch` [Web] Dismiss the player on swipe down past the mini player
- `0086-Web-Crossfade-and-skip-silence-on-web.patch` [Web] Crossfade and skip silence on web
- `0087-Web-Checkpoint-qualified-history-while-a-song-plays-.patch` [Web] Checkpoint qualified history while a song plays on web
- `0088-Web-Gate-Discord-presence-on-web.patch` [Web] Gate Discord presence on web
- `0089-Web-Handle-Media-Session-seekto-on-web.patch` [Web] Handle Media Session seekto on web
- `0090-Web-Make-the-TV-form-factor-work-on-web.patch` [Web] Make the TV form factor work on web
- `0091-Web-Make-the-automotive-form-factor-work-on-web.patch` [Web] Make the automotive form factor work on web
- `0092-Web-Run-the-lyrics-progressive-blur-on-web.patch` [Web] Run the lyrics progressive blur on web
- `0093-Metrolist-Keep-regular-lyrics-spacing-in-tall-landsc.patch` [Metrolist] Keep regular lyrics spacing in tall landscape windows
- `0094-Web-Extract-artwork-seed-colours-on-web.patch` [Web] Extract artwork seed colours on web
- `0095-Metrolist-Key-settings-root-groups-by-page-not-title.patch` [Metrolist] Key settings root groups by page, not title
- `0096-Web-Add-form-factor-override-to-Appearance.patch` [Web] Add form factor override to Appearance
- `0097-Web-Gate-unsupported-capabilities-in-the-UI.patch` [Web] Gate unsupported capabilities in the UI
- `0098-Web-Add-web-diagnostics-log.patch` [Web] Add web diagnostics log
- `0099-Web-Apply-density-and-app-language-on-web.patch` [Web] Apply density and app language on web
- `0100-Web-Gate-crash-reporting-and-honour-diagnostic-loggi.patch` [Web] Gate crash reporting and honour diagnostic logging
- `0101-Shell-Check-for-updates-via-version.txt-build-hash.patch` [Shell] Check for updates via version.txt build hash
- `0102-Shell-Canonicalize-base-URL-on-yuri.foundation.patch` [Shell] Canonicalize base URL on yuri.foundation
- `0103-Brand-Label-the-web-About-page-WEB-Release.patch` [Brand] Label the web About page WEB Release
- `0104-Brand-Rebrand-locale-strings-to-neonpolis.patch` [Brand] Rebrand locale strings to neonpolis
- `0105-Brand-Rebrand-shell-and-domains-to-neonpolis.patch` [Brand] Rebrand shell and domains to neonpolis
- `0106-Web-Offer-the-source-code-by-email-on-the-web-About-.patch` [Web] Offer the source code by email on the web About page
- `0107-Metrolist-Add-Material-Web-soft-ripple.patch` [Metrolist] Add Material Web soft ripple
- `0108-Metrolist-Add-Material-Web-focus-ring.patch` [Metrolist] Add Material Web focus ring
- `0109-Metrolist-Apply-soft-ripple-at-call-sites.patch` [Metrolist] Apply soft ripple at call sites
- `0110-Metrolist-Add-soft-ripple-overlay-helper.patch` [Metrolist] Add soft ripple overlay helper
- `0111-Metrolist-Soft-ripple-for-buttons-and-FABs.patch` [Metrolist] Soft ripple for buttons and FABs
- `0112-Metrolist-Soft-ripple-for-icon-buttons.patch` [Metrolist] Soft ripple for icon buttons
- `0113-Metrolist-Soft-ripple-for-menus.patch` [Metrolist] Soft ripple for menus
- `0114-Metrolist-Soft-ripple-for-toggle-buttons-and-chips.patch` [Metrolist] Soft ripple for toggle buttons and chips
- `0115-Metrolist-Soft-ripple-for-selection-controls.patch` [Metrolist] Soft ripple for selection controls
- `0116-Metrolist-Soft-ripple-for-cards.patch` [Metrolist] Soft ripple for cards
- `0117-Metrolist-Soft-ripple-for-list-items-and-rows.patch` [Metrolist] Soft ripple for list items and rows
- `0118-Metrolist-Soft-ripple-for-navigation.patch` [Metrolist] Soft ripple for navigation
- `0119-Metrolist-Soft-ripple-for-small-FAB.patch` [Metrolist] Soft ripple for small FAB
- `0120-Metrolist-Soft-ripple-for-selectable-menu-items.patch` [Metrolist] Soft ripple for selectable menu items
- `0121-Metrolist-Soft-ripple-for-segmented-list-items.patch` [Metrolist] Soft ripple for segmented list items
- `0122-Metrolist-Soft-ripple-for-sheets-and-snackbar.patch` [Metrolist] Soft ripple for sheets and snackbar
- `0123-Metrolist-Outward-focus-ring-for-buttons.patch` [Metrolist] Outward focus ring for buttons
- `0124-Metrolist-Log-home-load-failures-with-their-exceptio.patch` [Metrolist] Log home load failures with their exception
- `0125-Web-Fix-contributor-avatars-and-URL-safe-base64-deco.patch` [Web] Fix contributor avatars and URL-safe base64 decode
- `0126-Metrolist-List-a-picker-created-playlist-before-its-.patch` [Metrolist] List a picker-created playlist before its flow emits
- `0127-Web-Stop-AI-label-checks-against-an-older-proxy-on-w.patch` [Web] Stop AI-label checks against an older proxy on web
- `0128-Web-Record-playlist-origin-in-web-history-events.patch` [Web] Record playlist origin in web history events
- `0129-Web-Refresh-the-AI-artist-blocklist-at-web-startup.patch` [Web] Refresh the AI artist blocklist at web startup
- `0130-Metrolist-Show-playlist-search-no-results-once-pagin.patch` [Metrolist] Show playlist search no-results once paging ends
- `0131-Metrolist-Fix-upstream-Kotlin-warnings.patch` [Metrolist] Fix upstream Kotlin warnings
- `0132-Shell-Overlay-keyboard-and-lock-root-touch-acti.patch` [Shell] Overlay keyboard and lock root touch-action
- `0133-Metrolist-Clip-soft-ripple-to-component-shape.patch` [Metrolist] Clip soft ripple to component shape
