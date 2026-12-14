#!/usr/bin/env bash
# Assemble Pages output from a built web distribution and deploy it.
# Usage: DIST_SRC=/path/to/webApp/dist ./deploy.sh [--dry-run]
set -euo pipefail
cd "$(dirname "$0")"
: "${DIST_SRC:?set DIST_SRC to the built static distribution directory}"
rm -rf dist && mkdir dist
cp -r "$DIST_SRC"/. dist/
cp static/_headers static/_routes.json static/404.html dist/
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

# Inject real load totals for the initial-load card.
python3 - <<'PYEOF'
import os,pathlib
files=[p for p in pathlib.Path('dist').rglob('*') if p.is_file()]
total=sum(p.stat().st_size for p in files)
idx=pathlib.Path('dist/index.html');s=idx.read_text()
s=s.replace('</head>',
 '<script>window.__LOAD_TOTALS__={files:%d,bytes:%d};</script></head>'%(len(files),total),1)
idx.write_text(s)
PYEOF
echo "Assembled dist/: $(find dist -type f | wc -l) files, $(du -sh dist | cut -f1)"
if [ "${1:-}" = "--dry-run" ]; then echo "Dry run: not deploying."; exit 0; fi
npx --yes wrangler@4 pages deploy dist --project-name metrolist-web
# Anti-regression gate: Wasm MIME, module validity, missing
# asset 404, fresh-profile boot. A failed gate fails the deploy.
node verify.mjs "${VERIFY_BASE:-https://metrolist-web.pages.dev}" dist
