"""Render an STL (or several) to a multi-view PNG sheet so geometry can be checked without a CAD GUI.

Usage:
    .venv/Scripts/python.exe tools/preview.py out.png part1.stl [part2.stl ...]

Views: iso, top (XY), front (XZ), right (YZ). Each STL gets its own colour.
"""
import sys

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import trimesh
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

COLORS = ["#4C78A8", "#F58518", "#54A24B", "#B279A2", "#E45756", "#72B7B2"]
VIEWS = {"iso": (30, -60), "top": (90, -90), "front": (0, -90), "right": (0, 0)}


def main(out, paths):
    meshes = [trimesh.load_mesh(p) for p in paths]
    allv = np.vstack([m.vertices for m in meshes])
    lo, hi = allv.min(0), allv.max(0)
    ctr, span = (lo + hi) / 2, (hi - lo).max() / 2 * 1.05

    fig = plt.figure(figsize=(12, 10))
    light = np.array([0.3, -0.5, 0.8])
    light /= np.linalg.norm(light)
    for i, (name, (elev, azim)) in enumerate(VIEWS.items()):
        ax = fig.add_subplot(2, 2, i + 1, projection="3d")
        for j, m in enumerate(meshes):
            base = np.array(matplotlib.colors.to_rgb(COLORS[j % len(COLORS)]))
            shade = 0.45 + 0.55 * np.clip(m.face_normals @ light, 0, 1)
            fc = np.clip(base[None, :] * shade[:, None], 0, 1)
            ax.add_collection3d(Poly3DCollection(m.triangles, facecolors=fc, edgecolor="none"))
        for set_lim, c in zip((ax.set_xlim, ax.set_ylim, ax.set_zlim), ctr):
            set_lim(c - span, c + span)
        ax.set_box_aspect((1, 1, 1))
        ax.view_init(elev=elev, azim=azim)
        ax.set_title(name)
        ax.set_xlabel("X")
        ax.set_ylabel("Y")
        ax.set_zlabel("Z")
    size = hi - lo
    fig.suptitle(f"bbox {size[0]:.1f} x {size[1]:.1f} x {size[2]:.1f} mm  |  " + ", ".join(paths), fontsize=9)
    fig.tight_layout()
    fig.savefig(out, dpi=90)
    print("wrote", out)


if __name__ == "__main__":
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2:])
