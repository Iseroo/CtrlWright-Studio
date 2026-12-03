"""Simple 3D models of the parts that have no stock KiCad model.

They are exported as STEP into hardware/lib/3d/ (referenced by the project footprints) and are also
used by case.py for fit checks. Model coordinates follow KiCad's convention for a footprint on the
top side: X right, Y = -footprint y, Z up from the board surface the part sits on.

    case/.venv/Scripts/python.exe case/parts.py
"""
from pathlib import Path

from build123d import Align, Box, Color, Compound, Cylinder, Pos, Rectangle, export_step, extrude

import params as p

OUT = Path(__file__).resolve().parent.parent / "hardware" / "lib" / "3d"
LOW = (Align.CENTER, Align.CENTER, Align.MIN)


def col(shape, rgb, label):
    shape.color = Color(*rgb)
    shape.label = label
    return shape


def esp32():
    w, l = p.d.ESP_SIZE
    half = p.d.ESP_ROW_SPACING / 2
    parts = []
    for sx in (-1, 1):
        parts.append(col(Pos(sx * half, 0, 0) * Box(2.54, 22.86, 2.54, align=LOW), (0.1, 0.1, 0.1), "header"))
        for i in range(9):
            y = 10.16 - i * 2.54
            parts.append(col(Pos(sx * half, y, -p.PCB_T - 4.4) * Box(0.64, 0.64, p.PCB_T + 4.4 + 2.54 + 1.1, align=LOW),
                             (0.85, 0.7, 0.2), "pin"))
    parts.append(col(Pos(0, 0, 2.54) * Box(w, l, 1.1, align=LOW), (0.08, 0.08, 0.1), "pcb"))
    parts.append(col(Pos(0, l / 2 + 1.0 - 7.35 / 2, 3.64) * Box(8.94, 7.35, 3.2, align=LOW), (0.75, 0.75, 0.78), "usb"))
    parts.append(col(Pos(0, -2.5, 3.64) * Box(7, 7, 0.9, align=LOW), (0.2, 0.2, 0.2), "soc"))
    for x in (-4.5, 4.6):
        parts.append(col(Pos(x, l / 2 - 8.2, 3.64) * Box(3.0, 2.6, 1.5, align=LOW), (0.8, 0.8, 0.8), "button"))
    return Compound(children=parts, label="esp32_s3_supermini")


def display():
    bw, bh = p.d.DISP_BOARD
    top = p.d.DISP_HEADER_TO_EDGE                      # board top edge is this far above the pin row (+Y)
    parts = [col(Box(17.78, 2.54, p.DISP_STANDOFF, align=LOW), (0.1, 0.1, 0.1), "header")]
    for i in range(7):
        parts.append(col(Pos((i - 3) * 2.54, 0, -p.PCB_T - 1.5) * Box(0.64, 0.64, p.PCB_T + 1.5 + p.DISP_STANDOFF + 2.6, align=LOW),
                         (0.85, 0.7, 0.2), "pin"))
    parts.append(col(Pos(0, top - bh / 2, p.DISP_STANDOFF) * Box(bw, bh, p.DISP_PCB_T, align=LOW), (0.05, 0.2, 0.45), "pcb"))
    lcd_y = -(p.DISP_ACTIVE_FROM_PINS + 1.25)
    parts.append(col(Pos(0, lcd_y, p.DISP_STANDOFF + p.DISP_PCB_T) * Box(*p.DISP_LCD, p.DISP_LCD_T, align=LOW),
                     (0.15, 0.15, 0.17), "lcd"))
    parts.append(col(Pos(0, -p.DISP_ACTIVE_FROM_PINS, p.Z_GLASS) * Box(p.DISP_ACTIVE, p.DISP_ACTIVE, 0.05, align=LOW),
                     (0.1, 0.35, 0.8), "active_area"))
    return Compound(children=parts, label="gmt130_display")


def mx_switch(keycap=True):
    parts = [
        col(Box(14.0, 14.0, 5.0, align=LOW), (0.15, 0.15, 0.15), "lower_housing"),
        col(Pos(0, 0, 5.0) * extrude(Rectangle(15.6, 15.6), amount=6.6, taper=12), (0.2, 0.2, 0.2), "upper_housing"),
        col(Pos(0, 0, 11.6) * Box(5.5, 4.5, 3.6, align=LOW), (0.6, 0.1, 0.1), "stem"),
        # hot-swap socket under the board (footprint y -6.8..-0.8  ->  model y 0.8..6.8)
        col(Pos(-0.6, 3.8, -p.PCB_T - 1.85) * Box(10.8, 6.0, 1.85, align=LOW), (0.1, 0.1, 0.1), "socket"),
        col(Pos(-7.1, 2.54, -p.PCB_T - 1.0) * Box(2.4, 1.8, 1.0, align=LOW), (0.8, 0.7, 0.3), "tab1"),
        col(Pos(5.85, 5.08, -p.PCB_T - 1.0) * Box(2.4, 1.8, 1.0, align=LOW), (0.8, 0.7, 0.3), "tab2"),
    ]
    if keycap:
        parts.append(col(Pos(0, 0, 9.4) * extrude(Rectangle(p.KEYCAP, p.KEYCAP), amount=8.5, taper=15),
                         (0.85, 0.85, 0.82), "keycap"))
    return Compound(children=parts, label="mx_switch_hotswap")


def encoder_module():
    """Round encoder module on its 1x5 header. Origin = centre pin; the shaft is at +Y (footprint -Y)."""
    w, l, h = p.ENC_BODY
    sy = p.d.ENC_SHAFT_FROM_PINS
    z_board = p.ENC_STANDOFF
    z_body = z_board + p.ENC_PCB_T
    parts = [col(Box(12.7, 2.54, p.ENC_STANDOFF, align=LOW), (0.1, 0.1, 0.1), "header")]
    for i in range(5):
        parts.append(col(Pos((i - 2) * 2.54, 0, -p.PCB_T - 4.4) * Box(0.64, 0.64, p.PCB_T + 4.4 + z_body, align=LOW),
                         (0.85, 0.7, 0.2), "pin"))
    parts += [
        col(Pos(0, sy, z_board) * Cylinder(p.d.ENC_BOARD_D / 2, p.ENC_PCB_T, align=LOW), (0.05, 0.25, 0.6), "board"),
        col(Pos(0, sy, z_body) * Box(w, l, h, align=LOW), (0.6, 0.6, 0.62), "body"),
        col(Pos(0, sy, z_body + h) * Cylinder(p.ENC_BUSH_D / 2, p.ENC_BUSH_H, align=LOW), (0.7, 0.7, 0.72), "bushing"),
        col(Pos(0, sy, z_body + h) * Cylinder(p.ENC_SHAFT_D / 2, p.ENC_SHAFT_LEN - h, align=LOW), (0.75, 0.75, 0.78), "shaft"),
    ]
    return Compound(children=parts, label="encoder_module")


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    export_step(esp32(), str(OUT / "esp32_s3_supermini.step"))
    export_step(display(), str(OUT / "gmt130_display.step"))
    export_step(mx_switch(), str(OUT / "mx_switch_hotswap.step"))
    export_step(encoder_module(), str(OUT / "encoder_module.step"))
    print("part models written to", OUT)
