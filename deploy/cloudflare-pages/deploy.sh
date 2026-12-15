#!/usr/bin/env bash
# Assemble Pages output from a built web distribution and deploy it.
# Usage: DIST_SRC=/path/to/webApp/dist ./deploy.sh [--dry-run]
set -euo pipefail
cd "$(dirname "$0")"
# One deployment at a time. Concurrent deploys race on dist/
# assembly and overwrite each other on Pages, regressing and
# re-forwarding fixes unpredictably. Every agent deploys
# through this script, so the lock lives here: flock queues
# waiters in arrival order and the kernel releases the lock
# if a holder dies, so a crashed deploy cannot wedge the
# queue. The wait is bounded; on timeout the deploy aborts
# instead of proceeding unlocked.
DEPLOY_LOCK="${DEPLOY_LOCK:-$HOME/.metrolist-web-deploy.lock}"
DEPLOY_LOCK_TIMEOUT="${DEPLOY_LOCK_TIMEOUT:-1800}"
exec 9>"$DEPLOY_LOCK"
if ! flock -n 9; then
  echo "Another deploy holds $DEPLOY_LOCK; queueing" \
    "(timeout ${DEPLOY_LOCK_TIMEOUT}s)..." >&2
  if ! flock -w "$DEPLOY_LOCK_TIMEOUT" 9; then
    echo "Timed out waiting for the deploy lock; aborting." >&2
    exit 1
  fi
fi
echo "Deploy lock acquired (pid $$)." >&2
: "${DIST_SRC:?set DIST_SRC to the built static distribution directory}"
rm -rf dist && mkdir dist
cp -r "$DIST_SRC"/. dist/
cp static/_headers static/_routes.json static/404.html dist/
# Production bundle only: script-src carries no
# 'unsafe-eval', and the development distribution is a
# webpack eval-devtool bundle that does not boot without
# it. Refuse it at assembly, before wasm-opt or upload,
# instead of letting the post-deploy gate find a dead
# shell live. Build :webApp:wasmJsBrowserDistribution,
# not the development executable.
if grep -q 'eval-source-map' dist/metrolist.js; then
  echo "metrolist.js is a webpack eval-devtool" \
    "development bundle; deploy the production" \
    "distribution (script-src has no unsafe-eval)" >&2
  exit 1
fi
# Pages rejects files over 25 MiB; the development Wasm bundle is
# larger. Optimize oversized Wasm with Binaryen, enabling only the
# features the Kotlin/Wasm module uses. Enabling all features
# rewrites the module into a form V8 rejects. In particular, do
# not enable custom-descriptors: wasm-opt then emits exact heap
# types, which browsers reject without a flag, even though the
# input module does not need them. Tail-call and extended-const
# are likewise left off; the input does not use them.
for wasm in dist/*.wasm; do
  size=$(stat -c%s "$wasm")
  if [ "$size" -gt 26214400 ]; then
    : "${WASM_OPT:?set WASM_OPT to a wasm-opt binary}"
    "$WASM_OPT" --enable-gc --enable-reference-types \
      --enable-multivalue --enable-bulk-memory \
      --enable-exception-handling \
      --enable-nontrapping-float-to-int --enable-sign-ext \
      --enable-mutable-globals \
      -Os --strip-debug --strip-producers \
      "$wasm" -o "$wasm.opt"
    mv "$wasm.opt" "$wasm"
  fi
done

# Stamp the build hash into /version.txt, shell-head.js,
# and sw.js, stamp the build-versioned script URLs in
# index.html, and stamp load totals for the initial-load
# card into shell-head.js. The shell scripts and style
# sheet are external files (patches 0109, 0110), so no
# stamp ever injects inline script or style into the
# shell.
# The hash covers every assembled file except version.txt
# itself, computed before stamping, so identical content
# deploys under an identical hash. Clients fetch
# /version.txt no-store and prompt when it differs from the
# hash baked into their shell.
#
# Locale payload: composeResources ships one .cvr per
# locale (61 files, about 6.0 MB raw in the 2026-12-14
# audit), but Compose fetches only the active locale's
# file plus the base values fallback, and the service
# worker precaches no locale files. The other locales
# must stay in dist: the in-app language picker offers
# every bundled tag, and a missing .cvr is a 404, not a
# fallback. So subsetting dist would break languages;
# what was wrong was the load card counting every locale,
# screenshot, and license file as initial load. Totals
# below count the initial-load estimate instead: shell,
# bundle, sqlite, drawables, and base + en strings.
python3 - <<'PYEOF'
import hashlib,pathlib,re,sys
dist=pathlib.Path('dist')
files=sorted(p for p in dist.rglob('*') if p.is_file())
res=dist/'composeResources/com.metrolist.shared.generated.resources'
for needed in ('values/strings.commonMain.cvr',
               'values-en/strings.commonMain.cvr'):
    if not (res/needed).is_file():
        sys.exit(f'missing locale fallback file: {needed}')
locales=[p for p in files if '/values-' in p.as_posix()
         and p.suffix=='.cvr']
print('Locale .cvr files: %d, %d bytes (active locale '
      'only is fetched)'%(len(locales),
      sum(p.stat().st_size for p in locales)))
h=hashlib.sha256()
for p in files:
    rel=p.relative_to(dist).as_posix()
    if rel=='version.txt': continue
    h.update(rel.encode());h.update(b'\0');h.update(p.read_bytes());h.update(b'\0')
build=h.hexdigest()[:16]
(dist/'version.txt').write_text(build+'\n')
idx=dist/'index.html';s=idx.read_text()
if '<script>' in s:
    sys.exit('index.html carries an inline script; shell '
             'scripts are external (patch 0109) so script-src '
             'needs no unsafe-inline')
if '<style' in s or re.search(r'\sstyle\s*=', s):
    sys.exit('index.html carries inline style; the shell '
             'style sheet is external (patch 0110) so '
             'style-src needs no unsafe-inline')
# Stamp the script and style sheet URLs with the build
# hash (patch 0065, extended to the shell scripts in
# patch 0109 and the shell style sheet in patch 0110).
# The plain
# metrolist.js URL has been served stale and immutable
# from shared edge caches across builds, which pairs this
# shell with a previous build's bundle and its deleted
# Wasm; a stale shell-head.js likewise pairs it with a
# previous build's hash and load totals, and a stale
# shell.css styles it with a previous build's skeleton.
# Fail assembly if
# a placeholder is gone: shipping a plain stable URL
# reopens that trap silently.
s,n=re.subn(r'(src|href)="(shell-head|shell|metrolist)'
            r'\.js\?__v=[^"]*"',
            r'\1="\2.js?__v=%s"'%build,s)
if n!=5:
    sys.exit('index.html does not carry exactly the shell '
             'and bundle scripts and their head preloads '
             '(patches 0090, 0109) to stamp; refusing to '
             'ship a plain stable URL or a preload that '
             'misses the script it warms')
s,n=re.subn(r'href="shell\.css\?__v=[^"]*"',
            'href="shell.css?__v=%s"'%build,s)
if n!=1:
    sys.exit('index.html does not carry exactly one shell '
             'style sheet link (patch 0110) to stamp; '
             'refusing to ship a plain stable URL')
# Stamp one Wasm preload per hashed module in dist, largest
# first (patch 0090): the modules are otherwise discovered
# only once the bundle script runs, serialising the largest
# cold-start downloads behind it. No crossorigin attribute:
# both instantiateStreaming fetches use same-origin
# credentials, and an anonymous preload would not match
# them and would download each module a second time.
wasms=sorted(dist.glob('*.wasm'),
             key=lambda p:-p.stat().st_size)
if not wasms:
    sys.exit('dist has no Wasm module to preload')
preloads='\n'.join(
    '<link rel="preload" href="%s" as="fetch" '
    'type="application/wasm" fetchpriority="high">'%w.name
    for w in wasms)
placeholder='<!-- Deploy stamps Wasm preloads here. -->'
if s.count(placeholder)!=1:
    sys.exit('index.html has no Wasm preload placeholder '
             '(patch 0090); refusing to ship serial Wasm '
             'discovery')
s=s.replace(placeholder,preloads,1)
print('Wasm preloads:',', '.join(
    '%s (%d bytes)'%(w.name,w.stat().st_size)
    for w in wasms))
files=sorted(p for p in dist.rglob('*') if p.is_file())
def initial_load(p):
    rel=p.relative_to(dist).as_posix()
    if rel.startswith('screenshots/'): return False
    if '/files/' in rel: return False
    if '/values-' in rel:
        return rel.endswith('/values-en/strings.commonMain.cvr')
    return True
initial=[p for p in files if initial_load(p)]
total=sum(p.stat().st_size for p in initial)
print('Initial-load estimate: %d of %d files, %d of %d '
      'bytes'%(len(initial),len(files),total,
      sum(p.stat().st_size for p in files)))
if 'rel="canonical"' not in s:
    s=s.replace('</head>','<link rel="canonical" href="https://metrolist-web.yuri.foundation/">\n<meta property="og:url" content="https://metrolist-web.yuri.foundation/">\n</head>',1)
idx.write_text(s)
# Stamp the build hash and load totals into shell-head.js,
# the synchronous head script that replaced the inline
# hash and totals scripts (patch 0109). Fail assembly
# without either placeholder: an unstamped "dev" hash
# disables the update check, and null totals degrade the
# load card to observed-so-far counts, both silently.
head=dist/'shell-head.js'
if not head.is_file():
    sys.exit('dist has no shell-head.js to stamp '
             '(patch 0109)')
s=head.read_text()
s,n=re.subn(r'window\.__BUILD_HASH__="[^"]*"',
            'window.__BUILD_HASH__="%s"'%build,s,count=1)
if n!=1:
    sys.exit('shell-head.js has no __BUILD_HASH__ to stamp')
totals='window.__LOAD_TOTALS__={files:%d,bytes:%d};'%(len(initial),total)
s,n=re.subn(r'window\.__LOAD_TOTALS__=(?:null|\{[^}]*\});',
            totals,s,count=1)
if n!=1:
    sys.exit('shell-head.js has no __LOAD_TOTALS__ to stamp')
head.write_text(s)
sw=dist/'sw.js';s=sw.read_text()
s,n=re.subn(r'const BUILD_HASH = "[^"]*"',
         'const BUILD_HASH = "%s"'%build,s,count=1)
if n!=1:
    sys.exit('sw.js has no BUILD_HASH to stamp')
# Stamp the shell/bundle/Wasm precache list (patch 0095,
# shell scripts added in patch 0109, shell style sheet
# in patch 0110): the worker
# precaches these at install, so a waiting update has
# already downloaded the whole next build in the
# background and a repeat visit survives HTTP-cache
# eviction. The shell and bundle entries are their
# build-versioned URLs, the exact URLs the shell loads;
# Wasm entries are plain hashed paths, every module in
# dist including the sqlite worker module, largest
# first. Fail assembly without the placeholder or a
# script: shipping an empty list silently reopens
# foreground update downloads and eviction
# re-downloads, and a shell script or style sheet
# missing from the precache pairs an offline shell with
# no head script or no skeleton styling.
for script in ('shell-head.js','shell.js','shell.css',
               'metrolist.js'):
    if not (dist/script).is_file():
        sys.exit('dist has no %s to precache'%script)
all_wasms=sorted(dist.rglob('*.wasm'),
                 key=lambda p:-p.stat().st_size)
entries=['"/shell-head.js?__v=%s"'%build,
         '"/shell.js?__v=%s"'%build,
         '"/shell.css?__v=%s"'%build,
         '"/metrolist.js?__v=%s"'%build]+[
    '"/%s"'%w.relative_to(dist).as_posix() for w in all_wasms]
placeholder='  // Deploy stamps shell/bundle/Wasm precache URLs here.'
if s.count(placeholder)!=1:
    sys.exit('sw.js has no bundle precache placeholder '
             '(patch 0095); refusing to ship an update '
             'that downloads in the foreground')
s=s.replace(placeholder,
            ',\n'.join('  '+e for e in entries)+',',1)
print('Bundle precache:',', '.join(entries))
sw.write_text(s)
print('Build hash:',build)
PYEOF
echo "Assembled dist/: $(find dist -type f | wc -l) files, $(du -sh dist | cut -f1)"
if [ "${1:-}" = "--dry-run" ]; then echo "Dry run: not deploying."; exit 0; fi
npx --yes wrangler@4 pages deploy dist --project-name metrolist-web --branch main
# Anti-regression gate: Wasm MIME, module validity, missing
# asset 404, fresh-profile boot. A failed gate fails the deploy.
node verify.mjs "${VERIFY_BASE:-https://metrolist-web.yuri.foundation}" dist
