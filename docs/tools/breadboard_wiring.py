"""Generate docs/breadboard-wiring.svg (the wiring diagram used in BREADBOARD.md).

    python docs/tools/breadboard_wiring.py
"""
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "breadboard-wiring.svg"
W, H = 1150, 820
parts = []


def add(s):
    parts.append(s)


def wire(points, color, width=4.5, radius=9):
    """Orthogonal polyline with rounded corners."""
    d = f"M {points[0][0]} {points[0][1]}"
    for i in range(1, len(points) - 1):
        (x0, y0), (x1, y1), (x2, y2) = points[i - 1], points[i], points[i + 1]
        l1 = max(abs(x1 - x0), abs(y1 - y0))
        l2 = max(abs(x2 - x1), abs(y2 - y1))
        r = min(radius, l1 / 2, l2 / 2)
        ax, ay = x1 + (x0 - x1) / l1 * r, y1 + (y0 - y1) / l1 * r
        bx, by = x1 + (x2 - x1) / l2 * r, y1 + (y2 - y1) / l2 * r
        d += f" L {ax:.1f} {ay:.1f} Q {x1} {y1} {bx:.1f} {by:.1f}"
    d += f" L {points[-1][0]} {points[-1][1]}"
    add(f'<path d="{d}" fill="none" stroke="#ffffff" stroke-width="{width + 3}" stroke-linecap="round"/>')
    add(f'<path d="{d}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linecap="round"/>')


def dot(x, y, color, r=5.5):
    add(f'<circle cx="{x}" cy="{y}" r="{r}" fill="{color}" stroke="#ffffff" stroke-width="1.5"/>')


def text(x, y, s, size=14, anchor="start", weight="400", fill="#1f2933", extra=""):
    add(f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="{anchor}" font-weight="{weight}" fill="{fill}" {extra}>{s}</text>')


def pad(x, y, fill="#d9a514"):
    add(f'<rect x="{x - 8}" y="{y - 8}" width="16" height="16" rx="3" fill="{fill}" stroke="#7a5c00" stroke-width="1"/>')
    add(f'<circle cx="{x}" cy="{y}" r="3" fill="#3b2f00"/>')


GND = "#2b2f33"
V33 = "#e03131"
RAIL = "#1c5fd4"
COLS = ["#8d5524", "#c68642", "#a67c00"]
ROWS = ["#2f9e44", "#099268", "#5c940d"]
ENC = ["#7048e8", "#ae3ec9", "#f06595"]
TFT = {"SCK": "#1971c2", "SDA": "#6741d9", "RES": "#c2255c", "DC": "#0c8599", "BLK": "#e8590c"}

# ------------------------------------------------------------------ frame
add(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} {H}" width="{W}" height="{H}" '
    f'font-family="Segoe UI, Helvetica, Arial, sans-serif">')
add(f'<rect width="{W}" height="{H}" fill="#f7f8fa"/>')
text(30, 38, "Breadboard wiring (same pins as the PCB)", 22, weight="600")
text(30, 60, "Wires join only where there is a dot. Pin names are the labels printed on the ESP32 board.", 13.5, fill="#52606d")

# ------------------------------------------------------------------ ESP32
EX0, EX1, EY0, EY1 = 480, 640, 118, 560
LX, RX = 494, 626
PY = [170 + 44 * i for i in range(9)]
LEFT = ["TX", "RX", "1", "2", "3", "4", "5", "6", "7"]
RIGHT = ["5V", "GND", "3V3", "13", "12", "11", "10", "9", "8"]
ly = dict(zip(LEFT, PY))
ry = dict(zip(RIGHT, PY))

add(f'<rect x="{EX0}" y="{EY0}" width="{EX1 - EX0}" height="{EY1 - EY0}" rx="10" fill="#22262b" stroke="#0d0f12" stroke-width="2"/>')
add('<rect x="528" y="96" width="64" height="48" rx="6" fill="#c9ced6" stroke="#868e96" stroke-width="2"/>')
text(560, 126, "USB-C", 12, "middle", "600", "#343a40")
add('<rect x="524" y="310" width="72" height="72" rx="6" fill="#3a4047" stroke="#11151a" transform="rotate(45 560 346)"/>')
text(560, 342, "ESP32-S3", 13, "middle", "600", "#e9ecef")
text(560, 360, "Super Mini", 12, "middle", "400", "#ced4da")
used_left = {"RX", "1", "2", "3", "4", "5", "6", "7"}
used_right = {"GND", "3V3", "13", "12", "11", "10", "9", "8"}
for name in LEFT:
    pad(LX, ly[name], "#d9a514" if name in used_left else "#868e96")
    text(LX + 14, ly[name] + 5, name, 13.5, "start", "600", "#f1f3f5" if name in used_left else "#868e96")
for name in RIGHT:
    pad(RX, ry[name], "#d9a514" if name in used_right else "#868e96")
    text(RX - 14, ry[name] + 5, name, 13.5, "end", "600", "#f1f3f5" if name in used_right else "#868e96")
text(560, 582, "TX and 5V stay unconnected", 12.5, "middle", fill="#52606d")

# ------------------------------------------------------------------ GND rails
TOP, BOT, LINK = 82, 712, 1108            # GND rail (blue)
PTOP, PBOT, PLINK = 58, 736, 1130         # 3V3 rail (red)
wire([(684, PTOP), (PLINK, PTOP), (PLINK, PBOT), (360, PBOT)], V33, 6)
wire([(650, TOP), (LINK, TOP), (LINK, BOT), (84, BOT)], RAIL, 6)
text(1096, PTOP - 10, "3V3 rail (breadboard + strip)", 13, "end", "600", V33)
text(1096, TOP + 20, "GND rail (breadboard – strip)", 13, "end", "600", RAIL)
text(724, BOT - 10, "GND rail", 13, "start", "600", RAIL)
text(724, PBOT - 7, "3V3 rail", 13, "start", "600", V33)

# ------------------------------------------------------------------ display
DX0, DX1, DY0, DY1 = 902, 1086, 208, 532
add(f'<rect x="{DX0}" y="{DY0}" width="{DX1 - DX0}" height="{DY1 - DY0}" rx="8" fill="#1e4fa3" stroke="#12356e" stroke-width="2"/>')
add('<rect x="968" y="292" width="106" height="150" rx="6" fill="#111418" stroke="#000"/>')
add('<rect x="976" y="300" width="90" height="90" rx="3" fill="#2b6fe0"/>')
text(1021, 468, "GMT130", 13, "middle", "600", "#dbe4ff")
text(1021, 486, "1.3″ display", 12, "middle", "400", "#bac8ff")
DPINS = ["GND", "VCC", "SCK", "SDA", "RES", "DC", "BLK"]
dy = {n: 236 + 44 * i for i, n in enumerate(DPINS)}
DPX = 916

wire([(DPX, dy["GND"]), (866, dy["GND"]), (866, TOP)], GND)
wire([(RX, ry["GND"]), (664, ry["GND"]), (664, TOP)], GND)
dot(866, TOP, GND); dot(664, TOP, GND)
wire([(DPX, dy["VCC"]), (840, dy["VCC"]), (840, PTOP)], V33)
wire([(RX, ry["3V3"]), (690, ry["3V3"]), (690, PTOP)], V33)
dot(840, PTOP, V33); dot(690, PTOP, V33)
for name, lane, target in (("RES", 814, "11"), ("DC", 790, "12"), ("BLK", 766, "13"), ("SDA", 742, "10"), ("SCK", 718, "9")):
    wire([(DPX, dy[name]), (lane, dy[name]), (lane, ry[target]), (RX, ry[target])], TFT[name])
for n in DPINS:
    pad(DPX, dy[n])
    text(DPX + 14, dy[n] + 5, n, 13.5, "start", "600", "#f1f3f5")

# ------------------------------------------------------------------ key matrix
CX = [128, 218, 308]
RY = [262, 342, 422]
text(84, 118, "Keys: each key bridges one column wire and one row wire", 14, weight="600")
text(84, 137, "(no switches yet? touch a jumper between a column pin and a row pin)", 12.5, fill="#52606d")
col_top = [150, 164, 178]
col_lane = [452, 437, 422]
col_pin = ["RX", "1", "2"]
row_lane = [400, 386, 414]
row_pin = ["5", "4", "3"]

for r in range(3):
    wire([(CX[0] + 42, RY[r]), (372, RY[r]), (row_lane[r], RY[r]), (row_lane[r], ly[row_pin[r]]), (LX, ly[row_pin[r]])], ROWS[r])
for c in range(3):
    wire([(CX[c], RY[2] - 31), (CX[c], col_top[c]), (col_lane[c], col_top[c]), (col_lane[c], ly[col_pin[c]]), (LX, ly[col_pin[c]])], COLS[c])
for r in range(3):
    for c in range(3):
        bx, by = CX[c] + 22, RY[r] - 46
        add(f'<path d="M {CX[c]} {RY[r] - 31} H {bx}" stroke="{COLS[c]}" stroke-width="4.5" stroke-linecap="round"/>')
        add(f'<path d="M {CX[c] + 42} {RY[r] - 16} V {RY[r]}" stroke="{ROWS[r]}" stroke-width="4.5" stroke-linecap="round"/>')
        dot(CX[c], RY[r] - 31, COLS[c]); dot(CX[c] + 42, RY[r], ROWS[r])
        add(f'<rect x="{bx}" y="{by}" width="40" height="30" rx="6" fill="#ffffff" stroke="#495057" stroke-width="1.8"/>')
        text(bx + 20, by + 20, f"K{r * 3 + c + 1}", 13, "middle", "600")
for c in range(3):
    text(CX[c] - 6, col_top[c] + 26 + (0 if c else 0), f"col {c}", 11.5, "end", "600", COLS[c])
for r in range(3):
    text(128, RY[r] + 4, f"row {r}", 11.5, "end", "600", ROWS[r])
    add(f'<path d="M {136} {RY[r]} H {CX[0] + 42}" stroke="{ROWS[r]}" stroke-width="4.5" stroke-linecap="round" stroke-dasharray="1 9"/>')

# ------------------------------------------------------------------ encoder
# 5-pin encoder module: GND, S1, S2, KEY, 5V in one row
MX0, MX1, MY0, MY1 = 150, 320, 582, 698
EPX = 306
EPINS = ["GND", "S1", "S2", "KEY", "5V"]
ey = {n: 600 + 20 * i for i, n in enumerate(EPINS)}
wire([(EPX, ey["GND"]), (336, ey["GND"]), (336, 560), (96, 560), (96, BOT)], GND)
dot(96, BOT, GND)
wire([(EPX, ey["S1"]), (436, ey["S1"]), (436, ly["6"]), (LX, ly["6"])], ENC[0])
wire([(EPX, ey["S2"]), (456, ey["S2"]), (456, ly["7"]), (LX, ly["7"])], ENC[1])
wire([(EPX, ey["KEY"]), (404, ey["KEY"]), (404, 762), (680, 762), (680, ry["8"]), (RX, ry["8"])], ENC[2])
wire([(EPX, ey["5V"]), (376, ey["5V"]), (376, PBOT)], V33)
dot(376, PBOT, V33)
add(f'<rect x="{MX0}" y="{MY0}" width="{MX1 - MX0}" height="{MY1 - MY0}" rx="10" fill="#22262b" stroke="#0d0f12" stroke-width="2"/>')
add('<circle cx="208" cy="640" r="34" fill="#dee2e6" stroke="#495057" stroke-width="2"/>')
add('<circle cx="208" cy="640" r="17" fill="#868e96" stroke="#343a40" stroke-width="2"/>')
for n in EPINS:
    pad(EPX, ey[n])
    text(EPX - 14, ey[n] + 4, n, 11.5, "end", "600", "#f1f3f5")
text(150, 548, "Encoder module (5 pins in a row)", 13.5, "start", "600")
text(416, 694, "module “5V” pin → 3V3 rail, never real 5V", 12, "start", "600", V33)

# ------------------------------------------------------------------ legend
LGX, LGY = 706, 570
add(f'<rect x="{LGX}" y="{LGY}" width="384" height="118" rx="10" fill="#ffffff" stroke="#ced4da"/>')
items = [(V33, "3V3 power"), (GND, "GND"), (TFT["SCK"], "display SCK → 9"), (TFT["SDA"], "display SDA → 10"),
         (TFT["RES"], "display RES → 11"), (TFT["DC"], "display DC → 12"), (TFT["BLK"], "display BLK → 13"),
         (ENC[0], "encoder S1 → 6"), (ENC[1], "encoder S2 → 7"), (ENC[2], "encoder KEY → 8"),
         (COLS[0], "key columns → RX, 1, 2"),
         (ROWS[0], "key rows → 5, 4, 3")]
for i, (c, label) in enumerate(items):
    x = LGX + 16 + (i % 2) * 190
    y = LGY + 22 + (i // 2) * 17
    add(f'<path d="M {x} {y - 4} h 22" stroke="{c}" stroke-width="4.5" stroke-linecap="round"/>')
    text(x + 30, y, label, 12)

text(30, 800, "If the knob moves the highlight backwards, swap the wires on 6 and 7. A diode per key is only needed to hold several keys at once.",
     12.5, fill="#52606d")
add("</svg>")
OUT.write_text("\n".join(parts), encoding="utf-8")
print("wrote", OUT)
