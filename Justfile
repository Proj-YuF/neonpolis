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

# Export the rebased series and update every pin copy.
export-patches component:
    scripts/rebase-series.sh export {{component}}

# Verify every pin copy agrees with this file.
check-pins:
    scripts/rebase-series.sh check-pins
