#!/usr/bin/env bash
# Export everything needed to order and check the PCB. Run ./build.sh first.
# Usage (Git Bash):  ./export_fab.sh
set -e
cd "$(dirname "$0")"
KDIR="${KICAD_DIR:-/c/Program Files/KiCad/10.0}"
K="$KDIR/bin/kicad-cli.exe"
PCB=ctrlwright.kicad_pcb
rm -rf fab && mkdir -p fab/gerbers out ../case/ref

# Gerbers + drill files (upload fab/ctrlwright-gerbers.zip to the PCB manufacturer)
"$K" pcb export gerbers -o fab/gerbers/ \
    --layers F.Cu,B.Cu,F.Paste,B.Paste,F.Silkscreen,B.Silkscreen,F.Mask,B.Mask,Edge.Cuts \
    --subtract-soldermask "$PCB" >/dev/null
"$K" pcb export drill -o fab/gerbers/ --format excellon --excellon-separate-th --generate-map --map-format pdf "$PCB" >/dev/null
(cd fab/gerbers && "$KDIR/bin/python.exe" -c "import shutil; shutil.make_archive('../ctrlwright-gerbers', 'zip', '.')")

# Component placement + bill of materials
"$K" pcb export pos -o fab/ctrlwright-pos.csv --format csv --units mm --side both "$PCB" >/dev/null
"$K" sch export bom -o fab/ctrlwright-bom.csv --fields 'Reference,Value,Footprint,${QUANTITY}' \
    --group-by 'Value,Footprint' --exclude-dnp ctrlwright.kicad_sch >/dev/null

# 1:1 paper templates: print at 100 % and lay the real parts on them before ordering
# (the bottom template is mirrored, so it shows the board as you see it from underneath)
FIT="--mode-single --sketch-pads-on-fab-layers --drill-shape-opt 2 --scale 1 --black-and-white"
"$K" pcb export pdf -o out/fit-check-top.pdf --layers F.Fab,F.Courtyard,Edge.Cuts $FIT "$PCB" >/dev/null
"$K" pcb export pdf -o out/fit-check-bottom.pdf --layers B.Fab,B.Courtyard,Edge.Cuts $FIT --mirror "$PCB" >/dev/null

# Schematic PDF, 3D renders, and the board as a STEP model for the case design
"$K" sch export pdf -o out/schematic.pdf ctrlwright.kicad_sch >/dev/null
"$K" pcb render --side top --perspective --rotate "-35,0,-20" --zoom 0.9 -w 1300 --height 1000 --quality high -o out/render_top.png "$PCB" >/dev/null
"$K" pcb render --side bottom --perspective --rotate "-35,0,-20" --zoom 0.9 -w 1300 --height 1000 --quality high -o out/render_bottom.png "$PCB" >/dev/null
"$K" pcb export step -o ../case/ref/pcb.step --subst-models --force "$PCB" >/dev/null 2>&1 || echo "STEP export reported warnings"

ls -1 fab fab/gerbers
