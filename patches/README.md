# Patches

The downstream patchset, as numbered `git format-patch` files.
Upstream Metrolist is pinned, not vendored: the patches apply
on top of the pinned commit recorded in the top-level
README.md, currently:

- Metrolist: 37b42e293d8c0d0b697ca0c9ff589d97c93f9269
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
- `0027-Web-Publish-browser-network-state-on-web.patch` [Web] Publish browser network state on web
- `0028-Proxy-Resolve-progressive-streams-before-SABR-in-pro.patch` [Proxy] Resolve progressive streams before SABR in proxy
- `0029-Proxy-Remove-progressive-fallback-from-proxy-playbac.patch` [Proxy] Remove progressive fallback from proxy playback
- `0030-Proxy-Split-playback-into-a-disposable-identity.patch` [Proxy] Split playback into a disposable identity
- `0031-Proxy-Accept-supplied-PO-tokens.patch` [Proxy] Accept supplied PO tokens
- `0032-Proxy-Carry-supplied-tokens-in-contract.patch` [Proxy] Carry supplied tokens in contract
- `0033-Web-Mint-PO-tokens-on-client-device.patch` [Web] Mint PO tokens on client device
- `0034-Proxy-Send-the-audio-quality-setting-to-the-proxy.patch` [Proxy] Send the audio-quality setting to the proxy
- `0035-Web-Honour-Player-settings-in-the-web-controller.patch` [Web] Honour Player settings in the web controller
- `0036-Web-Persist-and-restore-the-web-playback-queue.patch` [Web] Persist and restore the web playback queue
- `0037-Web-Re-resolve-the-web-stream-once-on-audio-error.patch` [Web] Re-resolve the web stream once on audio error
- `0038-Web-Follow-a-lone-song-with-its-radio-on-web.patch` [Web] Follow a lone song with its radio on web
- `0039-Web-Read-the-web-playback-position-from-the-audio-cl.patch` [Web] Read the web playback position from the audio clock
- `0040-Web-Complete-playlist-pages-in-getPlaylist.patch` [Web] Complete playlist pages in getPlaylist
- `0041-Web-Stop-playlist-pagination-at-the-last-page-on-web.patch` [Web] Stop playlist pagination at the last page on web
- `0042-Web-Download-complete-files-over-proxy-media-ranges.patch` [Web] Download complete files over proxy media ranges
- `0043-Web-Show-web-download-status-in-the-top-app-bar.patch` [Web] Show web download status in the top app bar
- `0044-Web-Add-Downloads-navigation.patch` [Web] Add Downloads navigation
- `0045-Web-Add-Downloads-page.patch` [Web] Add Downloads page
- `0046-Web-Add-download-queue-controls.patch` [Web] Add download queue controls
- `0047-Web-Keep-a-download-that-errors-in-playback.patch` [Web] Keep a download that errors in playback
- `0048-Web-Resolve-downloaded-deep-links-from-the-database.patch` [Web] Resolve downloaded deep links from the database
- `0049-Web-Bind-hierarchical-browser-navigation.patch` [Web] Bind hierarchical browser navigation
- `0050-Web-Sync-browser-URL-with-current-route.patch` [Web] Sync browser URL with current route
- `0051-Metrolist-Keep-bottom-navigation-clear-of-system-bar.patch` [Metrolist] Keep bottom navigation clear of system bars
- `0052-Web-Hide-bottom-navigation-while-keyboard-is-up.patch` [Web] Hide bottom navigation while keyboard is up
- `0053-Web-Keep-the-root-history-entry-on-the-tab-fragment.patch` [Web] Keep the root history entry on the tab fragment
- `0054-Web-Apply-manual-hash-edits-after-boot.patch` [Web] Apply manual hash edits after boot
- `0055-Web-Seed-the-initial-tab-from-the-URL-fragment-on-we.patch` [Web] Seed the initial tab from the URL fragment on web
- `0056-Web-Offer-PWA-install-in-the-web-app.patch` [Web] Offer PWA install in the web app
- `0057-Shell-Sync-shell-theme-and-retry-fullscreen-lyrics-p.patch` [Shell] Sync shell theme and retry fullscreen lyrics plainly
- `0058-Web-Badge-pending-updates.patch` [Web] Badge pending updates
- `0059-Web-Add-Updates-page.patch` [Web] Add Updates page
- `0060-Web-Consume-browser-safe-area-insets-inside-the-canv.patch` [Web] Consume browser safe-area insets inside the canvas
- `0061-Metrolist-Do-not-let-local-hydration-block-home-publ.patch` [Metrolist] Do not let local hydration block home publish
- `0062-Metrolist-Publish-local-library-and-home-before-refr.patch` [Metrolist] Publish local library and home before refresh
- `0063-Web-Add-web-file-picker.patch` [Web] Add web file picker
- `0064-Web-Wire-web-file-picker-into-host.patch` [Web] Wire web file picker into host
- `0065-Web-Add-web-settings-and-backup-pages.patch` [Web] Add web settings and backup pages
- `0066-Proxy-Parse-playlist-imports-on-proxy.patch` [Proxy] Parse playlist imports on proxy
- `0067-Metrolist-Move-foreign-library-import-to-common.patch` [Metrolist] Move foreign library import to common
- `0068-Web-Restore-backup-import-UI.patch` [Web] Restore backup import UI
- `0069-Web-Add-web-backup-file-actions.patch` [Web] Add web backup file actions
- `0070-Tests-Cover-foreign-library-import.patch` [Tests] Cover foreign library import
- `0071-Web-Add-web-font-manager.patch` [Web] Add web font manager
- `0072-Web-Bundle-Google-Sans-Flex-as-the-web-default-font.patch` [Web] Bundle Google Sans Flex as the web default font
- `0073-Web-Add-quick-font-downloads-to-the-web-Fonts-page.patch` [Web] Add quick font downloads to the web Fonts page
- `0074-Web-Keep-the-screen-awake-in-the-web-player.patch` [Web] Keep the screen awake in the web player
- `0075-Web-Add-fullscreen-lyrics-view-on-web.patch` [Web] Add fullscreen lyrics view on web
- `0076-Web-Dismiss-the-player-on-swipe-down-past-the-mini-p.patch` [Web] Dismiss the player on swipe down past the mini player
- `0077-Web-Crossfade-and-skip-silence-on-web.patch` [Web] Crossfade and skip silence on web
- `0078-Web-Checkpoint-qualified-history-while-a-song-plays-.patch` [Web] Checkpoint qualified history while a song plays on web
- `0079-Web-Gate-Discord-presence-on-web.patch` [Web] Gate Discord presence on web
- `0080-Web-Handle-Media-Session-seekto-on-web.patch` [Web] Handle Media Session seekto on web
- `0081-Web-Make-the-TV-form-factor-work-on-web.patch` [Web] Make the TV form factor work on web
- `0082-Web-Make-the-automotive-form-factor-work-on-web.patch` [Web] Make the automotive form factor work on web
- `0083-Web-Run-the-lyrics-progressive-blur-on-web.patch` [Web] Run the lyrics progressive blur on web
- `0084-Metrolist-Keep-regular-lyrics-spacing-in-tall-landsc.patch` [Metrolist] Keep regular lyrics spacing in tall landscape windows
- `0085-Web-Extract-artwork-seed-colours-on-web.patch` [Web] Extract artwork seed colours on web
- `0086-Metrolist-Key-settings-root-groups-by-page-not-title.patch` [Metrolist] Key settings root groups by page, not title
- `0087-Web-Add-form-factor-override-to-Appearance.patch` [Web] Add form factor override to Appearance
- `0088-Web-Cross-link-desktop-UI-into-webApp.patch` [Web] Cross-link desktop UI into webApp
- `0089-Web-Route-desktop-form-factor-to-desktop-UI.patch` [Web] Route desktop form factor to desktop UI
- `0090-Shell-Add-Window-Controls-Overlay-title-bar.patch` [Shell] Add Window Controls Overlay title bar
- `0091-Web-Gate-unsupported-capabilities-in-the-UI.patch` [Web] Gate unsupported capabilities in the UI
- `0092-Web-Add-web-diagnostics-log.patch` [Web] Add web diagnostics log
- `0093-Web-Apply-density-and-app-language-on-web.patch` [Web] Apply density and app language on web
- `0094-Web-Gate-crash-reporting-and-honour-diagnostic-loggi.patch` [Web] Gate crash reporting and honour diagnostic logging
- `0095-Shell-Check-for-updates-via-version.txt-build-hash.patch` [Shell] Check for updates via version.txt build hash
- `0096-Brand-Label-the-web-About-page-WEB-Release.patch` [Brand] Label the web About page WEB Release
- `0097-Brand-Rebrand-locale-strings-to-neonpolis.patch` [Brand] Rebrand locale strings to neonpolis
- `0098-Brand-Rebrand-shell-and-domains-to-neonpolis.patch` [Brand] Rebrand shell and domains to neonpolis
- `0099-Web-Offer-the-source-code-by-email-on-the-web-About-.patch` [Web] Offer the source code by email on the web About page
- `0100-Metrolist-Add-Material-Web-soft-ripple.patch` [Metrolist] Add Material Web soft ripple
- `0101-Metrolist-Add-Material-Web-focus-ring.patch` [Metrolist] Add Material Web focus ring
- `0102-Metrolist-Apply-soft-ripple-at-call-sites.patch` [Metrolist] Apply soft ripple at call sites
- `0103-Metrolist-Soft-ripple-for-segmented-list-items.patch` [Metrolist] Soft ripple for segmented list items
- `0104-Metrolist-Log-home-load-failures-with-their-exceptio.patch` [Metrolist] Log home load failures with their exception
- `0105-Web-Fix-contributor-avatars-and-URL-safe-base64.patch` [Web] Fix contributor avatars and URL-safe base64
- `0106-Metrolist-List-a-picker-created-playlist-before-its-.patch` [Metrolist] List a picker-created playlist before its flow emits
- `0107-Web-Stop-AI-label-checks-against-an-older-proxy-on-w.patch` [Web] Stop AI-label checks against an older proxy on web
- `0108-Web-Record-playlist-origin-in-web-history-events.patch` [Web] Record playlist origin in web history events
- `0109-Web-Refresh-the-AI-artist-blocklist-at-web-startup.patch` [Web] Refresh the AI artist blocklist at web startup
- `0110-Metrolist-Show-playlist-search-no-results-once-pagin.patch` [Metrolist] Show playlist search no-results once paging ends
- `0111-Metrolist-Clip-soft-ripple-to-component-shape.patch` [Metrolist] Clip soft ripple to component shape
- `0112-Metrolist-Fix-library-layout-animation.patch` [Metrolist] Fix library layout animation
- `0113-Proxy-Read-Last.fm-through-the-proxy-on-web.patch` [Proxy] Read Last.fm through the proxy on web
- `0114-Web-Guard-against-soft-lock-with-an-error-card.patch` [Web] Guard against soft-lock with an error card
- `0115-Web-Add-a-privacy-policy-section-under-About.patch` [Web] Add a privacy policy section under About
- `0116-Proxy-Cap-stored-state-retention-at-a-configurable-m.patch` [Proxy] Cap stored-state retention at a configurable max
- `0117-Web-Hand-the-shell-seed-colour-to-the-app.patch` [Web] Hand the shell seed colour to the app
