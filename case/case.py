"""Two-piece 3D-printable case for the CtrlWright.

    case/.venv/Scripts/python.exe case/case.py

Writes case/out/{bottom,top}.{step,stl}, an assembly STEP for Fusion, part STLs for previews, and
prints fit checks (overlap volume between each shell and every component must be zero).

Coordinates: X = PCB x, Y = -PCB y, Z = 0 at the PCB top surface.
"""
from pathlib import Path

from build123d import (Align, Axis, Box, Color, Compound, Cylinder, Plane, Pos, Rectangle, RectangleRounded, Rot,
                       SlotOverall, export_step, export_stl, extrude)

import params as p
import parts

d = p.d
OUT = Path(__file__).resolve().parent / "out"
LOW = (Align.CENTER, Align.CENTER, Align.MIN)
W, H = d.BOARD_W, d.BOARD_H
CX, CY = W / 2, -H / 2


def at(x, y, z=0.0):
    """Position given in PCB coordinates (y down)."""
    return Pos(x, -y, z)


def pbox(x0, x1, y0, y1, z0, z1):
    """Axis-aligned box from PCB-coordinate extents."""
    return Pos((x0 + x1) / 2, -(y0 + y1) / 2, z0) * Box(x1 - x0, y1 - y0, z1 - z0, align=LOW)


def slab(profile, z0, z1):
    return Pos(0, 0, z0) * extrude(profile, amount=z1 - z0)


def cyl(x, y, dia, z0, z1):
    return at(x, y, z0) * Cylinder(dia / 2, z1 - z0, align=LOW)


OUTER = Pos(CX, CY) * RectangleRounded(W + 2 * (p.CLEAR + p.WALL), H + 2 * (p.CLEAR + p.WALL), d.CORNER_R + p.CLEAR + p.WALL)
INNER = Pos(CX, CY) * RectangleRounded(W + 2 * p.CLEAR, H + 2 * p.CLEAR, d.CORNER_R + p.CLEAR)
BIG = 400.0


def clip_y(y0, y1):
    """Rectangle sketch covering PCB y0..y1 across the whole width (for intersecting profiles)."""
    return Pos(CX, -(y0 + y1) / 2) * Rectangle(BIG, y1 - y0)


# ---------------------------------------------------------------------------- bottom shell
def bottom_shell():
    body = slab(OUTER, p.Z_BOTTOM, 0.0) - slab(INNER, p.Z_FLOOR, 0.1)

    # PCB rests on a step along the left, right and front walls
    cavity = slab(INNER, p.Z_FLOOR, p.Z_PCB_BOT)
    e = p.CLEAR + 0.01
    ledges = (pbox(-e, p.LEDGE, 8.0, H + e, p.Z_FLOOR, p.Z_PCB_BOT)
              + pbox(W - p.LEDGE, W + e, 8.0, H + e, p.Z_FLOOR, p.Z_PCB_BOT)
              + pbox(-e, W + e, H - p.LEDGE, H + e, p.Z_FLOOR, p.Z_PCB_BOT))
    # the two rear screw posts are tied into the rear wall (and the right one into the corner)
    (x1, y1), (x2, y2) = d.HOLES[0], d.HOLES[1]
    corners = (pbox(x1 - p.POST_D / 2, x1 + p.POST_D / 2, -e, y1 + p.POST_D / 2, p.Z_FLOOR, p.Z_PCB_BOT)
               + pbox(x2 - p.POST_D / 2, W + e, -e, y2 + p.POST_D / 2, p.Z_FLOOR, p.Z_PCB_BOT))
    body += (ledges + corners) & cavity

    for x, y in d.HOLES:
        body += cyl(x, y, p.POST_D, p.Z_FLOOR, p.Z_PCB_BOT)
    for x, y in d.HOLES[2:]:                                   # wide feet where there is room
        body += cyl(x, y, 8.0, p.Z_FLOOR, p.Z_PCB_BOT - 2.6)
    for x, y in p.SUPPORTS:
        body += cyl(x, y, 4.0, p.Z_FLOOR, p.Z_PCB_BOT)

    for x, y in d.HOLES:
        body -= cyl(x, y, p.SCREW_CLEAR_D, p.Z_BOTTOM - 1, 1.0)
        body -= cyl(x, y, p.SCREW_HEAD_D, p.Z_BOTTOM - 1, p.Z_BOTTOM + p.SCREW_HEAD_DEPTH)

    # USB-C opening in the rear wall, sized for the plug overmold
    wall_mid = p.CLEAR + p.WALL / 2
    usb = extrude(Plane.XZ * SlotOverall(*p.USB_CUT), amount=p.WALL / 2 + 0.3, both=True)
    body -= Pos(d.ESP_CENTER[0], wall_mid, p.USB_Z) * usb

    for x, y in p.BUTTON_HOLES:                                # poke BOOT / RESET with a toothpick
        body -= cyl(x, y, p.BUTTON_HOLE_D, p.Z_BOTTOM - 1, p.Z_FLOOR + 1)
    return body


# ---------------------------------------------------------------------------- top shell
def top_shell():
    z0 = p.SEAM_GAP
    head_out = OUTER & clip_y(-50, p.STEP_Y)
    keys_out = OUTER & clip_y(p.STEP_Y, H + 50)
    head_in = INNER & clip_y(-50, p.STEP_Y - p.STEP_WALL)
    keys_in = INNER & clip_y(p.STEP_Y, H + 50)

    body = slab(head_out, z0, p.DECK_TOP) + slab(keys_out, z0, p.PLATE_TOP)
    body -= slab(head_in, z0 - 1, p.DECK_TOP - p.DECK_T)
    body -= slab(keys_in, z0 - 1, p.PLATE_TOP - p.PLATE_T)

    # switch cut-outs
    for ky in d.KEY_Y:
        for kx in d.KEY_X:
            body -= at(kx, ky, 0) * Box(p.SWITCH_CUT, p.SWITCH_CUT, 30, align=LOW)

    # bosses: screws self-tap into these; they also press the PCB down
    for i, (x, y) in enumerate(d.HOLES):
        top = (p.DECK_TOP - p.DECK_T) if i < 2 else (p.PLATE_TOP - p.PLATE_T)
        body += cyl(x, y, p.BOSS_D, z0, top + 0.01)
        body -= cyl(x, y, p.SCREW_PILOT_D, -1, top + (0.9 if i < 2 else 0.8))
    for x, y in p.SUPPORTS:
        body += cyl(x, y, p.BOSS_D, z0, p.PLATE_TOP - p.PLATE_T + 0.01)

    # display window (chamfered towards the viewer) and a frame that keeps the glass down
    wx, wy = d.DISP_HEADER[0], d.DISP_HEADER[1] + p.DISP_ACTIVE_FROM_PINS
    win = p.DISP_ACTIVE + 2 * p.DISP_WINDOW_MARGIN
    frame_bot = p.Z_GLASS + 0.3
    frame = at(wx, wy, frame_bot) * Box(win + 4.0, win + 4.0, p.DECK_TOP - p.DECK_T - frame_bot + 0.01, align=LOW)
    body += frame
    body -= at(wx, wy, 0) * Box(win, win, 30, align=LOW)
    body -= at(wx, wy, p.DECK_TOP - p.DECK_T) * extrude(Rectangle(win, win), amount=p.DECK_T + 0.01, taper=-40)

    # encoder: a raised podium covers the encoder body, the threaded bushing comes through its top
    ex, ey = d.ENC_CENTER
    body += cyl(ex, ey, p.TURRET_D, p.DECK_TOP - p.DECK_T, p.TURRET_TOP)
    body -= cyl(ex, ey, p.TURRET_INNER_D, z0 - 1, p.TURRET_TOP - p.TURRET_CAP)
    body -= cyl(ex, ey, p.ENC_HOLE_D, 0, 30)
    return body


# ---------------------------------------------------------------------------- components (for checks / previews)
def components():
    comps = {}
    comps["pcb"] = slab(Pos(CX, CY) * RectangleRounded(W, H, d.CORNER_R), -p.PCB_T, 0)
    comps["pcb"].color = Color(0.1, 0.35, 0.15)
    # ESP32 sits under the board: flip the model about X, then mirror handled by the flip itself
    esp = Rot(0, 180, 0) * parts.esp32()
    comps["esp32"] = at(d.ESP_CENTER[0], d.ESP_CENTER[1], -p.PCB_T) * esp
    comps["display"] = at(d.DISP_HEADER[0], d.DISP_HEADER[1], 0) * parts.display()
    # the module is turned clockwise by ENC_ANGLE, like its footprint on the PCB
    comps["encoder"] = at(d.ENC_HEADER[0], d.ENC_HEADER[1], 0) * (Rot(0, 0, -d.ENC_ANGLE) * parts.encoder_module())
    sw = []
    for ky in d.KEY_Y:
        for kx in d.KEY_X:
            sw.append(at(kx, ky, 0) * parts.mx_switch())
    comps["switches"] = Compound(children=sw, label="switches")
    return comps


def solids_volume(shape):
    return sum(s.volume for s in shape.solids())


def overlap(a, b):
    total = 0.0
    for sb in b.solids():
        common = a & sb
        if common is None:
            continue
        try:
            total += sum(s.volume for s in common.solids())
        except Exception:
            pass
    return total


def main():
    OUT.mkdir(exist_ok=True)
    bottom, top = bottom_shell(), top_shell()
    bottom.label, top.label = "case_bottom", "case_top"
    bottom.color, top.color = Color(0.25, 0.27, 0.3), Color(0.9, 0.5, 0.15)

    for name, shape in (("bottom", bottom), ("top", top)):
        export_step(shape, str(OUT / f"{name}.step"))
        export_stl(shape, str(OUT / f"{name}.stl"), tolerance=0.02, angular_tolerance=0.3)
        bb = shape.bounding_box()
        print(f"{name:7s} solids={len(shape.solids())} volume={shape.volume / 1000:.1f} cm3 "
              f"size={bb.size.X:.1f} x {bb.size.Y:.1f} x {bb.size.Z:.1f} mm  z {bb.min.Z:.2f}..{bb.max.Z:.2f}")

    comps = components()
    print("--- overlap volume shell vs component (mm3, must be 0)")
    worst = 0.0
    for cname, comp in comps.items():
        for sname, shell in (("bottom", bottom), ("top", top)):
            v = overlap(shell, comp)
            worst = max(worst, v)
            flag = "" if v < 0.01 else "   <-- COLLISION"
            print(f"  {sname:7s} x {cname:9s} {v:8.2f}{flag}")
    print("  top x bottom     %8.2f" % overlap(top, bottom))

    for cname, comp in comps.items():
        export_stl(comp, str(OUT / f"ref_{cname}.stl"), tolerance=0.05, angular_tolerance=0.4)
    asm = Compound(children=[bottom, top] + list(comps.values()), label="ctrlwright_assembly")
    export_step(asm, str(OUT / "assembly.step"))
    print("total height: %.1f mm at the knob podium, %.1f mm at the deck, %.1f mm at the key plate"
          % (p.TURRET_TOP - p.Z_BOTTOM, p.DECK_TOP - p.Z_BOTTOM, p.PLATE_TOP - p.Z_BOTTOM))
    print("outer size: %.1f x %.1f mm" % (W + 2 * (p.CLEAR + p.WALL), H + 2 * (p.CLEAR + p.WALL)))
    return worst


if __name__ == "__main__":
    main()
