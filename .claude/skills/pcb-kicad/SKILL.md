---
name: pcb-kicad
description: Design, check and export this project's PCB with KiCad 10 headlessly (pcbnew Python + kicad-cli). Use for any schematic, footprint, layout, routing, DRC/ERC, render, Gerber or STEP export work on the macro keyboard board.
---

# PCB work with KiCad 10 (headless)

Full background: `docs/TOOLING.md`.

## Paths
- Bundled Python with `pcbnew`: `"C:/Program Files/KiCad/10.0/bin/python.exe"`. Always run board scripts with this interpreter, never the system Python.
- CLI: `"C:/Program Files/KiCad/10.0/bin/kicad-cli.exe"`
- Stock footprints: `C:/Program Files/KiCad/10.0/share/kicad/footprints/<Lib>.pretty`
- Old KiCad 8 at `D:\KiCAD` must NOT be used. Project files are KiCad 10 format.
- Project files live in `hardware/`. Custom footprints go in `hardware/lib/ctrlwright.pretty`, and generator scripts go in `hardware/scripts/`.

## Loop
1. Change the board through a script (`pcbnew.LoadBoard` → edit → `pcbnew.SaveBoard`), or write `.kicad_sch` S-expressions for the schematic. Keep scripts idempotent, so a rerun produces the same file.
2. Check with `kicad-cli sch erc` and `kicad-cli pcb drc` (add `--severity-error` to see only errors, and `--exit-code-violations` for a pass/fail exit code).
3. Look at it with `kicad-cli pcb render --side top|bottom --perspective -w 1200 --height 900 -o x.png board.kicad_pcb`, then Read the PNG. Do this after every placement or routing change.
4. Export Gerbers and drill files to `fab/`, and a STEP of the PCB (`pcb export step`) for the case design.

## Gotchas
- `kicad-cli` output is in Hungarian (system locale). Read the report files, not stdout.
- Use `pcbnew.VECTOR2I_MM(x, y)` for positions. KiCad's internal unit is nm.
- Load stock footprints with `pcbnew.FootprintLoad(<.pretty dir>, <name>)`.
- MX key pitch is 19.05 mm. The Kailh hot-swap socket sits on the bottom (B.Cu) side.
- If the KiCad MCP server (`kicad`) is registered, it can drive the open GUI live. The scripted route stays the source of truth.

## This project's workflow (rev 1.0 onwards)
- Source of truth: `hardware/scripts/design.py` (geometry, pin map, netlist). Generators: `gen_footprints.py`, `gen_schematic.py`, `gen_pcb.py`. Never hand-edit the `.kicad_sch` / `.kicad_pcb`.
- `bash hardware/build.sh` regenerates everything and prints ERC, DRC and schematic/PCB parity summaries (must all say clean). It refills zones through `kicad-cli pcb drc --refill-zones --save-board`, because the script-side zone filler ignores hole and edge clearances.
- `bash hardware/export_fab.sh` writes `hardware/fab/` (Gerber zip, BOM, placement), 1:1 fit templates and renders in `hardware/out/`, and `case/ref/pcb.step`.
- Visual check of copper: `plot_pcb.py dump` (KiCad Python) then `plot_pcb.py draw` (case venv) gives `hardware/out/board.png`.
- Coordinates in the scripts are relative to the board's top-left corner; `gen_pcb.ORIGIN` shifts the board on the KiCad page.
- `FLIP_DIRECTION_LEFT_RIGHT` is 0, so test `flip is not None`, not truthiness.
