"""Snap-fit variant of the case: the two shells click together, no screws needed.

    case/.venv/Scripts/python.exe case/snap.py

How it works: at the seam the wall is split in two halves. The bottom shell's outer half rises LIP_H above the
seam as a thin skirt; the top shell keeps only its inner half there, so it slides down inside the skirt.
Small wedge-shaped bumps on the top shell click into grooves on the inside of the skirt (2 per long side,
1 front, 1 rear). The skirt also lines the two shells up.

The screw holes stay exactly as in the screwed version, so M2 x 12 screws can still be added.
The bottom is based on bottom_new (the pocket under the USB connector).

Writes out/{top,bottom}_snap.{step,stl}. The original top/bottom files are not touched.
"""
from pathlib import Path

from build123d import Color, Plane, Polygon, Pos, RectangleRounded, Rot, export_step, export_stl, extrude

import params as p

SNAP_WALL = 3.0      # side wall thickness of this variant (the screwed case uses 2.0); the case grows outward
p.WALL = SNAP_WALL   # must be set before case is imported: its outline is built from p.WALL

import bottom_new  # noqa: E402
import case        # noqa: E402

d = p.d
OUT = Path(__file__).resolve().parent / "out"
W, H, CX, CY = case.W, case.H, case.CX, case.CY

LIP_H = 3.0          # skirt height above the seam (z = 0)
FIT = 0.15           # radial gap between the skirt and the top shell's inner wall half
BUMP_H = 0.35        # how far a bump sticks out: more = tighter snap, harder to open
BUMP_HW = 0.6        # half height of a bump (its flanks are about 30 degrees from vertical)
BUMP_Z = 1.6         # bump centre height
GROOVE_H = 0.45      # groove depth in the skirt
GROOVE_HW = 0.7
GROOVE_DROP = 0.1    # grooves sit a little lower, so the snaps pull the top down onto the PCB
BUMP_LEN = 10.0

HALF = p.WALL / 2
OFF_TOP = p.CLEAR + HALF - FIT / 2     # outer face of the top shell's inner wall half (from the PCB edge)
OFF_SKIRT = p.CLEAR + HALF + FIT / 2   # inner face of the skirt


def ring(off):
    return Pos(CX, CY) * RectangleRounded(W + 2 * off, H + 2 * off, d.CORNER_R + off)


OUTER = ring(p.CLEAR + p.WALL)

# (PCB x or y along the wall, wall) — straight wall sections only
SNAPS = [(H * 0.3, "left"), (H * 0.7, "left"), (H * 0.3, "right"), (H * 0.7, "right"),
         (W / 2, "front"), (W / 2, "rear")]


def wedge(depth, half, zc, length):
    """Prism along X: triangle sticking out towards +Y from y=0, with a little extra going into -Y."""
    prof = Plane.YZ * Polygon((-0.4, zc - half), (0, zc - half), (depth, zc), (0, zc + half), (-0.4, zc + half),
                              align=None)
    return extrude(prof, amount=length / 2, both=True)


def place(shape, pos, wall, off):
    """Put a +Y-facing wedge on a wall, its base on the surface `off` mm outside the PCB edge."""
    if wall == "rear":      # PCB y = 0 -> case +Y
        return Pos(pos, off, 0) * shape
    if wall == "front":
        return Pos(pos, -(H + off), 0) * (Rot(0, 0, 180) * shape)
    if wall == "left":
        return Pos(-off, -pos, 0) * (Rot(0, 0, 90) * shape)
    return Pos(W + off, -pos, 0) * (Rot(0, 0, -90) * shape)


def bottom_snap():
    body = bottom_new.bottom_new()
    skirt = case.slab(OUTER, -0.01, LIP_H) - case.slab(ring(OFF_SKIRT), -1, LIP_H + 1)
    body += skirt
    g = wedge(GROOVE_H, GROOVE_HW, BUMP_Z - GROOVE_DROP, BUMP_LEN + 1.0)
    for pos, wall in SNAPS:
        body -= place(g, pos, wall, OFF_SKIRT)
    return body


def top_snap():
    body = case.top_shell()
    body -= case.slab(OUTER, -1, LIP_H + p.SEAM_GAP) - case.slab(ring(OFF_TOP), -2, LIP_H + 2)
    b = wedge(BUMP_H, BUMP_HW, BUMP_Z, BUMP_LEN)
    for pos, wall in SNAPS:
        body += place(b, pos, wall, OFF_TOP)
    return body


def main():
    OUT.mkdir(exist_ok=True)
    bottom, top = bottom_snap(), top_snap()
    bottom.label, top.label = "case_bottom_snap", "case_top_snap"
    bottom.color, top.color = Color(0.25, 0.27, 0.3), Color(0.9, 0.5, 0.15)
    for name, shape in (("bottom_snap", bottom), ("top_snap", top)):
        export_step(shape, str(OUT / f"{name}.step"))
        export_stl(shape, str(OUT / f"{name}.stl"), tolerance=0.02, angular_tolerance=0.3)
        bb = shape.bounding_box()
        print(f"{name:12s} solids={len(shape.solids())} volume={shape.volume / 1000:.1f} cm3 "
              f"size={bb.size.X:.1f} x {bb.size.Y:.1f} x {bb.size.Z:.1f}  z {bb.min.Z:.2f}..{bb.max.Z:.2f}")
    print(f"wall halves: top {OFF_TOP - p.CLEAR:.2f} mm, skirt {p.CLEAR + p.WALL - OFF_SKIRT:.2f} mm, "
          f"skirt left behind a groove {p.CLEAR + p.WALL - OFF_SKIRT - GROOVE_H:.2f} mm")
    print(f"snap interference while sliding in: {BUMP_H - FIT:.2f} mm")
    print("--- overlap (mm3, must be 0)")
    for cname, comp in case.components().items():
        for sname, shell in (("bottom", bottom), ("top", top)):
            print(f"  {sname:6s} x {cname:9s} {case.overlap(shell, comp):8.2f}")
    print(f"  top x bottom       {case.overlap(top, bottom):8.2f}")


if __name__ == "__main__":
    main()
