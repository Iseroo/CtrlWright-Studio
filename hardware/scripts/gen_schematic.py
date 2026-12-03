"""Generate hardware/ctrlwright.kicad_sch and hardware/lib/ctrlwright.kicad_sym from design.py.

Run with any Python 3 (needs the KiCad 10 stock symbol libraries on disk):
    python hardware/scripts/gen_schematic.py
"""
import os
import re
from pathlib import Path

import design as d

HW = Path(__file__).resolve().parent.parent
SYM_DIR = Path(os.environ.get("KICAD10_SYMBOL_DIR", r"C:\Program Files\KiCad\10.0\share\kicad\symbols"))
G = 1.27                                    # schematic grid
FX = "(effects (font (size 1.27 1.27)))"


# ------------------------------------------------------------------ stock symbol extraction
def extract_symbol(lib, name):
    """Return the text of (symbol "name" ...) from a stock library, renamed to "lib:name"."""
    text = (SYM_DIR / f"{lib}.kicad_sym").read_text(encoding="utf-8")
    start = text.index(f'\n\t(symbol "{name}"\n') + 1
    depth, i, in_str = 0, start, False
    while True:
        ch = text[i]
        if in_str:
            if ch == "\\":
                i += 1
            elif ch == '"':
                in_str = False
        elif ch == '"':
            in_str = True
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
            if depth == 0:
                break
        i += 1
    block = text[start:i + 1]
    if "(extends " in block:
        raise RuntimeError(f"{lib}:{name} is a derived symbol; not supported")
    return block.replace(f'(symbol "{name}"', f'(symbol "{lib}:{name}"', 1)


PIN_RE = re.compile(r'\(pin\s+(\w+)\s+\w+\s*\(at\s+(-?[\d.]+)\s+(-?[\d.]+)\s+(\d+)\)(.*?)\(number\s+"([^"]+)"', re.S)


def pins_of(block):
    """{number: (x, y, angle)} in library coordinates (Y up)."""
    return {m.group(6): (float(m.group(2)), float(m.group(3)), int(m.group(4))) for m in PIN_RE.finditer(block)}


# ------------------------------------------------------------------ project symbols
def box_symbol(name, ref, descr, footprint, half_w, left, right):
    """Rectangular symbol. left/right = [(number, name, electrical type)] from top to bottom."""
    rows = max(len(left), len(right))
    top = (rows - 1) / 2 * 2 * G
    half_h = top + 2 * G
    out = [f'\t(symbol "{name}"', '\t\t(pin_names (offset 1.016))', '\t\t(exclude_from_sim no)', '\t\t(in_bom yes)',
           '\t\t(on_board yes)',
           f'\t\t(property "Reference" "{ref}" (at 0 {half_h + G:.2f} 0) {FX})',
           f'\t\t(property "Value" "{name}" (at 0 {-half_h - G:.2f} 0) {FX})',
           f'\t\t(property "Footprint" "{footprint}" (at 0 0 0) (hide yes) {FX})',
           f'\t\t(property "Datasheet" "" (at 0 0 0) (hide yes) {FX})',
           f'\t\t(property "Description" "{descr}" (at 0 0 0) (hide yes) {FX})',
           f'\t\t(symbol "{name}_0_1"',
           f'\t\t\t(rectangle (start {-half_w:.2f} {half_h:.2f}) (end {half_w:.2f} {-half_h:.2f}) '
           f'(stroke (width 0.254) (type default)) (fill (type background)))', '\t\t)',
           f'\t\t(symbol "{name}_1_1"']
    for side, pins, x, ang in (("l", left, -half_w - 2 * G, 0), ("r", right, half_w + 2 * G, 180)):
        for i, (num, pname, etype) in enumerate(pins):
            y = top - i * 2 * G
            out.append(f'\t\t\t(pin {etype} line (at {x:.2f} {y:.2f} {ang}) (length 2.54) '
                       f'(name "{pname}" {FX}) (number "{num}" {FX}))')
    out += ['\t\t)', '\t\t(embedded_fonts no)', '\t)']
    return "\n".join(out)


def esp_symbol():
    def etype(n):
        return {16: "power_out", 17: "power_in", 18: "power_out"}.get(n, "bidirectional")
    left = [(n, d.ESP_PINS[n], etype(n)) for n in range(1, 10)]
    right = [(n, d.ESP_PINS[n], etype(n)) for n in range(18, 9, -1)]
    return box_symbol("ESP32-S3-SuperMini", "U", "ESP32-S3 Super Mini dev board (2x9 pins)", d.FP_ESP, 5 * 2 * G, left, right)


def display_symbol():
    left = [(n, d.DISP_PINS[n], "power_in" if n <= 2 else "input") for n in range(1, 8)]
    return box_symbol("GMT130_ST7789", "DS", "GMT130 1.3in IPS 240x240 ST7789 SPI display", d.FP_DISP, 4 * 2 * G, left, [])


def encoder_symbol():
    left = [(1, "GND", "power_in"), (2, "S1", "passive"), (3, "S2", "passive"), (4, "KEY", "passive"), (5, "5V", "power_in")]
    return box_symbol("EncoderModule", "ENC", "Rotary encoder module with push button, 5 pins", d.FP_ENC, 4 * 2 * G, left, [])


# ------------------------------------------------------------------ schematic writer
class Sheet:
    def __init__(self):
        self.lib = {}        # lib_id -> block text
        self.items = []
        self.pwr = 0

    def add_lib(self, lib_id, block):
        self.lib[lib_id] = block

    def pin_xy(self, lib_id, at, rot, num):
        px, py, ang = pins_of(self.lib[lib_id])[str(num)]
        if rot == 0:
            return (at[0] + px, at[1] - py), ang
        if rot == 180:
            return (at[0] - px, at[1] + py), (ang + 180) % 360
        raise ValueError("only 0/180 rotation supported")

    def symbol(self, lib_id, ref, value, at, rot=0, footprint="", ref_at=None, val_at=None, hide_value=False):
        key = d.uid("sym", ref)
        ref_at = ref_at or (at[0], at[1] - 3 * G)
        val_at = val_at or (at[0], at[1] + 3 * G)
        hide_ref = " (hide yes)" if ref.startswith("#") else ""
        hide_val = " (hide yes)" if hide_value else ""
        s = [f'\t(symbol (lib_id "{lib_id}") (at {at[0]:.2f} {at[1]:.2f} {rot}) (unit 1)',
             f'\t\t(exclude_from_sim no) (in_bom {"no" if ref[0] in "#H" else "yes"}) (on_board yes) (dnp no)',
             f'\t\t(uuid "{key}")',
             f'\t\t(property "Reference" "{ref}" (at {ref_at[0]:.2f} {ref_at[1]:.2f} 0){hide_ref} {FX})',
             f'\t\t(property "Value" "{value}" (at {val_at[0]:.2f} {val_at[1]:.2f} 0){hide_val} {FX})',
             f'\t\t(property "Footprint" "{footprint}" (at {at[0]:.2f} {at[1]:.2f} 0) (hide yes) {FX})',
             f'\t\t(property "Datasheet" "" (at {at[0]:.2f} {at[1]:.2f} 0) (hide yes) {FX})',
             f'\t\t(property "Description" "" (at {at[0]:.2f} {at[1]:.2f} 0) (hide yes) {FX})']
        for num in pins_of(self.lib[lib_id]):
            s.append(f'\t\t(pin "{num}" (uuid "{d.uid("pin", ref, num)}"))')
        s.append(f'\t\t(instances (project "{d.PROJECT}" (path "/{d.ROOT_UUID}" (reference "{ref}") (unit 1))))')
        s.append('\t)')
        self.items.append("\n".join(s))

    def wire(self, a, b):
        self.items.append(f'\t(wire (pts (xy {a[0]:.2f} {a[1]:.2f}) (xy {b[0]:.2f} {b[1]:.2f})) '
                          f'(stroke (width 0) (type default)) (uuid "{d.uid("wire", a, b)}"))')

    def junction(self, p):
        self.items.append(f'\t(junction (at {p[0]:.2f} {p[1]:.2f}) (diameter 0) (color 0 0 0 0) (uuid "{d.uid("junc", p)}"))')

    def no_connect(self, p):
        self.items.append(f'\t(no_connect (at {p[0]:.2f} {p[1]:.2f}) (uuid "{d.uid("nc", p)}"))')

    def glabel(self, name, p, facing):
        """Global label whose text extends towards `facing` ('left' or 'right') from point p."""
        ang, just = (180, "right") if facing == "left" else (0, "left")
        self.items.append(
            f'\t(global_label "{name}" (shape passive) (at {p[0]:.2f} {p[1]:.2f} {ang}) (fields_autoplaced yes) '
            f'(effects (font (size 1.27 1.27)) (justify {just})) (uuid "{d.uid("glabel", name, p)}")\n'
            f'\t\t(property "Intersheetrefs" "${{INTERSHEET_REFS}}" (at 0 0 0) (hide yes) {FX}))')

    def power(self, net, p):
        self.pwr += 1
        lib_id = {"GND": "power:GND", "+3V3": "power:+3V3"}[net]
        self.symbol(lib_id, f"#PWR{self.pwr:02d}", net, p, hide_value=False,
                    val_at=(p[0], p[1] + (5 if net == "GND" else -5) * G / 1.27 * 0.8))

    def text(self, s, p, size=1.8):
        self.items.append(f'\t(text "{s}" (exclude_from_sim no) (at {p[0]:.2f} {p[1]:.2f} 0) '
                          f'(effects (font (size {size} {size})) (justify left bottom)) (uuid "{d.uid("text", s)}"))')

    def attach(self, lib_id, at, rot, num, net, stub=3 * 2 * G):
        """Connect one pin: stub wire + global label / power symbol, or a no-connect flag."""
        (x, y), ang = self.pin_xy(lib_id, at, rot, num)
        if net is None:
            self.no_connect((x, y))
            return
        dx, dy = {0: (-1, 0), 180: (1, 0), 90: (0, 1), 270: (0, -1)}[ang]   # away from the body
        if net in ("GND", "+3V3") and dx:          # keep power symbols clear of the signal labels
            stub = (11 if net == "GND" else 9) * 2 * G
        end = (x + dx * stub, y + dy * stub)
        self.wire((x, y), end)
        if net in ("GND", "+3V3"):
            self.power(net, end)
        else:
            self.glabel(net, end, "left" if dx < 0 else "right")

    def render(self):
        libs = "\n".join("\t" + b.replace("\n", "\n\t") for b in self.lib.values())
        libs = "\n".join(l for l in libs.split("\n"))
        return "\n".join([
            "(kicad_sch", "\t(version 20260101)", '\t(generator "ctrlwright_gen")', '\t(generator_version "10.0")',
            f'\t(uuid "{d.ROOT_UUID}")', '\t(paper "A4")',
            f'\t(title_block (title "CtrlWright 3x3 + encoder + TFT") (rev "{d.REV}") '
            f'(comment 1 "Generated by hardware/scripts/gen_schematic.py from design.py"))',
            "\t(lib_symbols", libs, "\t)",
            *self.items,
            '\t(sheet_instances (path "/" (page "1")))', "\t(embedded_fonts no)", ")", ""])


def build():
    sh = Sheet()
    esp_block, disp_block, enc_block = esp_symbol(), display_symbol(), encoder_symbol()
    (HW / "lib").mkdir(exist_ok=True)
    (HW / "lib" / "ctrlwright.kicad_sym").write_text(
        '(kicad_symbol_lib\n\t(version 20251024)\n\t(generator "ctrlwright_gen")\n\t(generator_version "10.0")\n'
        + esp_block + "\n" + disp_block + "\n" + enc_block + "\n)\n", encoding="utf-8")
    sh.add_lib("ctrlwright:EncoderModule", enc_block.replace('(symbol "EncoderModule"', '(symbol "ctrlwright:EncoderModule"', 1))
    sh.add_lib("ctrlwright:ESP32-S3-SuperMini", esp_block.replace('(symbol "ESP32-S3-SuperMini"', '(symbol "ctrlwright:ESP32-S3-SuperMini"', 1))
    sh.add_lib("ctrlwright:GMT130_ST7789", disp_block.replace('(symbol "GMT130_ST7789"', '(symbol "ctrlwright:GMT130_ST7789"', 1))
    for lib, name in (("Device", "D"), ("Switch", "SW_Push"), 
                      ("power", "GND"), ("power", "+3V3"), ("power", "PWR_FLAG"), ("Mechanical", "MountingHole")):
        sh.add_lib(f"{lib}:{name}", extract_symbol(lib, name))

    parts = {p["ref"]: p for p in d.components()}

    def g(n):                       # grid helper
        return n * G

    # ---- MCU
    at = (g(54), g(40))
    p = parts["U1"]
    sh.symbol(p["symbol"], "U1", p["value"], at, footprint=p["footprint"], ref_at=(at[0], at[1] - g(11)),
              val_at=(at[0], at[1] + g(11)))
    for num, net in p["nets"].items():
        sh.attach(p["symbol"], at, 0, num, net)
    sh.text("MCU (soldered under the PCB)", (g(36), g(26)))

    # ---- display
    at = (g(118), g(36))
    p = parts["DS1"]
    sh.symbol(p["symbol"], "DS1", p["value"], at, footprint=p["footprint"], ref_at=(at[0], at[1] - g(9)),
              val_at=(at[0], at[1] + g(9)))
    for num, net in p["nets"].items():
        sh.attach(p["symbol"], at, 0, num, net)
    sh.text("Display", (g(100), g(24)))

    # ---- encoder
    at = (g(118), g(70))
    p = parts["ENC1"]
    sh.symbol(p["symbol"], "ENC1", p["value"], at, footprint=p["footprint"], ref_at=(at[0], at[1] - g(7)),
              val_at=(at[0], at[1] + g(7)))
    for num, net in p["nets"].items():
        sh.attach(p["symbol"], at, 0, num, net)
    sh.text("Encoder module (its 5V pin feeds pull-ups only: tied to 3V3)", (g(100), g(58)))

    # ---- key matrix: COLn --[switch]--[diode>|]-- ROWn
    x0, y0, px, py = g(52), g(104), g(28), g(16)
    sh.text("Key matrix (rows driven low, columns read with pull-ups)", (g(36), g(94)))
    for r in range(3):
        for c in range(3):
            n = d.key_index(r, c)
            ox, oy = x0 + c * px, y0 + r * py
            sw, di = parts[f"SW{n}"], parts[f"D{n}"]
            sh.symbol(sw["symbol"], sw["ref"], sw["value"], (ox, oy), footprint=sw["footprint"],
                      ref_at=(ox, oy - g(4)), hide_value=True)
            dat = (ox + g(12), oy)
            sh.symbol(di["symbol"], di["ref"], di["value"], dat, rot=180, footprint=di["footprint"],
                      ref_at=(dat[0], dat[1] - g(3)), val_at=(dat[0], dat[1] + g(3)), hide_value=True)
            (s1, _), (s2, _) = sh.pin_xy(sw["symbol"], (ox, oy), 0, 1), sh.pin_xy(sw["symbol"], (ox, oy), 0, 2)
            (dk, _), (da, _) = sh.pin_xy(di["symbol"], dat, 180, 1), sh.pin_xy(di["symbol"], dat, 180, 2)
            sh.wire(s2, da)
            # column bus node left of the switch, row bus node below the cathode
            cn = (ox - g(6), oy)
            rn = (dk[0], oy + g(6))
            sh.wire(s1, cn)
            sh.wire(dk, rn)
            if r == 0:
                top = (cn[0], oy - g(6))
                sh.wire(top, cn)
                sh.glabel(f"COL{c}", top, "left")
            else:
                sh.wire((cn[0], oy - py), cn)
            if r < 2:
                sh.junction(cn)
            if c > 0:
                sh.wire((rn[0] - px, rn[1]), rn)
            if c < 2:
                if c > 0:
                    sh.junction(rn)
            else:
                end = (rn[0] + g(6), rn[1])
                sh.wire(rn, end)
                sh.glabel(f"ROW{r}", end, "right")
                sh.junction(rn)

    # ---- mounting holes, power flag
    for i in range(len(d.HOLES)):
        hp = parts[f"H{i + 1}"]
        at = (g(170 + i * 10), g(30))
        sh.symbol(hp["symbol"], hp["ref"], hp["value"], at, footprint=hp["footprint"], ref_at=(at[0], at[1] - g(4)),
                  val_at=(at[0], at[1] + g(4)))
    sh.text("M2 case screws", (g(166), g(22)))
    fat = (g(170), g(50))
    sh.symbol("power:PWR_FLAG", "#FLG01", "PWR_FLAG", fat, val_at=(fat[0], fat[1] - g(4)))
    sh.wire(fat, (fat[0], fat[1] + g(4)))
    sh.power("GND", (fat[0], fat[1] + g(4)))

    (HW / f"{d.PROJECT}.kicad_sch").write_text(sh.render(), encoding="utf-8")
    print("schematic written")


if __name__ == "__main__":
    build()
