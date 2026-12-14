#!/usr/bin/env bash
# Assemble Pages output from a built web distribution and deploy it.
# Usage: DIST_SRC=/path/to/webApp/dist ./deploy.sh [--dry-run]
set -euo pipefail
cd "$(dirname "$0")"
: "${DIST_SRC:?set DIST_SRC to the built static distribution directory}"
rm -rf dist && mkdir dist
cp -r "$DIST_SRC"/. dist/
cp static/_headers static/_routes.json dist/
echo "Assembled dist/: $(find dist -type f | wc -l) files, $(du -sh dist | cut -f1)"
if [ "${1:-}" = "--dry-run" ]; then echo "Dry run: not deploying."; exit 0; fi
npx --yes wrangler@4 pages deploy dist --project-name metrolist-web
