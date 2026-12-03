"""Single source of truth for the ctrlwright hardware.

Everything that the footprint, schematic and PCB generators need lives here:
board geometry, part positions, and the netlist. All dimensions are millimetres,
origin = top-left corner of the board, X to the right, Y down, seen from the TOP
(the side with the keys, display and knob).
"""
import math
import uuid

PROJECT = "ctrlwright"
REV = "1.1"

# ---------------------------------------------------------------- geometry
BOARD_W = 60.0
BOARD_H = 100.0
CORNER_R = 2.5

PITCH = 19.05                                     # MX key pitch
KEY_X = [BOARD_W / 2 - PITCH, BOARD_W / 2, BOARD_W / 2 + PITCH]   # column centres
KEY_Y = [51.1, 51.1 + PITCH, 51.1 + 2 * PITCH]                    # row centres

# ESP32-S3 Super Mini: soldered UNDER the board, USB-C pointing at the top edge.
ESP_SIZE = (18.0, 22.52)                          # module outline (w, l)
ESP_ROW_SPACING = 15.24
ESP_CENTER = (45.5, 0.6 + ESP_SIZE[1] / 2)        # module's top edge 0.6 mm inside the board edge

# GMT130 display: plugs in from the top, 7-pin header along its top edge.
DISP_HEADER = (15.9, 2.6)                         # centre of the 7-pin row (pin 4)
DISP_BOARD = (27.78, 39.22)                       # display PCB (w, h)
DISP_HEADER_TO_EDGE = 2.0                         # pin row to display PCB top edge (ASSUMED - measure!)

# Encoder module: round board, 5 straight pins in a row (GND S1 S2 KEY 5V), knob shaft in the middle.
# The module sits straight: its pin row is directly below (south of) the shaft, parallel to the key rows and
# 14 mm away from the ESP32. GND is the left (west) pin.
ENC_CENTER = (44.9, 27.0)                         # shaft axis
ENC_ANGLE = 0.0                                   # clockwise turn, 0 = pin row straight below (south of) the shaft
ENC_SHAFT_FROM_PINS = 10.0                        # pin row to shaft axis   (ASSUMED - measure!)
ENC_BOARD_D = 26.0                                # module board diameter   (ASSUMED - measure!)
_ea = math.radians(ENC_ANGLE)
ENC_HEADER = (ENC_CENTER[0] - ENC_SHAFT_FROM_PINS * math.sin(_ea),      # centre pin (S2) of the 5-pin row
              ENC_CENTER[1] + ENC_SHAFT_FROM_PINS * math.cos(_ea))
ENC_PINS = {1: "GND", 2: "S1", 3: "S2", 4: "KEY", 5: "5V"}

# M2 screw holes (case screws go through the PCB)
HOLES = [
    (32.6, 3.6),
    (57.3, 3.6),
    (BOARD_W / 2 - PITCH / 2, KEY_Y[1] + PITCH / 2),
    (BOARD_W / 2 + PITCH / 2, KEY_Y[1] + PITCH / 2),
]

# ---------------------------------------------------------------- ESP32 module pins
# Pin numbers follow DIP order looking at the COMPONENT side with USB at the top:
# 1..9 down the left edge, 10..18 up the right edge.
ESP_PINS = {
    1: "TX/43", 2: "RX/44", 3: "IO1", 4: "IO2", 5: "IO3", 6: "IO4", 7: "IO5", 8: "IO6", 9: "IO7",
    10: "IO8", 11: "IO9", 12: "IO10", 13: "IO11", 14: "IO12", 15: "IO13", 16: "3V3", 17: "GND", 18: "5V",
}
# GPIO number behind each module pin (None = power)
ESP_GPIO = {1: 43, 2: 44, 3: 1, 4: 2, 5: 3, 6: 4, 7: 5, 8: 6, 9: 7,
            10: 8, 11: 9, 12: 10, 13: 11, 14: 12, 15: 13, 16: None, 17: None, 18: None}

DISP_PINS = {1: "GND", 2: "VCC", 3: "SCK", 4: "SDA", 5: "RES", 6: "DC", 7: "BLK"}

# ---------------------------------------------------------------- netlist
NC = None   # explicitly not connected

U1_NETS = {
    1: NC,          # TX / GPIO43 : spare (debug UART TX)
    2: "COL0",      # RX / GPIO44
    3: "COL1",      # GPIO1
    4: "COL2",      # GPIO2
    5: "ROW2",      # GPIO3
    6: "ROW1",      # GPIO4
    7: "ROW0",      # GPIO5
    8: "ENC_A",     # GPIO6
    9: "ENC_B",     # GPIO7
    10: "ENC_SW",   # GPIO8
    11: "TFT_SCK",  # GPIO9
    12: "TFT_SDA",  # GPIO10
    13: "TFT_RES",  # GPIO11
    14: "TFT_DC",   # GPIO12
    15: "TFT_BLK",  # GPIO13
    16: "+3V3",
    17: "GND",
    18: NC,         # 5V from USB, unused
}

DS1_NETS = {1: "GND", 2: "+3V3", 3: "TFT_SCK", 4: "TFT_SDA", 5: "TFT_RES", 6: "TFT_DC", 7: "TFT_BLK"}

# the module's "5V" pin only feeds its pull-up resistors, so it is tied to 3V3
ENC_NETS = {1: "GND", 2: "ENC_A", 3: "ENC_B", 4: "ENC_SW", 5: "+3V3"}

FP_SWITCH = "ctrlwright:SW_Kailh_HotSwap_MX_1u"
FP_ESP = "ctrlwright:ESP32-S3-SuperMini"
FP_DISP = "ctrlwright:GMT130_ST7789_1x07"
FP_DIODE = "Diode_SMD:D_SOD-123"
FP_ENC = "ctrlwright:EncoderModule_1x05"
FP_HOLE = "MountingHole:MountingHole_2.2mm_M2"


def key_index(row, col):
    return row * 3 + col + 1


def components():
    """Ordered list of every part: dict(ref, value, footprint, symbol, nets{pin: net})."""
    parts = [
        dict(ref="U1", value="ESP32-S3 Super Mini", footprint=FP_ESP, symbol="ctrlwright:ESP32-S3-SuperMini",
             nets=dict(U1_NETS)),
        dict(ref="DS1", value="GMT130 1.3in ST7789 240x240", footprint=FP_DISP, symbol="ctrlwright:GMT130_ST7789",
             nets=dict(DS1_NETS)),
        dict(ref="ENC1", value="Encoder module", footprint=FP_ENC, symbol="ctrlwright:EncoderModule",
             nets=dict(ENC_NETS)),
    ]
    for r in range(3):
        for c in range(3):
            n = key_index(r, c)
            mid = f"Net-(D{n}-A)"
            parts.append(dict(ref=f"SW{n}", value="MX", footprint=FP_SWITCH, symbol="Switch:SW_Push",
                              nets={"1": f"COL{c}", "2": mid}, row=r, col=c))
            parts.append(dict(ref=f"D{n}", value="1N4148W", footprint=FP_DIODE, symbol="Device:D",
                              nets={"1": f"ROW{r}", "2": mid}, row=r, col=c))
    for i in range(len(HOLES)):
        parts.append(dict(ref=f"H{i + 1}", value="M2", footprint=FP_HOLE, symbol="Mechanical:MountingHole", nets={}))
    for p in parts:
        p["nets"] = {str(k): v for k, v in p["nets"].items()}
    return parts


def nc_net_name(ref, pin_name, pin_number):
    """Name KiCad gives the single-pad net of a pin that carries a no-connect flag."""
    return f"unconnected-({ref}-{pin_name.replace('/', '{slash}')}-Pad{pin_number})"


def all_nets():
    names = []
    for p in components():
        for net in p["nets"].values():
            if net and net not in names:
                names.append(net)
    return names


_NS = uuid.UUID("6f1c0de5-9a51-4c42-8a59-0c2f5e7d1a10")


def uid(*key):
    """Deterministic UUID so regenerated files keep stable identifiers."""
    return str(uuid.uuid5(_NS, "/".join(str(k) for k in key)))


ROOT_UUID = uid("root-sheet")
