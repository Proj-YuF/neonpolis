#!/usr/bin/env bash
# Compose the patched Metrolist tree from the pinned upstream
# commit plus patches/*.patch, applied in order with git am.
set -euo pipefail

PIN="1206383aabd3aa85821f129055bd53357512efb3"
REMOTE="${METROLIST_REMOTE:-https://github.com/MetrolistGroup/Metrolist.git}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PATCH_DIR="$SCRIPT_DIR/patches"

usage() {
    cat <<EOF
Usage: $0 [--verify] <target-dir>

Clone or fetch the pinned Metrolist commit into <target-dir>,
check it out, and apply patches/*.patch in order with git am.

The target is a scratch tree: an existing checkout must be
clean, and composing resets it to the pinned commit before
re-applying the patches. Do not keep work only in the target.

Options:
  --verify   After applying, run the compile/test gate:
               desktop compile, wasmJs compile, proxy
               compile, and desktop tests.
  -h, --help Show this help.

Environment:
  METROLIST_REMOTE  Upstream remote to clone/fetch from.
                    Default: https://github.com/MetrolistGroup/Metrolist.git
                    Set it to a local clone or mirror to compose
                    offline.

Pinned Metrolist commit: $PIN
EOF
}

verify=0
target=""
for arg in "$@"; do
    case "$arg" in
        --verify) verify=1 ;;
        -h|--help) usage; exit 0 ;;
        -*) echo "error: unknown option: $arg" >&2; usage >&2; exit 2 ;;
        *)
            if [ -n "$target" ]; then
                echo "error: exactly one target directory" >&2
                usage >&2
                exit 2
            fi
            target="$arg"
            ;;
    esac
done
if [ -z "$target" ]; then
    usage >&2
    exit 2
fi

shopt -s nullglob
patches=("$PATCH_DIR"/*.patch)
if [ "${#patches[@]}" -eq 0 ]; then
    echo "error: no patches found in $PATCH_DIR" >&2
    exit 1
fi

if [ -d "$target/.git" ]; then
    if [ -n "$(git -C "$target" status --porcelain)" ]; then
        echo "error: $target has uncommitted changes; refusing" >&2
        echo "to reset it to the pinned commit" >&2
        exit 1
    fi
    git -C "$target" fetch origin
    if ! git -C "$target" cat-file -e "$PIN^{commit}" 2>/dev/null; then
        git -C "$target" fetch origin "$PIN"
    fi
elif [ -e "$target" ] && [ -n "$(ls -A "$target")" ]; then
    echo "error: $target exists and is not a git checkout" >&2
    exit 1
else
    git clone "$REMOTE" "$target"
fi

git -C "$target" checkout --detach "$PIN"

# git am needs a committer identity; fall back to a neutral
# local one only when the user has none configured.
if ! git -C "$target" config user.email >/dev/null; then
    git -C "$target" config user.name "Metrolist Web"
    git -C "$target" config user.email "metrolist-web@example.invalid"
fi

git -C "$target" am "${patches[@]}"

echo "Composed $target at $PIN plus ${#patches[@]} patches:"
git -C "$target" log --oneline "$PIN..HEAD"

if [ "$verify" -eq 1 ]; then
    echo "Running compile/test gate..."
    (cd "$target" && ./gradlew \
        :shared:compileKotlinDesktop \
        :desktopApp:compileKotlinJvm \
        :shared:compileKotlinWasmJs \
        :webApp:compileKotlinWasmJs \
        :proxy:compileKotlin \
        :shared:desktopTest)
fi
