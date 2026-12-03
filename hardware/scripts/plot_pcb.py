"""Draw the board's copper, pads, holes and outlines to a PNG for visual review.

Run with the case venv (has matplotlib) - it parses nothing itself, it reads a JSON dump
made by KiCad's Python:

    "C:/Program Files/KiCad/10.0/bin/python.exe" hardware/scripts/plot_pcb.py dump hardware/ctrlwright.kicad_pcb hardware/out/board.json
    case/.venv/Scripts/python.exe hardware/scripts/plot_pcb.py draw hardware/out/board.json hardware/out/board.png
"""
import json
import sys


def dump(pcb_path, out_path):
    import pcbnew
    from pcbnew import ToMM
    board = pcbnew.LoadBoard(pcb_path)
    data = {"tracks": [], "vias": [], "pads": [], "edges": [], "fps": [], "zones": []}
    for t in board.GetTracks():
        if t.Type() == pcbnew.PCB_VIA_T:
            data["vias"].append([ToMM(t.GetPosition().x), ToMM(t.GetPosition().y), ToMM(t.GetWidth(pcbnew.F_Cu)),
                                 t.GetNetname()])
        else:
            data["tracks"].append([ToMM(t.GetStart().x), ToMM(t.GetStart().y), ToMM(t.GetEnd().x), ToMM(t.GetEnd().y),
                                   ToMM(t.GetWidth()), board.GetLayerName(t.GetLayer()), t.GetNetname()])
    for fp in board.GetFootprints():
        bb = fp.GetBoundingBox(False)
        data["fps"].append([fp.GetReference(), ToMM(fp.GetPosition().x), ToMM(fp.GetPosition().y),
                            board.GetLayerName(fp.GetLayer()),
                            [ToMM(bb.GetLeft()), ToMM(bb.GetTop()), ToMM(bb.GetRight()), ToMM(bb.GetBottom())]])
        for p in fp.Pads():
            bbp = p.GetBoundingBox()
            layers = [n for n, l in (("F.Cu", pcbnew.F_Cu), ("B.Cu", pcbnew.B_Cu)) if p.IsOnLayer(l)]
            data["pads"].append([ToMM(bbp.GetLeft()), ToMM(bbp.GetTop()), ToMM(bbp.GetRight()), ToMM(bbp.GetBottom()),
                                 ToMM(p.GetDrillSize().x), ToMM(p.GetDrillSize().y), layers, p.GetNetname(),
                                 f"{fp.GetReference()}.{p.GetNumber()}", ToMM(p.GetPosition().x), ToMM(p.GetPosition().y)])
    for dr in board.GetDrawings():
        if dr.GetLayer() == pcbnew.Edge_Cuts and dr.Type() == pcbnew.PCB_SHAPE_T:
            data["edges"].append([ToMM(dr.GetStart().x), ToMM(dr.GetStart().y), ToMM(dr.GetEnd().x), ToMM(dr.GetEnd().y)])
    for z in board.Zones():
        for layer in (pcbnew.F_Cu, pcbnew.B_Cu):
            if not z.IsOnLayer(layer):
                continue
            polys = z.GetFilledPolysList(layer)
            for i in range(polys.OutlineCount()):
                ol = polys.Outline(i)
                pts = [[ToMM(ol.CPoint(k).x), ToMM(ol.CPoint(k).y)] for k in range(ol.PointCount())]
                holes = []
                for h in range(polys.HoleCount(i)):
                    hl = polys.Hole(i, h)
                    holes.append([[ToMM(hl.CPoint(k).x), ToMM(hl.CPoint(k).y)] for k in range(hl.PointCount())])
                data["zones"].append([board.GetLayerName(layer), pts, holes])
    json.dump(data, open(out_path, "w"))
    print("dumped", out_path)


def draw(json_path, png_path, show_zones=True):
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.patches import Circle, PathPatch, Rectangle
    from matplotlib.path import Path as MPath

    data = json.load(open(json_path))
    fig, axes = plt.subplots(1, 2, figsize=(15, 12.5))
    colors = {"F.Cu": "#c0392b", "B.Cu": "#2471a3"}
    for ax, layer in zip(axes, ("F.Cu", "B.Cu")):
        ax.set_title(f"{layer}  (both drawn as seen from the TOP)")
        if show_zones:
            for zl, pts, holes in data["zones"]:
                if zl != layer:
                    continue
                verts, codes = [], []
                for ring in [pts] + holes:
                    verts += ring + [ring[0]]
                    codes += [MPath.MOVETO] + [MPath.LINETO] * (len(ring) - 1) + [MPath.CLOSEPOLY]
                ax.add_patch(PathPatch(MPath(verts, codes), facecolor=colors[layer], alpha=0.13, edgecolor="none"))
        for x1, y1, x2, y2, w, tl, net in data["tracks"]:
            if tl == layer:
                ax.plot([x1, x2], [y1, y2], color=colors[layer], lw=max(1.0, w * 5), solid_capstyle="round")
        for l, t, r, b, dx, dy, layers, net, name, px, py in data["pads"]:
            if layer in layers:
                ax.add_patch(Rectangle((l, t), r - l, b - t, facecolor="#d4ac0d", edgecolor="k", lw=0.3, alpha=0.9))
            if dx > 0:
                ax.add_patch(Circle((px, py), dx / 2, facecolor="white", edgecolor="k", lw=0.4))
            if layer in layers and net:
                ax.text(px, py, net.replace("Net-(", "").replace(")", ""), fontsize=3.6, ha="center", va="center")
        for x, y, w, net in data["vias"]:
            ax.add_patch(Circle((x, y), w / 2, facecolor="#1e8449" if net == "GND" else "#7d3c98", edgecolor="k", lw=0.3))
        for ref, x, y, fl, bb in data["fps"]:
            ax.add_patch(Rectangle((bb[0], bb[1]), bb[2] - bb[0], bb[3] - bb[1], fill=False, edgecolor="#888", lw=0.4, ls=":"))
            ax.text(bb[0] + 0.3, bb[1] + 1.2, ref, fontsize=5, color="#444")
        for x1, y1, x2, y2 in data["edges"]:
            ax.plot([x1, x2], [y1, y2], color="k", lw=1)
        ax.set_aspect("equal")
        ax.invert_yaxis()
        ax.grid(True, lw=0.2)
    fig.tight_layout()
    fig.savefig(png_path, dpi=150)
    print("wrote", png_path)


if __name__ == "__main__":
    if sys.argv[1] == "dump":
        dump(sys.argv[2], sys.argv[3])
    else:
        draw(sys.argv[2], sys.argv[3])
