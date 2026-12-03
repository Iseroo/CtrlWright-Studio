"""Knob for the encoder: covers the whole shaft and the threaded bushing, down to just above the podium.

    case/.venv/Scripts/python.exe case/knob.py

Writes out/knob.step and out/knob.stl. Print it upside down (flat top on the bed): no supports needed,
the D-shaped hole comes out cleanly. The knob is pushed on; the shaft's flat stops it from slipping.

Heights are measured on the real pad: shaft tip 17.8 mm and thread top 4.8 mm above the podium.
If the knob sits too low or too high, measure "podium top -> shaft tip" and set SHAFT_ABOVE_PODIUM.
"""
from pathlib import Path

from build123d import (Axis, Box, Color, Cylinder, Pos, Rot, chamfer, export_step, export_stl)

import params as p

OUT = Path(__file__).resolve().parent / "out"

# Measured on the assembled pad (the first knob assumed 11.4 / 3.0 from params.py and came out 6 mm short):
SHAFT_ABOVE_PODIUM = 17.8    # podium top -> shaft tip (6 mm + the first knob's 11.8 mm)
BUSH_ABOVE_PODIUM = 4.8      # threaded part above the podium (17.8 - 13 mm of smooth shaft)

KNOB_D = 19.0
GAP = 2.0            # knob bottom above the podium: the push button travels 1.5 mm
TOP_T = 1.6          # solid top above the shaft tip (incl. 0.3 mm air)
BORE_D = 6.3         # shaft 6.0 + print allowance
FLAT_W = 4.7         # flat-to-round distance of the hole (shaft: 4.5)
FLAT_LEN = 5.0       # how far down from the tip the flat is used (keep <= the shaft's real flat length)
RECESS_D = 14.5      # room for the bushing and its nut + washer
RECESS_H = BUSH_ABOVE_PODIUM - GAP + 1.0
GRIP_N, GRIP_D = 30, 0.7     # vertical grooves around the side
CHAMFER = 0.8

H = SHAFT_ABOVE_PODIUM - GAP + TOP_T


def knob():
    """Knob in its own frame: z = 0 is the knob's bottom face, z = H its top."""
    body = Pos(0, 0, H / 2) * Cylinder(KNOB_D / 2, H)
    body = chamfer(body.edges().group_by(Axis.Z)[-1], CHAMFER)
    for i in range(GRIP_N):
        groove = Pos(KNOB_D / 2, 0, H / 2 - CHAMFER / 2) * Cylinder(GRIP_D / 2 + 0.2, H - CHAMFER - 1.5)
        body -= Rot(0, 0, 360 * i / GRIP_N) * groove

    bore_top = SHAFT_ABOVE_PODIUM - GAP + 0.3
    body -= Pos(0, 0, -1) * Pos(0, 0, (bore_top + 1) / 2) * Cylinder(BORE_D / 2, bore_top + 1)
    # fill back the flat of the D over the top FLAT_LEN of the bore
    flat_y = FLAT_W - BORE_D / 2               # flat face distance from the axis
    fill_h = FLAT_LEN + 0.3
    filler = Pos(0, flat_y + 2.0, bore_top - fill_h / 2) * Box(BORE_D + 1, 4.0, fill_h)
    filler &= Pos(0, 0, bore_top - fill_h / 2) * Cylinder(BORE_D / 2 + 0.05, fill_h)
    body += filler
    body -= Pos(0, 0, RECESS_H / 2 - 0.01) * Cylinder(RECESS_D / 2, RECESS_H)
    return body


def main():
    OUT.mkdir(exist_ok=True)
    k = knob()
    k.label, k.color = "knob", Color(0.15, 0.15, 0.17)
    export_step(k, str(OUT / "knob.step"))
    export_stl(k, str(OUT / "knob.stl"), tolerance=0.01, angular_tolerance=0.2)
    print(f"knob: D {KNOB_D} x H {H:.2f} mm, solids={len(k.solids())}, volume={k.volume / 1000:.2f} cm3")
    print(f"shaft above podium {SHAFT_ABOVE_PODIUM:.2f}, bushing above podium {BUSH_ABOVE_PODIUM:.2f}")
    print(f"knob bottom {GAP} mm above the podium, top {TOP_T - 0.3:.1f} mm above the shaft tip")
    print(f"recess {RECESS_D} x {RECESS_H:.2f} mm, D hole {BORE_D}/{FLAT_W} over the top {FLAT_LEN} mm")


if __name__ == "__main__":
    main()
