"""Case parameters. Board geometry comes from hardware/scripts/design.py so PCB and case cannot drift apart.

Coordinates used by the case scripts:  X = PCB x,  Y = -PCB y,  Z = 0 at the PCB top surface (Z up).
All values are millimetres. Values tagged MEASURE are estimates to be confirmed on the real parts.
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "hardware" / "scripts"))
import design as d  # noqa: E402,F401

PCB_T = 1.6

# ---- shell
CLEAR = 0.4            # gap between PCB edge and wall
WALL = 2.0
FLOOR = 2.4
PLATE_TOP = 5.0        # MX: plate top surface is 5.0 above the PCB
PLATE_T = 1.5          # MX clips need 1.5 mm
SWITCH_CUT = 14.1      # 14.0 nominal + print tolerance
DECK_TOP = 8.8         # raised deck over display + encoder
DECK_T = 1.6
STEP_WALL = 1.1        # wall between deck and key plate
KEYCAP = 18.0
SEAM_GAP = 0.1         # top shell skirt stops this far above the seam so the bosses clamp the PCB

# ---- under the PCB
ESP_STACK = 2.54 + 1.1 + 3.2      # header plastic + module PCB + USB-C shell        MEASURE
UNDER = ESP_STACK + 0.4           # cavity height below the PCB
Z_PCB_BOT = -PCB_T
Z_FLOOR = Z_PCB_BOT - UNDER       # top face of the floor
Z_BOTTOM = Z_FLOOR - FLOOR        # outside bottom of the case

USB_Z = Z_PCB_BOT - (2.54 + 1.1 + 1.6)   # centre of the USB-C receptacle
USB_CUT = (12.8, 7.0)                    # opening for the plug overmold
BUTTON_HOLES = [(d.ESP_CENTER[0] + 4.5, 0.6 + 8.2), (d.ESP_CENTER[0] - 4.6, 0.6 + 8.2)]   # BOOT, RESET   MEASURE
BUTTON_HOLE_D = 3.0

# ---- screws: M2 x 12 from below, self-tapping into the top shell
SCREW_CLEAR_D = 2.3
SCREW_PILOT_D = 1.7
SCREW_HEAD_D = 4.3
SCREW_HEAD_DEPTH = 1.8
POST_D = 5.0
BOSS_D = 4.6
SUPPORTS = [(d.BOARD_W / 2 - d.PITCH / 2, d.KEY_Y[0] + d.PITCH / 2),
            (d.BOARD_W / 2 + d.PITCH / 2, d.KEY_Y[0] + d.PITCH / 2)]      # extra posts, no screw
LEDGE = 1.0            # how far the PCB edge rests on the wall step

# ---- display (GMT130)                                                    all MEASURE
DISP_STANDOFF = 2.54               # header plastic between main PCB and display PCB
DISP_PCB_T = 1.6
DISP_LCD_T = 2.1                   # glass + backlight on top of the display PCB
DISP_LCD = (26.2, 29.3)            # glass outline
DISP_ACTIVE = 23.4                 # active area (square)
DISP_ACTIVE_FROM_PINS = 20.0       # pin row to centre of the active area
DISP_WINDOW_MARGIN = 0.6
Z_GLASS = DISP_STANDOFF + DISP_PCB_T + DISP_LCD_T

# ---- encoder module (round board on a 5-pin header, encoder on top)        all MEASURE
ENC_STANDOFF = 2.54                # header plastic between main PCB and the module board
ENC_PCB_T = 1.6
ENC_BODY = (12.4, 12.4, 6.6)       # encoder body w, l, h above the module board
ENC_BUSH_D, ENC_BUSH_H = 7.0, 5.0  # threaded bushing
ENC_SHAFT_D, ENC_SHAFT_LEN = 6.0, 20.0     # shaft length measured from the module board
ENC_HOLE_D = 7.5
Z_ENC_BODY_TOP = ENC_STANDOFF + ENC_PCB_T + ENC_BODY[2]

# raised podium ("turret") in the top shell that covers the encoder body; the bushing nut clamps on top of it
TURRET_INNER_D = 20.5
TURRET_D = TURRET_INNER_D + 2 * WALL
TURRET_CAP = 1.6
TURRET_TOP = Z_ENC_BODY_TOP + 0.4 + TURRET_CAP

STEP_Y = d.KEY_Y[0] - KEYCAP / 2 - 0.5     # PCB y of the step between deck and key plate
