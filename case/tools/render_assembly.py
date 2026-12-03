"""Pictures of the whole snap-fit v2 assembly with the switches in place.

    case/.venv/Scripts/python.exe case/tools/render_assembly.py

Writes out/assembly_iso.png (assembled), out/assembly_exploded.png and out/assembly_section.png
(cut through the middle key column, showing how a switch sits in the plate and the hot-swap socket).
"""
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(HERE))
sys.argv = [sys.argv[0], "--snap"]

import matplotlib  # noqa: E402

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
import numpy as np  # noqa: E402
import trimesh  # noqa: E402
from build123d import Compound, Pos, export_stl  # noqa: E402
from mpl_toolkits.mplot3d.art3d import Poly3DCollection  # noqa: E402

import top_v2  # noqa: E402  (applies the v2 corrections and builds the snap shells)
import case  # noqa: E402
import params as p  # noqa: E402
import parts  # noqa: E402

d = p.d
OUT = HERE / "out"
TMP = Path(tempfile.mkdtemp())


def mesh(shape, name):
    f = TMP / f"{name}.stl"
    export_stl(shape, str(f), tolerance=0.05, angular_tolerance=0.4)
    return trimesh.load_mesh(f)


comps = case.components()
switches = Compound(children=[case.at(kx, ky, 0) * parts.mx_switch(keycap=False) for ky in d.KEY_Y for kx in d.KEY_X])
items = [  # name, shape, colour, lift in the exploded view
    ("bottom", top_v2.bottom, "#3b3f46", 0),
    ("pcb", comps["pcb"], "#1f6e3a", 14),
    ("esp32", comps["esp32"], "#2d5fa8", 14),
    ("display", comps["display"], "#1d3d7a", 14),
    ("encoder", comps["encoder"], "#8a8f99", 14),
    ("top", top_v2.top, "#e07b1f", 34),
    ("switches", switches, "#6fc7d6", 58),
]
meshes = [(n, mesh(s, n), c, lift) for n, s, c, lift in items]
LIGHT = np.array([0.3, -0.6, 0.75]) / np.linalg.norm([0.3, -0.6, 0.75])


def draw3d(path, exploded, title):
    fig = plt.figure(figsize=(10, 10))
    ax = fig.add_subplot(projection="3d")
    tris, cols = [], []
    for _, m, colour, lift in meshes:      # one collection, so faces of different parts are depth-sorted together
        tris.append(m.triangles + np.array([0, 0, lift if exploded else 0]))
        base = np.array(matplotlib.colors.to_rgb(colour))
        shade = 0.4 + 0.6 * np.clip(m.face_normals @ LIGHT, 0, 1)
        cols.append(np.clip(base * shade[:, None], 0, 1))
    tri = np.vstack(tris)
    ax.add_collection3d(Poly3DCollection(tri, facecolors=np.vstack(cols), edgecolor="none"))
    v = tri.reshape(-1, 3)
    ctr, span = (v.min(0) + v.max(0)) / 2, (v.max(0) - v.min(0)).max() / 2 * 0.8
    for set_lim, c in zip((ax.set_xlim, ax.set_ylim, ax.set_zlim), ctr):
        set_lim(c - span, c + span)
    ax.set_box_aspect((1, 1, 1))
    ax.view_init(elev=28, azim=-125)
    ax.set_axis_off()
    ax.set_title(title, fontsize=13)
    fig.savefig(path, dpi=110, bbox_inches="tight")
    plt.close(fig)


def section(path):
    x = d.KEY_X[1]
    fig, ax = plt.subplots(figsize=(13, 6.5))
    for name, m, colour, _ in meshes:
        s = m.section(plane_origin=[x, 0, 0], plane_normal=[1, 0, 0])
        if s is None:
            continue
        for poly in s.discrete:
            ax.fill(poly[:, 1], poly[:, 2], color=colour, alpha=0.9, lw=0.3, ec="k")
    ax.set_aspect("equal")
    ax.set_xlim(-108, -38)
    ax.set_ylim(-13, 14)
    ax.grid(alpha=0.25)
    ax.set_xlabel("y (mm)")
    ax.set_ylabel("z (mm), 0 = PCB top")
    ax.set_title("Cut through the middle key column (front of the pad on the left)")
    ky = -d.KEY_Y[2]
    ax.annotate("", xy=(ky + 11.5, p.PLATE_TOP), xytext=(ky + 11.5, 0), arrowprops=dict(arrowstyle="<->"))
    ax.text(ky + 12.2, 2.2, "5.0 mm\nPCB top to\nplate top", fontsize=8)
    ax.annotate("switch flange rests ON the plate,\nclips snap UNDER it (plate 1.5 mm)", xy=(ky - 7.8, p.PLATE_TOP),
                xytext=(ky - 4, 12), fontsize=8, arrowprops=dict(arrowstyle="->"))
    ax.annotate("switch bottom touches the PCB", xy=(-d.KEY_Y[1], 0.1), xytext=(-d.KEY_Y[1] - 6, -6),
                fontsize=8, arrowprops=dict(arrowstyle="->"))
    ax.annotate("hot-swap socket under the PCB", xy=(-d.KEY_Y[0] - 4, -p.PCB_T - 1), xytext=(-d.KEY_Y[0] - 2, -10),
                fontsize=8, arrowprops=dict(arrowstyle="->"))
    fig.savefig(path, dpi=120, bbox_inches="tight")
    plt.close(fig)


if __name__ == "__main__":
    draw3d(OUT / "assembly_iso.png", False, "Assembled (snap v2): switches pushed in after the top is closed")
    draw3d(OUT / "assembly_exploded.png", True, "Exploded: bottom, PCB with ESP32 / display / encoder, top, switches")
    section(OUT / "assembly_section.png")
    print("wrote out/assembly_iso.png, out/assembly_exploded.png, out/assembly_section.png")
