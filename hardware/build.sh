#!/usr/bin/env bash
# Regenerate the whole KiCad project from scripts/design.py and run every check.
# Usage (Git Bash):  ./build.sh
set -e
cd "$(dirname "$0")"
KDIR="${KICAD_DIR:-/c/Program Files/KiCad/10.0}"
KP="$KDIR/bin/python.exe"; K="$KDIR/bin/kicad-cli.exe"
mkdir -p out
"$KP" scripts/gen_footprints.py
"$KP" scripts/gen_schematic.py
"$KP" scripts/gen_pcb.py
"$K" sch erc --severity-all --format json -o out/erc.json ctrlwright.kicad_sch >/dev/null 2>&1 || true
"$K" pcb drc --refill-zones --save-board --schematic-parity --severity-all --format json -o out/drc.json ctrlwright.kicad_pcb >/dev/null 2>&1 || true
echo "--- ERC"; "$KP" scripts/drc_summary.py out/erc.json 6
echo "--- DRC + schematic parity"; "$KP" scripts/drc_summary.py out/drc.json 6
