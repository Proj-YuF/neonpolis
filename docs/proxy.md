# Proxy operator notes

The proxy is the server module in the composed tree (`proxy/`),
built from the patch series. It serves the typed API the web
client calls, media ranges for playback and downloads, and
artwork. Playback attestation tokens are minted on the
client device and supplied with the player request; the
proxy never mints tokens and carries no browser.

Configuration is by environment variable:

- `HOST`, `PORT`: bind address, default `0.0.0.0:8080`.
- `PROXY_MEDIA_SECRET`: signing secret for media URLs.
  Set a long random value, keep it out of the repository.
- `WEB_ROOT`: static web distribution directory, default `web`.

Run it behind HTTPS, rate-limit the public endpoints, and
treat session and media URLs as credentials. Deployment
topology is the operator's choice and is not documented here.
