---
name: case-cad
description: Build and check the macro keyboard's 3D-printable case with build123d (Python code-CAD), export STEP/STL, render previews, and hand off to Fusion. Use for any enclosure, plate, knob or mechanical-fit work.
---

# Case design (build123d → STEP/STL → Fusion)

Full background: `docs/TOOLING.md`.

## Environment
- Interpreter: `case/.venv/Scripts/python.exe` (build123d 0.13, trimesh, matplotlib). Run from `case/`.
- Units: millimetres. Fusion's API, by contrast, uses centimetres.
- Source of truth: the Python scripts in `case/`. Outputs go to `case/out/` (`*.step` for Fusion, `*.stl` for slicing).

## Loop
1. Edit the parametric script. Keep every dimension as a named constant at the top: wall, clearance, PCB size, key pitch 19.05, plate 1.5 mm for MX clips.
2. Run it to export STEP and STL.
3. Preview with `.venv/Scripts/python.exe tools/preview.py out/preview.png out/a.stl out/b.stl`, then Read the PNG (iso/top/front/right views; each file gets its own colour).
4. Check fit against the real PCB. Import the KiCad STEP export (`case/ref/pcb.step`) with `import_step`, then check clearances or intersections in code (for example `(case & pcb).volume == 0`).
5. Tell the user to open the STEP in Fusion for review. If the `fusion360` MCP is connected, `export_view_sheet` / `render_view` give screenshots from Fusion itself.

## Print-design defaults (FDM)
- Wall 2.0 mm, floor 2.0 mm, fit clearance 0.2–0.3 mm per side, M2 heat-set inserts (3.2 mm hole) or M2 self-tapping screws (1.8 mm hole).
- MX switch plate cut-out is 14.0 × 14.0 mm, plate thickness 1.5 mm.
- Leave openings for USB-C, the TFT window and the encoder shaft (7 mm hole for EC11 M7 thread).

## This project's workflow
- `case/params.py` holds all case dimensions and imports board geometry from `hardware/scripts/design.py`. Values tagged MEASURE are estimates awaiting real measurements.
- `case/parts.py` builds the part models (ESP32, display, switch, encoder) and exports them to `hardware/lib/3d/` for the KiCad footprints.
- `case/case.py` builds `out/top.*`, `out/bottom.*`, `out/assembly.step` and prints overlap volumes between each shell and every part (all must be 0).
- Case coordinates: X = PCB x, Y = -PCB y, Z = 0 at the PCB top.
