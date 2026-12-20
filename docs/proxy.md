# Proxy operator notes

The proxy is the server module in the composed tree (`proxy/`),
built from the patch series. It serves the typed API the web
client calls, media ranges for playback and downloads, and
artwork. Playback attestation tokens minted on the client
device are accepted first, with server minting as fallback
until real-device minting is confirmed.

Configuration is by environment variable:

- `HOST`, `PORT`: bind address, default `0.0.0.0:8080`.
- `PROXY_MEDIA_SECRET`: signing secret for media URLs.
  Set a long random value, keep it out of the repository.
- `WEB_ROOT`: static web distribution directory, default `web`.
- `PROXY_IDENTITY_MAX_AGE_HOURS`: attestation identity reuse.
- `PROXY_ATTESTATION_PARALLELISM`,
  `PROXY_ATTESTATION_MAX_CONCURRENT`: server minting bounds.
- `PROXY_CHROMIUM_PATH`, `PROXY_NODE_PATH`: server minting
  runtime locations, when the fallback is enabled.

Run it behind HTTPS, rate-limit the public endpoints, and
treat session and media URLs as credentials. Deployment
topology is the operator's choice and is not documented here.
