# Metrolist Web

A downstream patchset that makes Metrolist run on the web as a progressive
web app. Metrolist upstream does not want a web client, so this lives
downstream permanently.

## Status

- Design is complete. See DESIGN.md.
- Verification spikes are complete. See spikes/.
- The patchset itself has not started.
- Nothing is deployed.

## Start here

- Read DESIGN.md first. It records every ruling and why.
- Read READING-NOTES.md for the platform guidance behind the design.
- Read the spike reports for what was proven and what was not.

## Upstream pins

These are recorded, not vendored. Clone them separately.

- Metrolist: 1206383aabd3aa85821f129055bd53357512efb3
  https://github.com/MetrolistGroup/Metrolist
- InnerTubeX: 96a4731632ef132eee52c8bdfd028c2dd62e194a
  https://github.com/MetrolistGroup/innertubex
- navigation3-browser: b01dcde8552b731e515ad6c3330c9405fec10439
  https://github.com/terrakok/navigation3-browser

## Layout

- DESIGN.md. The design record.
- READING-NOTES.md. Platform guidance notes.
- spikes/. Throwaway verification test builds, one folder each.
  - 01-dependency-wasm-audit. Which libraries publish a Wasm variant.
  - 02-wasm-compile. How far the shared code compiles for web.
  - 03-navigation3-history. Browser Back behaviour.
  - 04-room-sqlite-web. Browser database proof.
  - 05-sw-opfs-range. Offline download seeking in Chromium.
  - 05b-sw-opfs-range-webkit. The same suite in WebKit.
  - 06-proxy-proof. Logged-out server fetch and stream proof.
  - 07-ios-background-audio. iPhone test, prepared, not yet run.

## Contributing

See AGENTS.md. In short:

- Gerrit-style commits with a generated Change-Id.
- Every commit carries an Assisted-By trailer naming the assisting
  company: Assisted-By: Meta

## Licensing

See NOTICE.md. In short:

- Muse Spark's work is not copyrightable and is dedicated to the
  public domain under CC0-1.0.
- Patches that modify Metrolist contain GPL-3.0 material.
- The combined patched work is GPL-3.0.
- Upstream projects remain under their own licenses.
