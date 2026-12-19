// Header and origin contracts for device minting. The
// relaxed CSP must exist only on the mint origin, the app
// origin must frame only the mint origin, and the origins
// named in the minter, its headers, and the app headers
// must agree, or minting silently falls back forever.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const repo = dirname(dirname(root));

const mintHeaders = await readFile(join(root, 'static/_headers'), 'utf8');
const mintEntry = await readFile(join(root, 'src/mint-entry.js'), 'utf8');
const appHeaders = await readFile(
  join(repo, 'deploy/cloudflare-pages/static/_headers'),
  'utf8',
);

const APP_ORIGIN = 'https://neonpolis.yuri.foundation';
const MINT_ORIGIN = 'https://neonpolis-po.yuri.foundation';

test('mint CSP relaxes script-src only for BotGuard', () => {
  assert.match(
    mintHeaders,
    /script-src 'self' 'unsafe-eval' https:\/\/www\.gstatic\.com;/,
  );
  assert.match(mintHeaders, /default-src 'none';/);
  assert.ok(
    mintHeaders.includes(`frame-ancestors ${APP_ORIGIN};`),
    'mint frame-ancestors must pin the app origin',
  );
  assert.match(mintHeaders, /Cross-Origin-Embedder-Policy: require-corp/);
  assert.match(mintHeaders, /Cross-Origin-Resource-Policy: same-site/);
  assert.match(mintHeaders, /Cache-Control: no-store/);
});

test('app CSP keeps strict script-src and frames only mint', () => {
  assert.ok(
    appHeaders.includes("script-src 'self' 'wasm-unsafe-eval';"),
    'app script-src must stay strict',
  );
  assert.ok(
    !/script-src[^;]*'unsafe-eval'/.test(appHeaders),
    'app script-src must not gain unsafe-eval',
  );
  assert.ok(
    appHeaders.includes(`frame-src ${MINT_ORIGIN};`),
    'app frame-src must name exactly the mint origin',
  );
});

test('minter drives only from the app origin', () => {
  assert.ok(mintEntry.includes(`const APP_ORIGIN = '${APP_ORIGIN}';`));
  assert.match(mintEntry, /event\.origin !== APP_ORIGIN/);
  assert.match(mintEntry, /event\.source !== window\.parent/);
  assert.ok(
    !mintEntry.includes("postMessage(\n  { type: 'neonpolis-mint-ready'") ||
      mintEntry.includes('APP_ORIGIN,\n);'),
    'ready message must target the app origin, not *',
  );
  assert.ok(!mintEntry.includes("'*'"), 'no wildcard postMessage target');
  assert.ok(!mintEntry.includes('console.'), 'minter must not log tokens');
});
