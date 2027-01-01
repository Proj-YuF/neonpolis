#!/usr/bin/env bash
# Compose the patched Metrolist tree from the pinned upstream
# commit plus patches/*.patch, applied in order with git am.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# The pin lives in the Justfile, one locked line. Read it
# directly so composing never needs a just binary.
PIN="$(sed -n 's/^metrolist_pin := "\([0-9a-f]\{40\}\)"$/\1/p' \
    "$SCRIPT_DIR/Justfile")"
if [ -z "$PIN" ]; then
    echo "error: no metrolist_pin in $SCRIPT_DIR/Justfile" >&2
    exit 1
fi
REMOTE="${METROLIST_REMOTE:-https://github.com/MetrolistGroup/Metrolist.git}"
PATCH_DIR="$SCRIPT_DIR/patches"

usage() {
    cat <<EOF
Usage: $0 [--verify] <target-dir>

Clone or fetch the pinned Metrolist commit into <target-dir>,
check it out, initialize the metroproto submodule at the
commit the pin records, and apply patches/*.patch in order
with git am. The desktop and proxy compiles generate the
Listen Together protobuf classes from metroproto, so a
checkout without it fails on unresolved proto imports. The
libopus submodule is not initialized: only the Android JNI
build needs it.

The target is a scratch tree: an existing checkout must be
clean, and composing resets it to the pinned commit before
re-applying the patches. Do not keep work only in the target.

Composing is deterministic: the pin is fetched by hash when
a clone does not carry it, and the applied commits carry a
fixed committer identity with each patch's author date, so
the composed HEAD is the same on every machine and run.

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
  METROPROTO_REMOTE Remote to fetch the metroproto submodule
                    from, overriding the URL in .gitmodules.
                    Set it to a local clone or mirror to compose
                    offline; the checked-out commit is always
                    the one the pinned tree records.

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

# Apply order is deterministic: plain bytewise (LC_ALL=C)
# filename order, independent of the caller's locale. Bash
# glob order follows LC_COLLATE, so sort explicitly. Use a
# temp file, not process substitution: minimal
# environments may lack /dev/fd, where "< <(...)" fails.
patch_list="$(mktemp)"
printf '%s\n' "${patches[@]}" | LC_ALL=C sort > "$patch_list"
mapfile -t patches < "$patch_list"
rm -f "$patch_list"

# Numbers 0031, 0038, and 0045 each name two patches. That
# is a legacy collision from parallel work, kept because
# renumbering would rewrite every later patch file for no
# behavioural gain; within a duplicated number the bytewise
# filename order above decides, and the series applies
# cleanly in that order. Any other duplicated number is a
# mistake: fail before touching the target tree, and name
# the next free number so the new patch can take it.
legacy_duplicates=" "
highest_number=0
for patch in "${patches[@]}"; do
    base="$(basename "$patch")"
    number="${base%%-*}"
    case "$number" in
        ''|*[!0-9]*)
            echo "error: patch file has no numeric prefix:" \
                "$base" >&2
            exit 1
            ;;
    esac
    numeric=$((10#$number))
    if [ "$numeric" -gt "$highest_number" ]; then
        highest_number="$numeric"
    fi
done
seen_numbers=" "
for patch in "${patches[@]}"; do
    base="$(basename "$patch")"
    number="${base%%-*}"
    case "$seen_numbers" in
        *" $number "*)
            case "$legacy_duplicates" in
                *" $number "*)
                    # Second file at a legacy number: only
                    # two are grandfathered, so a third
                    # falls through to the error below via
                    # the seen-twice marker.
                    case "$seen_numbers" in
                        *" ${number}x "*)
                            echo "error: third patch numbered" \
                                "$number: $base" >&2
                            printf 'error: next free number' \
                                >&2
                            printf ' is %04d\n' \
                                "$((highest_number + 1))" >&2
                            exit 1
                            ;;
                    esac
                    seen_numbers="${seen_numbers}${number}x "
                    ;;
                *)
                    echo "error: duplicate patch number" \
                        "$number: $base" >&2
                    printf 'error: next free number is %04d\n' \
                        "$((highest_number + 1))" >&2
                    exit 1
                    ;;
            esac
            ;;
        *)
            seen_numbers="${seen_numbers}${number} "
            ;;
    esac
done

if [ -d "$target/.git" ]; then
    if [ -n "$(git -C "$target" status --porcelain)" ]; then
        echo "error: $target has uncommitted changes; refusing" >&2
        echo "to reset it to the pinned commit" >&2
        exit 1
    fi
    git -C "$target" fetch origin
elif [ -e "$target" ] && [ -n "$(ls -A "$target")" ]; then
    echo "error: $target exists and is not a git checkout" >&2
    exit 1
else
    git -c init.defaultBranch=main \
        -c advice.defaultBranchName=false clone --quiet "$REMOTE" "$target"
fi

# A fresh clone only carries the remote's advertised
# branches. When the pin is not on one of them -- a local
# mirror whose checked-out branch predates the pin, or an
# upstream that rewrote main -- the clone succeeds and the
# checkout below fails. Fetch the pin by hash whenever it
# is missing, on both the fresh and existing paths, so
# composing depends on the pin alone, not on where the
# remote's branches happen to point.
if ! git -C "$target" cat-file -e "$PIN^{commit}" 2>/dev/null; then
    git -C "$target" fetch origin "$PIN"
fi

git -c advice.detachedHead=false -C "$target" \
    checkout --quiet --detach "$PIN"

# Initialize metroproto at the gitlink commit the pin
# records, before applying patches, so a fetch failure
# stops the compose before the tree is half-patched and
# the desktop/proxy compiles always see the .proto files
# listenTogetherProto generates from. Sync first so the
# submodule URL is the one .gitmodules records, not
# whatever a previous compose left in .git/config, then
# apply the explicit mirror override when one is set.
# Only metroproto: libopus serves the Android JNI build
# alone and stays uninitialized.
if [ "$(git -C "$target" ls-tree "$PIN" metroproto |
        cut -d' ' -f1)" = "160000" ]; then
    git -C "$target" submodule sync -- metroproto
    if [ -n "${METROPROTO_REMOTE:-}" ]; then
        git -C "$target" config \
            submodule.metroproto.url "$METROPROTO_REMOTE"
        # Git blocks the file transport for submodule
        # clones by default; allow it only for this
        # operator-supplied mirror override, never for
        # the URL .gitmodules records.
        git -c protocol.file.allow=always \
            -c advice.defaultBranchName=false -C "$target" \
            submodule update --quiet --init -- metroproto
    else
        git -c advice.defaultBranchName=false -C "$target" \
            submodule update --quiet --init -- metroproto
    fi
    if ! ls "$target"/metroproto/*.proto >/dev/null 2>&1; then
        echo "error: metroproto initialized without .proto" \
            "files; the Listen Together proto import would" \
            "not resolve" >&2
        exit 1
    fi
fi

# git am needs a committer identity. Fix the identity and
# take the committer date from each patch's author date,
# instead of inheriting the caller's git config and clock:
# the composed commits are then identical on every machine
# and every run, and a caller config that signs commits or
# installs hooks can neither fail nor alter the compose.
apply_log="$(mktemp "${TMPDIR:-/tmp}/metrolist-compose.XXXXXX.log")"
if GIT_COMMITTER_NAME="Metrolist Web" \
   GIT_COMMITTER_EMAIL="metrolist-web@example.invalid" \
       git -c commit.gpgsign=false -c core.hooksPath=/dev/null \
           -C "$target" am --quiet --keep-non-patch \
           --committer-date-is-author-date "${patches[@]}" \
           > "$apply_log" 2>&1; then
    warning_count="$(grep -c '^warning:' "$apply_log" || true)"
    if [ "$warning_count" -gt 0 ]; then
        echo "Patch application warnings: $warning_count;" \
            "details: $apply_log"
    else
        rm -f "$apply_log"
    fi
else
    apply_status=$?
    tail -n 12 "$apply_log" >&2
    echo "Patch application log: $apply_log" >&2
    exit "$apply_status"
fi

echo "Composed $target at $PIN plus ${#patches[@]} patches"
echo "HEAD $(git -C "$target" rev-parse HEAD)"

if [ "$verify" -eq 1 ]; then
    echo "Running compile/test gate..."
    (cd "$target" && ./gradlew \
        --max-workers=1 \
        -Dorg.gradle.jvmargs=-Xmx8g \
        -Dkotlin.daemon.jvmargs=-Xmx6g \
        --console=plain \
        :shared:compileKotlinDesktop \
        :desktopApp:compileKotlinJvm \
        :shared:compileKotlinWasmJs \
        :webApp:compileKotlinWasmJs \
        :proxy:compileKotlin \
        :proxy:test \
        :shared:desktopTest)
fi
