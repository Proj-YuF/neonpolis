# Pins are the source of truth for the patch series.
# compose.sh reads metrolist_pin from this file directly, so
# composing never needs a just binary. README.md and
# patches/README.md carry copies that export updates and
# check-pins verifies. See REBASE.md for the procedure.

metrolist_pin := "630437784cb6fa4c706c7c85df2238397f811091"
metrolist_remote := "https://github.com/MetrolistGroup/Metrolist.git"

# List the recipes.
default:
    @just --list

# Compose the series at the pin into .work/checkout-<component>.
checkout component:
    scripts/rebase-series.sh checkout {{component}}

# Classify upstream commits between the pin and a full SHA.
classify component sha:
    scripts/rebase-series.sh classify {{component}} {{sha}}

# Replay the series onto a full upstream SHA.
rebase component sha:
    scripts/rebase-series.sh rebase {{component}} {{sha}}

# Continue a stopped rebase after resolving conflicts.
rebase-continue component:
    scripts/rebase-series.sh continue {{component}}

# Abort a rebase and delete its work directory.
rebase-abort component:
    scripts/rebase-series.sh abort {{component}}

# List patches whose diff changed during the rebase.
changed-patches component:
    scripts/rebase-series.sh changed {{component}}

# Scan every patch commit for conflict markers.
marker-scan component:
    scripts/rebase-series.sh markers {{component}}

# Run marker, whitespace, and dispatcher checks, then save
# the changed-patch list without printing it into the session.
fast-gate component:
    scripts/rebase-series.sh fast {{component}}

# Run the compile tasks together and collect independent errors.
compile-errors component:
    scripts/rebase-series.sh compile {{component}}

# Record the old series warning inventory before comparing the tip.
baseline-gate component:
    scripts/rebase-series.sh baseline {{component}}

# Compile and test the rebased tip and reject new warnings.
tip-gate component:
    scripts/rebase-series.sh tip {{component}}

# Resume offline builds for changed patches; passed commits are cached.
patch-gate component:
    scripts/rebase-series.sh patches {{component}}

# Warm Gradle caches online, then run the first pending patch offline.
patch-warm component:
    scripts/rebase-series.sh warm {{component}}

# Confirm autosquashed HEAD is the exact tree that passed the tip gate.
verify-rebase-tree component:
    scripts/rebase-series.sh verify-tree {{component}}

# Run the focused tests for patch selection, cache reuse, and gates.
test-rebase-gates:
    python3 tests/rebase-gates.test.py

# Export the rebased series and update every pin copy.
export-patches component:
    scripts/rebase-series.sh export {{component}}

# Verify every pin copy agrees with this file.
check-pins:
    scripts/rebase-series.sh check-pins

# Discover drift and the capped target. Exit 0 current,
# 3 drift, other error. The state line is machine-readable
upstream-check:
    python3 scripts/rebase-run.py --check

upstream-rebase sha *flags:
    python3 scripts/rebase-run.py --tip {{quote(sha)}} {{flags}}

upstream-resume *flags:
    python3 scripts/rebase-run.py --resume {{flags}}

# Compose the verify tree at the pin
compose-verify:
    scripts/rebase-series.sh check-pins
    ./compose.sh .work/verify-metrolist

# Tip gate tasks in the composed verify tree. CI runs
# the upstream desktop-ffmpeg action steps between
# compose-verify and this recipe
verify-gate:
    cd .work/verify-metrolist && ./gradlew \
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
        :shared:desktopTest

# Tip gate: compose at the pin, compile and test
verify: compose-verify verify-gate

# Runner and gate unit tests, no Gradle
test-rebase:
    python3 tests/rebase-gates.test.py
    python3 tests/rebase-run.test.py
