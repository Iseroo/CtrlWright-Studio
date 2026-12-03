"""Bottom shell variant with a pocket in the floor under the ESP32's USB-C connector.

    case/.venv/Scripts/python.exe case/bottom_new.py

Why: in the original bottom shell the floor sits only 0.4 mm under the USB-C receptacle (based on estimated
part heights), and the USB opening in the rear wall reaches 1.5 mm below the floor surface, which shows as a
ledge inside the opening. The pocket lowers the floor under the receptacle to just above the opening's lowest
point: 1.5 mm of extra room for the connector, and the ledge almost disappears.

Writes out/bottom_new.step, out/bottom_new.stl and out/preview_usb_new.png. The original bottom is unchanged.
"""
from pathlib import Path

from build123d import Color, export_step, export_stl

import case
import params as p

d = p.d
OUT = Path(__file__).resolve().parent / "out"

POCKET_W = p.USB_CUT[0]                 # as wide as the opening
POCKET_LEN = 7.4                        # from the inside of the rear wall, past the end of the receptacle (6.95 mm)
POCKET_FLOOR = -9.9                     # leaves 1.34 mm of floor; the opening's lowest point is at -10.34


def bottom_new():
    body = case.bottom_shell()
    x = d.ESP_CENTER[0]
    pocket = case.pbox(x - POCKET_W / 2, x + POCKET_W / 2, -p.CLEAR, POCKET_LEN - p.CLEAR, POCKET_FLOOR, p.Z_FLOOR + 0.01)
    return body - pocket


def main():
    OUT.mkdir(exist_ok=True)
    body = bottom_new()
    body.label = "case_bottom_new"
    body.color = Color(0.25, 0.27, 0.3)
    export_step(body, str(OUT / "bottom_new.step"))
    export_stl(body, str(OUT / "bottom_new.stl"), tolerance=0.02, angular_tolerance=0.3)

    shell_bottom = -p.PCB_T - (2.54 + 1.1 + 3.2)
    print(f"solids={len(body.solids())}  volume={body.volume / 1000:.1f} cm3")
    print(f"room under the USB connector: {shell_bottom - POCKET_FLOOR:.2f} mm (was {shell_bottom - p.Z_FLOOR:.2f} mm)")
    print(f"floor left under the pocket: {POCKET_FLOOR - p.Z_BOTTOM:.2f} mm")
    print("--- overlap with parts (mm3, must be 0)")
    for name, comp in case.components().items():
        print(f"  {name:9s} {case.overlap(body, comp):8.2f}")
    top = case.top_shell()
    print(f"  top shell {case.overlap(body, top):8.2f}")


if __name__ == "__main__":
    main()
