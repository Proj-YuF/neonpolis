#!/usr/bin/env bash
# Deterministic patch-series checkout, rebase, and export.
# Architecture follows Turrim (github.com/Proj-YuF/Turrim):
# pins in the Justfile, one work directory per rebase,
# conflicts resolved only there, export swaps patches and
# pin together. No code is vendored from Turrim.
#
# Nothing here commits in this repository, pushes, or
# deploys. Export leaves working-tree changes to commit
# as separate series and pin commits. See REBASE.md.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
WORK_DIR="$REPO_DIR/.work"
PATCH_DIR="$REPO_DIR/patches"

die() {
    echo "error: $*" >&2
    exit 1
}

# Only one component exists. The argument stays explicit so
# a second component is a table entry, not a redesign.
component_pin() {
    case "$1" in
        metrolist)
            sed -n 's/^metrolist_pin := "\([0-9a-f]\{40\}\)"$/\1/p' \
                "$REPO_DIR/Justfile"
            ;;
        *) die "unknown component: $1 (known: metrolist)" ;;
    esac
}

component_remote() {
    case "$1" in
        metrolist)
            if [ -n "${METROLIST_REMOTE:-}" ]; then
                printf '%s\n' "$METROLIST_REMOTE"
            else
                sed -n \
                    's/^metrolist_remote := "\(.*\)"$/\1/p' \
                    "$REPO_DIR/Justfile"
            fi
            ;;
        *) die "unknown component: $1 (known: metrolist)" ;;
    esac
}

require_component() {
    [ -n "${1:-}" ] || die "component required (metrolist)"
    PIN="$(component_pin "$1")"
    REMOTE="$(component_remote "$1")"
    [ -n "$PIN" ] || die "no pin for $1 in Justfile"
    [ -n "$REMOTE" ] || die "no remote for $1 in Justfile"
    COMPONENT="$1"
}

require_full_sha() {
    case "$1" in
        *[!0-9a-f]*|'')
            die "full 40 character lowercase SHA required: $1"
            ;;
    esac
    [ "${#1}" -eq 40 ] \
        || die "full 40 character lowercase SHA required: $1"
}

# Patch apply order is bytewise filename order, the same
# order compose.sh uses. Legacy duplicate numbers 0031,
# 0038, and 0045 order by filename within the number.
patch_list() {
    local patches=("$PATCH_DIR"/*.patch)
    [ -e "${patches[0]}" ] || die "no patches in $PATCH_DIR"
    printf '%s\n' "${patches[@]}" | LC_ALL=C sort
}

# Fixed committer identity, author date as committer date:
# composed commits are identical on every machine and run,
# matching compose.sh.
am_env() {
    GIT_COMMITTER_NAME="Metrolist Web" \
    GIT_COMMITTER_EMAIL="metrolist-web@example.invalid" \
        git -c commit.gpgsign=false -c core.hooksPath=/dev/null "$@"
}

# Clone or reuse a partial clone. blob:none keeps the clone
# small while git am --3way can still fetch the blobs patch
# index lines name. Depth-1 cannot promise those blobs.
ensure_clone() {
    local dir="$1"
    mkdir -p "$WORK_DIR"
    CLONED=0
    if [ -d "$dir/.git" ]; then
        git -C "$dir" remote set-url origin "$REMOTE"
    elif [ -e "$dir" ] && [ -n "$(ls -A "$dir")" ]; then
        die "$dir exists and is not a git checkout"
    else
        git clone --filter=blob:none --no-checkout \
            "$REMOTE" "$dir"
        CLONED=1
    fi
}

fetch_sha() {
    local dir="$1" sha="$2"
    if ! git -C "$dir" cat-file -e "$sha^{commit}" 2>/dev/null; then
        git -C "$dir" fetch origin "$sha"
    fi
    git -C "$dir" cat-file -e "$sha^{commit}" 2>/dev/null \
        || die "cannot fetch $sha from $REMOTE"
}

# metroproto at the gitlink the checked-out commit records,
# same rule as compose.sh. libopus stays uninitialized.
init_metroproto() {
    local dir="$1" at="$2"
    if [ "$(git -C "$dir" ls-tree "$at" metroproto \
            | cut -d' ' -f1)" = "160000" ]; then
        git -C "$dir" submodule sync -- metroproto
        if [ -n "${METROPROTO_REMOTE:-}" ]; then
            git -C "$dir" config \
                submodule.metroproto.url "$METROPROTO_REMOTE"
            git -c protocol.file.allow=always -C "$dir" \
                submodule update --init -- metroproto
        else
            git -C "$dir" submodule update --init -- metroproto
        fi
        ls "$dir"/metroproto/*.proto >/dev/null 2>&1 \
            || die "metroproto initialized without .proto files"
    fi
}

require_clean() {
    local dir="$1"
    # A fresh --no-checkout clone reports every file as
    # deleted. It holds no work, so it is clean by fiat.
    [ "${CLONED:-0}" -eq 1 ] && return 0
    [ -z "$(ls -A "$dir" | grep -vx '.git')" ] && return 0
    if [ -n "$(git -C "$dir" status --porcelain)" ]; then
        die "$dir has uncommitted changes; refusing to reset it"
    fi
}

# Apply the whole series cleanly at a pin in $1. Used by
# checkout, and by rebase as a pre-pass: git am --3way
# builds a fake ancestor from the blobs patch index lines
# name, and those preimage blobs only exist locally after
# the old series has been applied once in this object
# store. A partial clone of upstream alone does not carry
# intermediate patch blobs.
apply_clean_at_pin() {
    local dir="$1" pin="$2"
    fetch_sha "$dir" "$pin"
    git -C "$dir" checkout --detach "$pin"
    git -C "$dir" reset --hard "$pin" >/dev/null
    init_metroproto "$dir" "$pin"
    local list
    list="$(mktemp)"
    patch_list > "$list"
    local patches
    mapfile -t patches < "$list"
    am_env -C "$dir" am --quiet --keep-non-patch \
        --committer-date-is-author-date "${patches[@]}"
    rm -f "$list"
}

cmd_checkout() {
    require_component "${1:-}"
    local dir="$WORK_DIR/checkout-$COMPONENT"
    ensure_clone "$dir"
    require_clean "$dir"
    apply_clean_at_pin "$dir" "$PIN"
    local count
    count="$(patch_list | wc -l)"
    echo "Checked out $dir at $PIN plus $count patches:"
    git -C "$dir" log --oneline "$PIN..HEAD" | tail -n 3
    echo "HEAD $(git -C "$dir" rev-parse HEAD)"
}

# Seam files: every path our patches touch. An upstream
# commit touching one can conflict or break a seam.
seam_files() {
    grep -h '^diff --git ' "$PATCH_DIR"/*.patch \
        | sed 's|^diff --git a/.* b/||' | LC_ALL=C sort -u
}

is_translation_path() {
    case "$1" in
        */values-*/strings*.xml|values-*/strings*.xml) return 0 ;;
        *crowdin*|*Crowdin*) return 0 ;;
        fastlane/metadata/*) return 0 ;;
        *) return 1 ;;
    esac
}

cmd_classify() {
    require_component "${1:-}"
    local tip="${2:-}"
    require_full_sha "$tip"
    local dir="$WORK_DIR/upstream-$COMPONENT"
    ensure_clone "$dir"
    fetch_sha "$dir" "$PIN"
    fetch_sha "$dir" "$tip"
    git -C "$dir" merge-base --is-ancestor "$PIN" "$tip" \
        || die "tip does not descend from $PIN"
    local seam total translation seam_touching other
    seam="$(mktemp)"
    seam_files > "$seam"
    total=0; translation=0; seam_touching=0; other=0
    local report
    report="$(mktemp)"
    local sha subject files file all_translation touches_seam
    while read -r sha subject; do
        [ -n "$sha" ] || continue
        total=$((total + 1))
        files="$(git -C "$dir" diff-tree --no-commit-id \
            --name-only -r "$sha")"
        all_translation=1
        touches_seam=0
        while IFS= read -r file; do
            [ -n "$file" ] || continue
            is_translation_path "$file" || all_translation=0
            if grep -qxF -- "$file" "$seam"; then
                touches_seam=1
            fi
        done <<EOF
$files
EOF
        if [ -z "$files" ]; then
            # Merge commit: diff-tree lists no files. The
            # subject is the only deterministic signal.
            case "$subject" in
                *Crowdin*|*crowdin*)
                    translation=$((translation + 1)) ;;
                *)
                    other=$((other + 1))
                    printf '     %s %s\n' \
                        "${sha%????????????????????????????????}" \
                        "$subject" >> "$report" ;;
            esac
        elif [ "$all_translation" -eq 1 ]; then
            translation=$((translation + 1))
        elif [ "$touches_seam" -eq 1 ]; then
            seam_touching=$((seam_touching + 1))
            printf 'SEAM %s %s\n' "${sha%????????????????????????????????}" \
                "$subject" >> "$report"
        else
            other=$((other + 1))
            printf '     %s %s\n' "${sha%????????????????????????????????}" \
                "$subject" >> "$report"
        fi
    done <<EOF
$(git -C "$dir" log --reverse --format='%H %s' "$PIN..$tip")
EOF
    rm -f "$seam"
    echo "Upstream $PIN..$tip"
    echo "total $total, translation-only $translation," \
        "seam-touching $seam_touching, other $other"
    local path="$WORK_DIR/classify-$COMPONENT.log"
    mv "$report" "$path"
    echo "All non-translation commits: $path"
    sed -n '/^SEAM /p' "$path"
    local risks="$WORK_DIR/contracts-$COMPONENT.log"
    git -C "$dir" diff -U0 "$PIN" "$tip" -- '*.kt' | awk '
        /^diff --git / { file = $NF }
        /^[+-].*expect (fun|class|object|val|var|interface) / ||
        /^-.*(fun|interface|class|typealias) [[:alnum:]_]+/ ||
        /^\+.*(interface |abstract fun |override fun )/ {
            print file, substr($0, 1, 220)
        }
    ' > "$risks"
    echo "Kotlin contract candidates: $(wc -l < "$risks") in $risks"
    head -n 12 "$risks"
}

state_file() {
    printf '%s\n' "$1/.git/neonpolis-replay"
}

write_state() {
    local dir="$1" old="$2" new="$3" next="$4" phase="$5"
    {
        printf 'old_pin=%s\n' "$old"
        printf 'new_pin=%s\n' "$new"
        printf 'next=%s\n' "$next"
        printf 'phase=%s\n' "$phase"
    } > "$(state_file "$dir")"
}

read_state() {
    local dir="$1" key
    [ -f "$(state_file "$dir")" ] \
        || die "no rebase state in $dir; run rebase first"
    for key in old_pin new_pin next phase; do
        local value
        value="$(sed -n "s/^$key=//p" "$(state_file "$dir")")"
        case "$key" in
            old_pin) OLD_PIN="$value" ;;
            new_pin) NEW_PIN="$value" ;;
            next) NEXT="$value" ;;
            phase) PHASE="$value" ;;
        esac
    done
}

# Rename detection can expose EOF errors that git am --whitespace=fix
# misses. Only remove the exact blank suffix identified by Git in Kotlin.
repair_eof() {
    local dir="$1" index="$2" report line file start date changed=0
    report="$(LC_ALL=C git -C "$dir" diff --check HEAD^ HEAD -- '*.kt')" || {
        [ "$?" -eq 2 ] || die "cannot check patch $index whitespace"
    }
    while IFS= read -r line; do
        [[ "$line" =~ ^([[:alnum:]_./-]+\.kt):([0-9]+):\ new\ blank\ line\ at\ EOF\.$ ]] || continue
        file="${BASH_REMATCH[1]}"
        start="${BASH_REMATCH[2]}"
        [ -f "$dir/$file" ] && [ ! -L "$dir/$file" ] || continue
        awk -v n="$start" 'NR >= n && NF {exit 1}' "$dir/$file" || continue
        sed -i "${start},\$d" "$dir/$file"
        git -C "$dir" add -- "$file"
        echo "FIX $index $file removed new EOF blanks" >> "$WORK_DIR/replay-$COMPONENT.log"
        changed=1
    done <<< "$report"
    if [ "$changed" -eq 1 ]; then
        date="$(git -C "$dir" log -1 --format=%aI)"
        GIT_COMMITTER_DATE="$date" am_env -C "$dir" commit --quiet --amend --no-edit
    fi
}

# Apply patches from index $NEXT (1-based) in the rebase
# work directory. A conflict stops the whole script with
# the patch and files named. Resolution happens there,
# then rebase-continue resumes at the same index.
apply_from() {
    local dir="$1"
    local list count index patch
    list="$(mktemp)"
    patch_list > "$list"
    count="$(wc -l < "$list")"
    index="$NEXT"
    while [ "$index" -le "$count" ]; do
        patch="$(sed -n "${index}p" "$list")"
        write_state "$dir" "$OLD_PIN" "$NEW_PIN" "$index" applying
        local log="$WORK_DIR/replay-$COMPONENT.log"
        printf '\nApplying %s/%s %s\n' "$index" "$count" "${patch##*/}" >> "$log"
        local parent
        parent="$(git -C "$dir" rev-parse HEAD)"
        if am_env -C "$dir" am --3way --keep-non-patch \
                --empty=drop \
                --committer-date-is-author-date "$patch" >> "$log" 2>&1; then
            if [ "$parent" != "$(git -C "$dir" rev-parse HEAD)" ]; then
                repair_eof "$dir" "$index"
            fi
            index=$((index + 1))
        else
            rm -f "$list"
            tail -n 8 "$log" >&2
            echo "Replay details: $log" >&2
            echo "Stopped at patch $index/$count:" \
                "$(basename "$patch")" >&2
            echo "Work directory: $dir" >&2
            echo "Conflicted files:" >&2
            git -C "$dir" diff --name-only --diff-filter=U >&2 \
                || true
            echo "Resolve there, stage, then run:" >&2
            echo "  scripts/rebase-series.sh continue $COMPONENT" >&2
            [ -n "$(git -C "$dir" ls-files -u)" ] || die "git am failed without a merge conflict"
            exit 3
        fi
    done
    rm -f "$list"
    write_state "$dir" "$OLD_PIN" "$NEW_PIN" "$index" applied
    local applied
    applied="$(git -C "$dir" rev-list --count "$NEW_PIN..HEAD")"
    echo "Rebase applied: $applied patches on $NEW_PIN"
    if [ "$applied" -ne "$count" ]; then
        echo "Patch count changed: $count to $applied." \
            "Check the replay log for absorbed patches."
    fi
    echo "Replay log: $WORK_DIR/replay-$COMPONENT.log"
}

cmd_rebase() {
    require_component "${1:-}"
    local tip="${2:-}"
    require_full_sha "$tip"
    cmd_check_pins
    [ "$tip" != "$PIN" ] || die "tip equals the current pin"
    local dir="$WORK_DIR/rebase-$COMPONENT"
    if [ -e "$dir/.git" ]; then
        die "$dir already exists; continue it or" \
            "rebase-abort $COMPONENT first"
    fi
    ensure_clone "$dir"
    fetch_sha "$dir" "$PIN"
    fetch_sha "$dir" "$tip"
    git -C "$dir" merge-base --is-ancestor "$PIN" "$tip" \
        || die "tip does not descend from $PIN"
    echo "Pre-applying series at $PIN for --3way ancestors"
    apply_clean_at_pin "$dir" "$PIN"
    git -C "$dir" update-ref refs/rebase/old HEAD
    : > "$WORK_DIR/replay-$COMPONENT.log"
    git -C "$dir" checkout --detach "$tip"
    git -C "$dir" reset --hard "$tip" >/dev/null
    init_metroproto "$dir" "$tip"
    OLD_PIN="$PIN"
    NEW_PIN="$tip"
    NEXT=1
    apply_from "$dir"
}

cmd_continue() {
    require_component "${1:-}"
    local dir="$WORK_DIR/rebase-$COMPONENT"
    [ -d "$dir/.git" ] || die "no rebase in progress for $COMPONENT"
    read_state "$dir"
    if [ -d "$dir/.git/rebase-apply" ]; then
        if [ -n "$(git -C "$dir" diff --name-only \
                --diff-filter=U)" ]; then
            die "unmerged files remain in $dir"
        fi
        git -C "$dir" -c core.whitespace=-blank-at-eof diff --cached --check || die "fix staged whitespace or markers"
        echo "Continuing patch $NEXT in $dir"
        if ! am_env -C "$dir" am --continue; then
            die "git am --continue failed in $dir;" \
                "inspect there, then rebase-continue again"
        fi
        repair_eof "$dir" "$NEXT"
        NEXT=$((NEXT + 1))
    fi
    apply_from "$dir"
}

cmd_abort() {
    require_component "${1:-}"
    local dir="$WORK_DIR/rebase-$COMPONENT"
    case "$dir" in
        "$WORK_DIR"/rebase-*) ;;
        *) die "refusing to delete unexpected path: $dir" ;;
    esac
    [ -d "$dir" ] || die "no rebase work directory: $dir"
    rm -rf "$dir"
    echo "Deleted $dir"
}

# Scan the tip once, then inspect only commits whose diffs touch markers.
# The full series still gets Git's whitespace check.
cmd_markers() {
    require_component "${1:-}"
    local dir="$WORK_DIR/rebase-$COMPONENT"
    read_state "$dir"
    local log="$WORK_DIR/check-$COMPONENT.log"
    if git -C "$dir" grep -Il '^<<<<<<<' "$NEW_PIN" -- .; then
        die "conflict markers at upstream tip"
    else
        [ "$?" -eq 1 ] || die "cannot scan upstream tip"
    fi
    local candidates commit matches result
    candidates="$(git -C "$dir" log --reverse --format='%H' \
        -G '^<<<<<<<' "$NEW_PIN..HEAD" -- .)"
    if [ -n "$candidates" ]; then
        while IFS= read -r commit; do
            [ -n "$commit" ] || continue
            if matches="$(git -C "$dir" grep -n '^<<<<<<<' \
                    "$commit" -- .)"; then
                printf '%s\n%s\n' \
                    "$(git -C "$dir" show -s --format='commit %h %s' "$commit")" \
                    "$matches" >&2
                die "conflict markers in replayed commit"
            else
                result=$?
                [ "$result" -eq 1 ] || die "cannot scan commit $commit"
            fi
        done <<< "$candidates"
    fi
    if ! git -C "$dir" log --reverse --check --format='commit %h %s' \
            "$NEW_PIN..HEAD" > "$log"; then
        awk '/^commit / {commit=$0; next} NF && commit {print commit; commit=""} NF' \
            "$log" | sed -n '1,16p' >&2
        die "series check failed; see $log"
    fi
    local count
    count="$(git -C "$dir" rev-list --count "$NEW_PIN..HEAD")"
    echo "Markers and whitespace clean over $count patches"
}

cmd_gate() {
    local action="$1"
    require_component "${2:-}"
    local dir="$WORK_DIR/rebase-$COMPONENT"
    read_state "$dir"
    [ "$PHASE" = applied ] || die "resolve the replay before running $action"
    [ "$OLD_PIN" = "$PIN" ] || die "pin changed since replay"
    [ ! -d "$dir/.git/rebase-merge" ] || die "finish autosquash first"
    if [ "$action" = fast ]; then
        cmd_markers "$COMPONENT"
        git -C "$dir" diff --check HEAD \
            || die "working-tree whitespace check failed"
        local dispatchers="$WORK_DIR/dispatchers-$COMPONENT.log" result
        if git -C "$dir" grep -nE 'Dispatchers\.IO|kotlinx\.coroutines\.IO' -- \
                'shared/src/commonMain/*.kt' \
                'desktopApp/src/jvmMain/kotlin/com/metrolist/desktop/ui/*.kt' \
                'desktopApp/src/jvmMain/kotlin/com/metrolist/desktop/state/*.kt' \
                > "$dispatchers"; then
            result=0
        else
            result=$?
        fi
        [ "$result" -le 1 ] || die "dispatcher scan failed"
        if grep -q '^shared/src/commonMain/' "$dispatchers"; then
            sed -n '/^shared\/src\/commonMain\//p' "$dispatchers" >&2
            die "JVM-only dispatcher found in common code"
        fi
        local desktop_hits
        desktop_hits="$(wc -l < "$dispatchers")"
        echo "Common-code dispatcher scan clean; $desktop_hits" \
            "cross-linked desktop matches recorded in $dispatchers"
        action=changed
    fi
    python3 "$SCRIPT_DIR/rebase-gates.py" "$action" "$dir" "$OLD_PIN" "$NEW_PIN"
}

patch_subject() {
    awk '
        /^Subject: / { subject = substr($0, 10); grabbing = 1; next }
        grabbing && /^ / { subject = subject " " substr($0, 2); next }
        grabbing { grabbing = 0 }
        END {
            sub(/^\[PATCH[^]]*\] /, "", subject)
            print subject
        }
    ' "$1"
}

# Regenerate the catalogue list in patches/README.md from
# the patch files on disk. Header prose above the count
# line stays as written.
regen_catalogue() {
    local readme="$PATCH_DIR/README.md"
    local list count tmp patch
    list="$(mktemp)"
    patch_list > "$list"
    count="$(wc -l < "$list")"
    tmp="$(mktemp)"
    awk -v count="$count" '
        /^[0-9]+ patches:$/ {
            print count " patches:"
            print ""
            exit
        }
        { print }
    ' "$readme" > "$tmp"
    while IFS= read -r patch; do
        printf -- '- `%s` %s\n' "$(basename "$patch")" \
            "$(patch_subject "$patch")" >> "$tmp"
    done < "$list"
    rm -f "$list"
    mv "$tmp" "$readme"
}

cmd_export() {
    require_component "${1:-}"
    local dir="$WORK_DIR/rebase-$COMPONENT"
    [ -d "$dir/.git" ] || die "no rebase work directory: $dir"
    read_state "$dir"
    [ "$PHASE" = "applied" ] \
        || die "rebase not fully applied (phase: $PHASE)"
    [ ! -d "$dir/.git/rebase-apply" ] \
        || die "git am still in progress in $dir"
    [ ! -d "$dir/.git/rebase-merge" ] || die "finish autosquash before export"
    [ "$PIN" = "$OLD_PIN" ] || die "pin changed since replay"
    require_clean "$dir"
    cmd_markers "$COMPONENT"

    python3 "$SCRIPT_DIR/rebase-run.py" --validate
    if [ "${2:-}" = "--no-gradle" ]; then
        # CI mode: the verify workflow gates the exported
        # series on the PR, so local Gradle proof is absent
        # by design, never by waiver
        echo "Exporting without local Gradle proof; CI verify required"
    elif [ -n "${2:-}" ]; then
        die "unknown export option: $2"
    else
        cmd_gate proof "$COMPONENT"
    fi

    local export_dir="$WORK_DIR/export-$COMPONENT.tmp"
    rm -rf "$export_dir"
    mkdir -p "$export_dir"
    git -C "$dir" format-patch --zero-commit \
        "$NEW_PIN..HEAD" -o "$export_dir" >/dev/null
    local exported=("$export_dir"/*.patch)
    local new_count="${#exported[@]}"

    local list old_count
    list="$(mktemp)"
    patch_list > "$list"
    old_count="$(wc -l < "$list")"

    # Preserve filenames in order when the count holds, so
    # legacy duplicate numbers and the catalogue stay put.
    # A count change renumbers the whole series.
    if [ "$new_count" -eq "$old_count" ]; then
        local index=0 patch target
        mkdir -p "$export_dir/renamed"
        for patch in $(printf '%s\n' "${exported[@]}" \
                | LC_ALL=C sort); do
            index=$((index + 1))
            target="$(basename "$(sed -n "${index}p" "$list")")"
            mv "$patch" "$export_dir/renamed/$target"
        done
        mv "$export_dir"/renamed/*.patch "$export_dir"/
        rmdir "$export_dir/renamed"
    else
        echo "Patch count changed: $old_count to $new_count." \
            "Series renumbered."
    fi
    rm -f "$list"

    # Fresh compose proof before touching patches/: apply
    # the exported files onto the new pin in a clean tree
    # and require the same tree as the rebased HEAD.
    local check_dir="$WORK_DIR/compose-check-$COMPONENT"
    ensure_clone "$check_dir"
    require_clean "$check_dir"
    fetch_sha "$check_dir" "$NEW_PIN"
    git -C "$check_dir" checkout --detach "$NEW_PIN"
    git -C "$check_dir" reset --hard "$NEW_PIN" >/dev/null
    init_metroproto "$check_dir" "$NEW_PIN"
    local exported_list
    exported_list="$(mktemp)"
    printf '%s\n' "$export_dir"/*.patch | LC_ALL=C sort \
        > "$exported_list"
    mapfile -t exported < "$exported_list"
    am_env -C "$check_dir" am --quiet --keep-non-patch \
        --committer-date-is-author-date "${exported[@]}"
    rm -f "$exported_list"
    local want got
    want="$(git -C "$dir" rev-parse 'HEAD^{tree}')"
    got="$(git -C "$check_dir" rev-parse 'HEAD^{tree}')"
    [ "$want" = "$got" ] \
        || die "fresh compose tree $got != rebased tree $want"
    echo "Fresh compose matches rebased tree $want"

    # Swap patches and pin copies together. The old patch
    # files stay in .work until the swap is verified.
    local backup_dir="$WORK_DIR/export-backup-$COMPONENT"
    rm -rf "$backup_dir"
    mkdir -p "$backup_dir"
    mv "$PATCH_DIR"/*.patch "$backup_dir"/
    mv "$export_dir"/*.patch "$PATCH_DIR"/
    rmdir "$export_dir"
    sed -i "s/^metrolist_pin := \"$OLD_PIN\"$/metrolist_pin := \"$NEW_PIN\"/" \
        "$REPO_DIR/Justfile"
    sed -i "s/$OLD_PIN/$NEW_PIN/g" \
        "$REPO_DIR/README.md" "$PATCH_DIR/README.md"
    regen_catalogue
    cmd_check_pins
    echo "Exported $new_count patches on $NEW_PIN"
    echo "Old patch files backed up in $backup_dir"
    echo "Working tree changes are uncommitted. Commit the" \
        "series, then the pin bump, per REBASE.md."
    git -C "$REPO_DIR" diff --shortstat
}

cmd_check_pins() {
    local pin
    pin="$(component_pin metrolist)"
    [ -n "$pin" ] || die "no metrolist_pin in Justfile"
    local file
    for file in "$REPO_DIR/README.md" "$PATCH_DIR/README.md"; do
        grep -q "$pin" "$file" \
            || die "$file does not carry pin $pin"
    done
    local count catalogue_count
    count="$(patch_list | wc -l)"
    catalogue_count="$(sed -n 's/^\([0-9]\+\) patches:$/\1/p' \
        "$PATCH_DIR/README.md")"
    [ "$count" = "$catalogue_count" ] \
        || die "catalogue says $catalogue_count patches," \
            "disk has $count"
    echo "Pins agree on $pin, $count patches"
}

usage() {
    cat <<EOF
Usage: $0 <command> [component] [sha]

Commands:
  checkout <component>          compose at the pin
  classify <component> <sha>    classify pin..sha commits
  rebase <component> <sha>      replay series onto sha
  continue <component>          resume a stopped rebase
  abort <component>             delete the rebase work dir
  changed <component>           patches whose diff changed
  markers <component>           marker and whitespace scan
  fast <component>              check series, dispatchers and changed list
  compile <component>           collect independent compile errors
  tip <component>               full tip compile and test gate
  baseline <component>          run full gate at the old composed revision
  patches <component>           resume offline changed-patch builds
  warm <component>              retry first pending build online, then offline
  verify-tree <component>       compare folded HEAD to the passing tip
  export <component> [--no-gradle]
                                swap patches and pin copies
  check-pins                    verify pin copies agree

Component: metrolist. SHA: full 40 character upstream SHA.
Environment: METROLIST_REMOTE, METROPROTO_REMOTE override
remotes, same as compose.sh.
EOF
}

case "${1:-}" in
    checkout) shift; cmd_checkout "$@" ;;
    classify) shift; cmd_classify "$@" ;;
    rebase) shift; cmd_rebase "$@" ;;
    continue) shift; cmd_continue "$@" ;;
    abort) shift; cmd_abort "$@" ;;
    changed|fast|compile|tip|baseline|patches|warm|verify-tree) cmd_gate "$@" ;;
    markers) shift; cmd_markers "$@" ;;
    export) shift; cmd_export "$@" ;;
    check-pins) cmd_check_pins ;;
    -h|--help|'') usage ;;
    *) usage >&2; die "unknown command: $1" ;;
esac
