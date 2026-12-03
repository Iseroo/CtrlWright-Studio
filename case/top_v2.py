"""Top shell v2: corrected from the first test print. The PCB is unchanged; only the case moves.

    case/.venv/Scripts/python.exe case/top_v2.py           screwed version -> out/top_v2.{step,stl}
    case/.venv/Scripts/python.exe case/top_v2.py --snap    snap-fit version -> out/top_snap_v2.{step,stl}

Changes against the first top shell:
- Encoder: the real module has its shaft 8.0 mm from the centre of its pin row (the first case assumed 10 mm).
  The pin row is soldered at a fixed place on the PCB, so the knob hole and podium move 2 mm towards the keys.
- Display: the lit area sits 4 mm closer to the display's pin row than assumed, so the window moves 4 mm up.

Use with the bottom you already have: bottom_new for the screwed top, bottom_snap for the snap top.
The originals (top, top_snap) are not touched.
"""
import sys
from pathlib import Path

from build123d import Color, export_step, export_stl

import params as p

d = p.d

ENC_SHAFT_FROM_PINS = 8.0   # measured on the module: pin row centre -> shaft axis
ENC_BOARD_D = 22.0          # module board, assumed centred on the shaft; must stay under 23 mm (step wall)
DISP_SHIFT_UP = 4.0         # measured on the first print: window cut off ~4 mm at the top

# The pin rows are fixed on the PCB; recompute where the parts on them really are (in memory only).
hx, hy = d.ENC_HEADER
d.ENC_SHAFT_FROM_PINS = ENC_SHAFT_FROM_PINS
d.ENC_CENTER = (hx, hy - ENC_SHAFT_FROM_PINS)
d.ENC_BOARD_D = ENC_BOARD_D
p.DISP_ACTIVE_FROM_PINS -= DISP_SHIFT_UP

SNAP = "--snap" in sys.argv
if SNAP:
    import snap  # noqa: E402  (sets the 3 mm wall before case is imported)
    import case  # noqa: E402
    top, bottom, name = snap.top_snap(), snap.bottom_snap(), "top_snap_v2"
else:
    import bottom_new  # noqa: E402
    import case  # noqa: E402
    top, bottom, name = case.top_shell(), bottom_new.bottom_new(), "top_v2"

OUT = Path(__file__).resolve().parent / "out"


def main():
    OUT.mkdir(exist_ok=True)
    top.label, top.color = name, Color(0.9, 0.5, 0.15)
    export_step(top, str(OUT / f"{name}.step"))
    export_stl(top, str(OUT / f"{name}.stl"), tolerance=0.02, angular_tolerance=0.3)
    bb = top.bounding_box()
    print(f"{name}: solids={len(top.solids())} size={bb.size.X:.1f} x {bb.size.Y:.1f} x {bb.size.Z:.1f} mm")
    print(f"encoder shaft at PCB ({d.ENC_CENTER[0]:.2f}, {d.ENC_CENTER[1]:.2f}), was (44.90, 27.00)")
    wy = d.DISP_HEADER[1] + p.DISP_ACTIVE_FROM_PINS
    print(f"display window centre at PCB y {wy:.2f}, was {wy + DISP_SHIFT_UP:.2f}")
    turret_front = d.ENC_CENTER[1] + p.TURRET_D / 2
    print(f"podium front edge y {turret_front:.2f}, first key cap edge y {d.KEY_Y[0] - p.KEYCAP / 2:.2f} "
          f"(gap {d.KEY_Y[0] - p.KEYCAP / 2 - turret_front:.2f} mm)")
    print("--- overlap (mm3, must be 0)")
    for cname, comp in case.components().items():
        print(f"  top x {cname:9s} {case.overlap(top, comp):8.2f}")
    print(f"  top x bottom    {case.overlap(top, bottom):8.2f}")


if __name__ == "__main__":
    main()
