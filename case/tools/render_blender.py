"""Shaded pictures of the snap-fit v2 case with every part in place, rendered by Blender (Cycles).

    case/.venv/Scripts/python.exe case/tools/render_blender.py

Exports each part as STL, then runs Blender in the background with tools/blender_scene.py.
Writes ../docs/images/case.png (assembled) and ../docs/images/case_exploded.png.
Set BLENDER to the blender.exe path if it is not the default install.
"""
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.argv = [sys.argv[0], "--snap"]

from build123d import Compound, Pos, Rectangle, export_stl, extrude  # noqa: E402

import top_v2  # noqa: E402  (applies the v2 corrections and builds the snap shells)
import case  # noqa: E402
import knob  # noqa: E402
import params as p  # noqa: E402
import parts  # noqa: E402

d = p.d
IMAGES = HERE.parent / "docs" / "images"
BLENDER = os.environ.get("BLENDER", r"C:\Program Files\Blender Foundation\Blender 5.2\blender.exe")
TMP = Path(tempfile.mkdtemp())

comps = case.components()
keys = [(kx, ky) for ky in d.KEY_Y for kx in d.KEY_X]
switches = Compound(children=[case.at(kx, ky, 0) * parts.mx_switch(keycap=False) for kx, ky in keys])
cap = Pos(0, 0, 9.4) * extrude(Rectangle(p.KEYCAP, p.KEYCAP), amount=8.5, taper=15)
keycaps = Compound(children=[case.at(kx, ky, 0) * cap for kx, ky in keys])
podium_top = top_v2.top.bounding_box().max.Z
knob_part = case.at(*d.ENC_CENTER, podium_top + knob.GAP) * knob.knob()

# name, shape, material, lift in the exploded view (mm)
items = [
    ("bottom", top_v2.bottom, "case", 0),
    ("pcb", comps["pcb"], "pcb", 16),
    ("esp32", comps["esp32"], "esp32", 16),
    ("display", comps["display"], "display", 16),
    ("encoder", comps["encoder"], "metal", 16),
    ("top", top_v2.top, "case", 40),
    ("switches", switches, "switch", 64),
    ("keycaps", keycaps, "keycap", 82),
    ("knob", knob_part, "knob", 82),
]

manifest = []
for name, shape, material, lift in items:
    f = TMP / f"{name}.stl"
    export_stl(shape, str(f), tolerance=0.02, angular_tolerance=0.15)
    manifest.append({"name": name, "file": str(f), "material": material, "lift": lift})
(TMP / "parts.json").write_text(json.dumps(manifest))

IMAGES.mkdir(parents=True, exist_ok=True)
scene = Path(__file__).resolve().parent / "blender_scene.py"
for exploded, out in ((False, "case.png"), (True, "case_exploded.png")):
    subprocess.run([BLENDER, "-b", "--factory-startup", "-P", str(scene), "--",
                    str(TMP / "parts.json"), str(IMAGES / out), "1" if exploded else "0"], check=True)
    print("wrote", IMAGES / out)
