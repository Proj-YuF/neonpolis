// Build the mint origin distribution: bundle the minter
// (bgutils-js inlined, no runtime module fetches) and copy
// the static shell and headers beside it. Output is dist/,
// a plain static site for its own Cloudflare Pages project
// on the mint subdomain. Nothing here deploys.
import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const dist = join(root, 'dist');

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });
await build({
  entryPoints: [join(root, 'src/mint-entry.js')],
  outfile: join(dist, 'mint.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['es2022'],
  minify: true,
  // The bundle is served no-store and rebuilt per deploy;
  // a sourcemap would only ship source to every visitor.
  sourcemap: false,
  legalComments: 'inline',
});
await cp(join(root, 'static/index.html'), join(dist, 'index.html'));
await cp(join(root, 'static/_headers'), join(dist, '_headers'));
console.log('mint dist built at', dist);
