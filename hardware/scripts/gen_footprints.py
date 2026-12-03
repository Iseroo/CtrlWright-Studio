"""Write the project footprint library (hardware/lib/ctrlwright.pretty) and the library tables.

Run with any Python 3:  python hardware/scripts/gen_footprints.py
"""
from pathlib import Path

import design as d

HW = Path(__file__).resolve().parent.parent
LIB = HW / "lib" / "ctrlwright.pretty"

FONT = "(effects (font (size {s} {s}) (thickness {t})){j})"
SILK_W = 0.15            # JLCPCB asks for silkscreen strokes of at least 0.15 mm


def text_fx(size=1.0, justify=""):
    j = f" (justify {justify})" if justify else ""
    return FONT.format(s=size, t=max(SILK_W, round(size * 0.15, 3)), j=j)


def line(x1, y1, x2, y2, layer, w=SILK_W):
    return f'  (fp_line (start {x1:.3f} {y1:.3f}) (end {x2:.3f} {y2:.3f}) (stroke (width {w}) (type solid)) (layer "{layer}"))'


def rect(x1, y1, x2, y2, layer, w=SILK_W):
    return (f'  (fp_rect (start {x1:.3f} {y1:.3f}) (end {x2:.3f} {y2:.3f}) (stroke (width {w}) (type solid)) '
            f'(fill none) (layer "{layer}"))')


def poly(points, layer, w=SILK_W):
    out = []
    for (x1, y1), (x2, y2) in zip(points, points[1:] + points[:1]):
        out.append(line(x1, y1, x2, y2, layer, w))
    return out


def text(s, x, y, layer, size=0.8, justify=""):
    if layer.startswith("B."):
        justify = (justify + " mirror").strip()
    return f'  (fp_text user "{s}" (at {x:.3f} {y:.3f} 0) (layer "{layer}") {text_fx(size, justify)})'


def npth(x, y, dia):
    return (f'  (pad "" np_thru_hole circle (at {x:.3f} {y:.3f}) (size {dia} {dia}) (drill {dia}) '
            f'(layers "*.Cu" "*.Mask"))')


def tht(num, x, y, size=1.7, drill=1.0, shape="circle"):
    return (f'  (pad "{num}" thru_hole {shape} (at {x:.3f} {y:.3f}) (size {size} {size}) (drill {drill}) '
            f'(layers "*.Cu" "*.Mask"))')


def model(name, offset=(0, 0, 0), rotate=(0, 0, 0)):
    return (f'  (model "${{KIPRJMOD}}/lib/3d/{name}" (offset (xyz {offset[0]} {offset[1]} {offset[2]})) '
            f'(scale (xyz 1 1 1)) (rotate (xyz {rotate[0]} {rotate[1]} {rotate[2]})))')


def footprint(name, descr, tags, ref_at, ref_layer, val_at, attr, body):
    head = [
        f'(footprint "{name}"',
        '  (version 20240108)',
        '  (generator "ctrlwright_gen")',
        '  (layer "F.Cu")',
        f'  (descr "{descr}")',
        f'  (tags "{tags}")',
        f'  (property "Reference" "REF**" (at {ref_at[0]} {ref_at[1]} 0) (layer "{ref_layer}") '
        f'{text_fx(0.9, "mirror" if ref_layer.startswith("B.") else "")})',
        f'  (property "Value" "{name}" (at {val_at[0]} {val_at[1]} 0) (layer "F.Fab") {text_fx(0.8)})',
    ]
    if attr:
        head.append(f'  (attr {attr})')
    return "\n".join(head + body + [")"]) + "\n"


def switch_footprint():
    """Cherry-MX switch on the top side, Kailh CPG151101S11 hot-swap socket on the bottom side."""
    b = []
    b += [rect(-7, -7, 7, 7, "F.Fab", 0.1)]                              # switch body
    b += [rect(-9.525, -9.525, 9.525, 9.525, "Dwgs.User", 0.1)]         # 1u key cell
    b += [rect(-7.25, -7.25, 7.25, 7.25, "F.CrtYd", 0.05)]
    # corner ticks on the top silk so the switch position is visible on the bare board
    for sx in (-1, 1):
        for sy in (-1, 1):
            b += [line(sx * 7.1, sy * 7.1, sx * 5.6, sy * 7.1, "F.SilkS"),
                  line(sx * 7.1, sy * 7.1, sx * 7.1, sy * 5.6, "F.SilkS")]
    socket = [(-6, -0.8), (-6, -4.8), (-4, -6.8), (4.8, -6.8), (4.8, -2.8), (-0.3, -2.8), (-2.3, -0.8)]
    b += poly(socket, "B.Fab", 0.1)
    b += poly([(-8.6, -0.6), (-8.6, -4.0), (-6.2, -4.0), (-6.2, -5.0), (-4.2, -7.0), (7.4, -7.0), (7.4, -3.6),
               (5.0, -3.6), (5.0, -2.6), (-0.2, -2.6), (-2.2, -0.6)], "B.CrtYd", 0.05)
    b += [line(-4.1, -6.95, 4.0, -6.95, "B.SilkS"), line(-3.8, -0.65, -2.4, -0.65, "B.SilkS"),
          line(-0.4, -2.65, 4.95, -2.65, "B.SilkS"), line(-6.15, -4.9, -4.1, -6.95, "B.SilkS")]
    b += [npth(0, 0, 4.0), npth(-5.08, 0, 1.75), npth(5.08, 0, 1.75), npth(-3.81, -2.54, 3.0), npth(2.54, -5.08, 3.0)]
    for num, x, y in (("1", -7.085, -2.54), ("2", 5.842, -5.08)):
        b += [f'  (pad "{num}" smd roundrect (at {x} {y}) (size 2.55 2.5) (layers "B.Cu" "B.Paste" "B.Mask") '
              f'(roundrect_rratio 0.1))']
    b += [model("mx_switch_hotswap.step")]
    return footprint("SW_Kailh_HotSwap_MX_1u",
                     "Cherry MX switch (top) in Kailh CPG151101S11 hot-swap socket (bottom), 1u",
                     "keyboard switch MX Kailh hotswap socket", (-4.6, 3.1), "B.SilkS", (0, 8.4), "smd", b)


def esp_footprint():
    """ESP32-S3 Super Mini dev board on 2x9 pin headers. Drawn from the component side, USB at -Y."""
    w, l = d.ESP_SIZE
    half = d.ESP_ROW_SPACING / 2
    b = []
    b += [rect(-w / 2, -l / 2, w / 2, l / 2, "F.Fab", 0.1), rect(-w / 2, -l / 2, w / 2, l / 2, "F.SilkS")]
    b += [rect(-4.5, -l / 2 - 1.0, 4.5, -l / 2 + 6.3, "F.Fab", 0.1), rect(-3.3, -l / 2 + 0.2, 3.3, -l / 2 + 6.3, "F.SilkS")]
    b += [text("USB", 0, -l / 2 + 3.2, "F.SilkS", 1.0)]
    b += [rect(-w / 2 - 0.25, -l / 2 - 1.25, w / 2 + 0.25, l / 2 + 0.25, "F.CrtYd", 0.05)]
    for n in range(1, 10):
        y = -10.16 + (n - 1) * 2.54
        b += [tht(n, -half, y, shape="rect" if n == 1 else "circle")]
        b += [text(d.ESP_PINS[n].split("/")[0].replace("IO", ""), -half + 1.4, y, "F.SilkS", 0.8, "left")]
    for n in range(10, 19):
        y = 10.16 - (n - 10) * 2.54
        b += [tht(n, half, y)]
        b += [text(d.ESP_PINS[n].replace("IO", ""), half - 1.4, y, "F.SilkS", 0.8, "right")]
    b += [model("esp32_s3_supermini.step")]
    return footprint("ESP32-S3-SuperMini",
                     "ESP32-S3 Super Mini dev board, 2x9 pins 2.54 mm, rows 15.24 mm apart",
                     "ESP32 S3 super mini module", (0, 6.0), "F.SilkS", (0, 0), "through_hole", b)


def display_footprint():
    """GMT130 1.3in ST7789 module, 1x7 header. Origin = centre of the pin row, glass faces up."""
    bw, bh = d.DISP_BOARD
    top = -d.DISP_HEADER_TO_EDGE
    b = []
    b += [rect(-bw / 2, top, bw / 2, top + bh, "F.Fab", 0.1), rect(-bw / 2, top, bw / 2, top + bh, "F.SilkS")]
    b += [rect(-bw / 2 - 0.25, top - 0.25, bw / 2 + 0.25, top + bh + 0.25, "F.CrtYd", 0.05)]
    for n in range(1, 8):
        x = (n - 4) * 2.54
        b += [tht(n, x, 0, shape="rect" if n == 1 else "circle")]
        b += [text(d.DISP_PINS[n], x, 1.9, "F.SilkS", 0.8)]
    b += [text("GMT130 display", 0, 20, "F.SilkS", 1.2)]
    b += [model("gmt130_display.step")]
    return footprint("GMT130_ST7789_1x07",
                     "GMT130-V1.0 1.3in IPS 240x240 ST7789 module, pins GND VCC SCK SDA RES DC BLK",
                     "display TFT ST7789 GMT130", (0, top + bh + 1.0), "F.SilkS", (0, 24), "through_hole", b)


def circle(cx, cy, r, layer, w=SILK_W):
    return (f'  (fp_circle (center {cx:.3f} {cy:.3f}) (end {cx + r:.3f} {cy:.3f}) (stroke (width {w}) (type solid)) '
            f'(fill none) (layer "{layer}"))')


def encoder_footprint():
    """Round encoder module on a 1x5 header. Origin = centre pin; the shaft is at -Y (drawn 'above' the pins)."""
    sy = -d.ENC_SHAFT_FROM_PINS
    r = d.ENC_BOARD_D / 2
    b = []
    # The board floats 2.5 mm above the PCB, over the (trimmed) ESP32 pins, so only the pin row gets a courtyard.
    b += [circle(0, sy, r, "F.Fab", 0.1), circle(0, sy, r, "Dwgs.User", 0.1)]
    b += [circle(0, sy, 3.5, "F.Fab", 0.1), rect(-6, sy - 6, 6, sy + 6, "F.Fab", 0.1)]          # shaft, encoder body
    b += [rect(-6.6, -1.5, 6.6, 1.5, "F.CrtYd", 0.05)]
    for n in range(1, 6):
        x = (n - 3) * 2.54
        b += [tht(n, x, 0, shape="rect" if n == 1 else "circle")]
        b += [text(d.ENC_PINS[n], x, 2.3, "F.SilkS", 0.8)]
    b += [text("encoder module", 0, sy + 9.0, "F.Fab", 1.0)]
    b += [model("encoder_module.step")]
    return footprint("EncoderModule_1x05",
                     "Rotary encoder module, round board, 1x5 pins GND S1 S2 KEY 5V (5V pin goes to 3V3)",
                     "rotary encoder module EC11", (0, sy - 9.0), "F.Fab", (0, sy), "through_hole", b)


def main():
    LIB.mkdir(parents=True, exist_ok=True)
    (LIB / "EncoderModule_1x05.kicad_mod").write_text(encoder_footprint(), encoding="utf-8")
    (LIB / "SW_Kailh_HotSwap_MX_1u.kicad_mod").write_text(switch_footprint(), encoding="utf-8")
    (LIB / "ESP32-S3-SuperMini.kicad_mod").write_text(esp_footprint(), encoding="utf-8")
    (LIB / "GMT130_ST7789_1x07.kicad_mod").write_text(display_footprint(), encoding="utf-8")

    (HW / "fp-lib-table").write_text(
        '(fp_lib_table\n  (version 7)\n'
        '  (lib (name "ctrlwright")(type "KiCad")(uri "${KIPRJMOD}/lib/ctrlwright.pretty")(options "")(descr "Project footprints"))\n'
        + "".join(f'  (lib (name "{n}")(type "KiCad")(uri "${{KICAD10_FOOTPRINT_DIR}}/{n}.pretty")(options "")(descr ""))\n'
                  for n in ("Diode_SMD", "Rotary_Encoder", "MountingHole"))
        + ')\n', encoding="utf-8")
    (HW / "sym-lib-table").write_text(
        '(sym_lib_table\n  (version 7)\n'
        '  (lib (name "ctrlwright")(type "KiCad")(uri "${KIPRJMOD}/lib/ctrlwright.kicad_sym")(options "")(descr "Project symbols"))\n'
        + "".join(f'  (lib (name "{n}")(type "KiCad")(uri "${{KICAD10_SYMBOL_DIR}}/{n}.kicad_sym")(options "")(descr ""))\n'
                  for n in ("Device", "Switch", "power", "Mechanical"))
        + ')\n', encoding="utf-8")
    print("footprints written to", LIB)


if __name__ == "__main__":
    main()
