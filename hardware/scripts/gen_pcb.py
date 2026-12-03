"""Generate hardware/ctrlwright.kicad_pcb (placement, routing, ground pours) from design.py.

Run with KiCad's bundled Python:
    "C:/Program Files/KiCad/10.0/bin/python.exe" hardware/scripts/gen_pcb.py

Routing plan (2 layers, the only vias are one per diode plus ground stitching):
  * B.Cu  column trunks, switch->diode links, the three column lines into the ESP32, +3V3
  * F.Cu  row trunks + their risers along the right edge, display bus, encoder lines
  * GND   poured on both layers
"""
import math
import os
import sys
from pathlib import Path

import pcbnew
from pcbnew import FromMM, VECTOR2I

sys.path.insert(0, str(Path(__file__).resolve().parent))
import design as d  # noqa: E402

HW = Path(__file__).resolve().parent.parent
OUT = HW / f"{d.PROJECT}.kicad_pcb"
KICAD_FP = Path(os.environ.get("KICAD10_FOOTPRINT_DIR", r"C:\Program Files\KiCad\10.0\share\kicad\footprints"))

TW = 0.25      # signal track
PW = 0.45      # power track
VIA_D, VIA_H = 0.8, 0.4       # 0.2 mm annular ring (0.6/0.3 drew a JLC DFM warning)
SILK_W = 0.15                 # minimum silkscreen stroke JLCPCB prints reliably
F, B = pcbnew.F_Cu, pcbnew.B_Cu


# Where the board's top-left corner sits on the KiCad page (keeps it inside the drawing sheet and
# away from printer margins). Every coordinate in this script is relative to that corner.
ORIGIN = (100.0, 50.0)


def mm(x, y):
    return VECTOR2I(FromMM(float(x) + ORIGIN[0]), FromMM(float(y) + ORIGIN[1]))


class Builder:
    def __init__(self):
        if OUT.exists():
            OUT.unlink()
        self.board = pcbnew.NewBoard(str(OUT))
        self.nets = {}
        self.fps = {}
        for name in d.all_nets():
            ni = pcbnew.NETINFO_ITEM(self.board, name)
            self.board.Add(ni)
            self.nets[name] = ni

    # ------------------------------------------------------------ outline
    def outline(self):
        w, h, r = d.BOARD_W, d.BOARD_H, d.CORNER_R
        k = r * (1 - 0.70710678)

        def seg(a, b):
            s = pcbnew.PCB_SHAPE(self.board)
            s.SetShape(pcbnew.SHAPE_T_SEGMENT)
            s.SetStart(mm(*a)); s.SetEnd(mm(*b))
            s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(FromMM(0.1))
            self.board.Add(s)

        def arc(a, m, b):
            s = pcbnew.PCB_SHAPE(self.board)
            s.SetShape(pcbnew.SHAPE_T_ARC)
            s.SetArcGeometry(mm(*a), mm(*m), mm(*b))
            s.SetLayer(pcbnew.Edge_Cuts); s.SetWidth(FromMM(0.1))
            self.board.Add(s)

        seg((r, 0), (w - r, 0)); arc((w - r, 0), (w - k, k), (w, r))
        seg((w, r), (w, h - r)); arc((w, h - r), (w - k, h - k), (w - r, h))
        seg((w - r, h), (r, h)); arc((r, h), (k, h - k), (0, h - r))
        seg((0, h - r), (0, r)); arc((0, r), (k, k), (r, 0))

    # ------------------------------------------------------------ footprints
    def place(self, part, x, y, rot=0, flip=None):
        lib, name = part["footprint"].split(":")
        libdir = HW / "lib" / "ctrlwright.pretty" if lib == "ctrlwright" else KICAD_FP / f"{lib}.pretty"
        fp = pcbnew.FootprintLoad(str(libdir), name)
        if fp is None:
            raise RuntimeError(f"footprint not found: {part['footprint']}")
        fp.SetFPID(pcbnew.LIB_ID(lib, name))
        fp.SetReference(part["ref"])
        fp.SetValue(part["value"])
        fp.SetPosition(mm(x, y))
        self.board.Add(fp)
        if flip is not None:
            fp.Flip(fp.GetPosition(), flip)
        if rot:
            fp.SetOrientationDegrees(rot)
        fp.SetPath(pcbnew.KIID_PATH(f"/{d.uid('sym', part['ref'])}"))
        fp.SetSheetname("/")
        fp.SetSheetfile(f"{d.PROJECT}.kicad_sch")
        for pad in fp.Pads():
            num = pad.GetNumber()
            net = part["nets"].get(num)
            if net is None and num in part["nets"] and part["ref"] == "U1":
                # pins with a no-connect flag still get KiCad's single-pad net so PCB and schematic agree
                net = d.nc_net_name("U1", d.ESP_PINS[int(num)], num)
                if net not in self.nets:
                    ni = pcbnew.NETINFO_ITEM(self.board, net)
                    self.board.Add(ni)
                    self.nets[net] = ni
            if net:
                pad.SetNet(self.nets[net])
        self.fps[part["ref"]] = fp
        return fp

    def pad(self, ref, num):
        """Position (mm) of a pad; for multi-pad numbers returns the first."""
        for p in self.fps[ref].Pads():
            if p.GetNumber() == str(num):
                pos = p.GetPosition()
                return (round(pcbnew.ToMM(pos.x) - ORIGIN[0], 4), round(pcbnew.ToMM(pos.y) - ORIGIN[1], 4))
        raise KeyError((ref, num))

    # ------------------------------------------------------------ copper
    def track(self, net, layer, pts, width=TW, chamfer=0.5):
        """Polyline track. Right-angle corners get a 45-degree chamfer."""
        pts = [(float(x), float(y)) for x, y in pts]
        out = [pts[0]]
        for i in range(1, len(pts) - 1):
            p0, p1, p2 = pts[i - 1], pts[i], pts[i + 1]
            l1 = max(abs(p1[0] - p0[0]), abs(p1[1] - p0[1]))
            l2 = max(abs(p2[0] - p1[0]), abs(p2[1] - p1[1]))
            ortho = (p0[0] == p1[0] or p0[1] == p1[1]) and (p1[0] == p2[0] or p1[1] == p2[1])
            c = min(chamfer, l1 / 2, l2 / 2)
            if ortho and c > 0.05:
                u1 = ((p0[0] - p1[0]) / l1, (p0[1] - p1[1]) / l1)
                u2 = ((p2[0] - p1[0]) / l2, (p2[1] - p1[1]) / l2)
                out.append((p1[0] + u1[0] * c, p1[1] + u1[1] * c))
                out.append((p1[0] + u2[0] * c, p1[1] + u2[1] * c))
            else:
                out.append(p1)
        out.append(pts[-1])
        for a, b in zip(out, out[1:]):
            if a == b:
                continue
            t = pcbnew.PCB_TRACK(self.board)
            t.SetStart(mm(*a)); t.SetEnd(mm(*b))
            t.SetWidth(FromMM(width)); t.SetLayer(layer); t.SetNet(self.nets[net])
            self.board.Add(t)

    def via(self, net, x, y):
        v = pcbnew.PCB_VIA(self.board)
        v.SetViaType(pcbnew.VIATYPE_THROUGH)
        v.SetPosition(mm(x, y))
        v.SetLayerPair(F, B)
        v.SetDrill(FromMM(VIA_H))
        try:
            v.SetWidth(F, FromMM(VIA_D))
        except TypeError:
            v.SetWidth(FromMM(VIA_D))
        v.SetNet(self.nets[net])
        self.board.Add(v)

    def zone(self, net, layer, name):
        z = pcbnew.ZONE(self.board)
        z.SetNet(self.nets[net])
        z.SetLayer(layer)
        z.SetZoneName(name)
        o = z.Outline()
        o.NewOutline()
        for x, y in ((0, 0), (d.BOARD_W, 0), (d.BOARD_W, d.BOARD_H), (0, d.BOARD_H)):
            o.Append(FromMM(x + ORIGIN[0]), FromMM(y + ORIGIN[1]))
        z.SetLocalClearance(FromMM(0.3))
        z.SetMinThickness(FromMM(0.25))
        z.SetPadConnection(pcbnew.ZONE_CONNECTION_THERMAL)
        z.SetThermalReliefGap(FromMM(0.4))
        z.SetThermalReliefSpokeWidth(FromMM(0.5))
        z.SetIslandRemovalMode(pcbnew.ISLAND_REMOVAL_MODE_ALWAYS)
        self.board.Add(z)

    def text(self, s, x, y, layer, size=0.8, rot=0, justify="center"):
        t = pcbnew.PCB_TEXT(self.board)
        t.SetText(s)
        t.SetPosition(mm(x, y))
        t.SetLayer(layer)
        t.SetTextSize(VECTOR2I(FromMM(size), FromMM(size)))
        t.SetTextThickness(FromMM(max(SILK_W, size * 0.15)))
        t.SetHorizJustify({"center": pcbnew.GR_TEXT_H_ALIGN_CENTER, "left": pcbnew.GR_TEXT_H_ALIGN_LEFT,
                           "right": pcbnew.GR_TEXT_H_ALIGN_RIGHT}[justify])
        if layer in (pcbnew.B_SilkS, pcbnew.B_Fab):
            t.SetMirrored(True)
        if rot:
            t.SetTextAngleDegrees(rot)
        self.board.Add(t)


def build():
    b = Builder()
    b.outline()
    parts = {p["ref"]: p for p in d.components()}
    kx, ky = d.KEY_X, d.KEY_Y

    # ---------------------------------------------------------------- placement
    b.place(parts["U1"], *d.ESP_CENTER, flip=pcbnew.FLIP_DIRECTION_LEFT_RIGHT)
    b.place(parts["DS1"], *d.DISP_HEADER)
    # encoder module, turned clockwise by ENC_ANGLE (KiCad angles are counter-clockwise)
    b.place(parts["ENC1"], *d.ENC_HEADER, rot=-d.ENC_ANGLE)
    for r in range(3):
        for c in range(3):
            n = d.key_index(r, c)
            b.place(parts[f"SW{n}"], kx[c], ky[r])
            b.place(parts[f"D{n}"], kx[c] + 2.0, ky[r] + 4.5, flip=pcbnew.FLIP_DIRECTION_TOP_BOTTOM)
    for i, (x, y) in enumerate(d.HOLES):
        fp = b.place(parts[f"H{i + 1}"], x, y)
        fp.Reference().SetVisible(False)

    # sanity: what the generator assumes about orientations
    def near(p, q, tol=0.02):
        return abs(p[0] - q[0]) < tol and abs(p[1] - q[1]) < tol

    ex, ey = d.ESP_CENTER
    assert near(b.pad("U1", 18), (ex - 7.62, ey - 10.16)), b.pad("U1", 18)   # 5V top-left seen from the top
    assert near(b.pad("U1", 1), (ex + 7.62, ey - 10.16)), b.pad("U1", 1)     # TX top-right
    assert b.fps["U1"].GetLayer() == B
    assert near(b.pad("D1", 1), (kx[0] + 0.35, ky[0] + 4.5)), b.pad("D1", 1)  # cathode on the left
    assert b.fps["D1"].GetLayer() == B
    hx, hy = d.ENC_HEADER
    ca, sa = math.cos(math.radians(d.ENC_ANGLE)), math.sin(math.radians(d.ENC_ANGLE))
    assert near(b.pad("ENC1", 1), (hx - 5.08 * ca, hy - 5.08 * sa)), b.pad("ENC1", 1)     # GND end
    assert near(b.pad("ENC1", 5), (hx + 5.08 * ca, hy + 5.08 * sa)), b.pad("ENC1", 5)
    assert near(b.pad("DS1", 1), (d.DISP_HEADER[0] - 7.62, d.DISP_HEADER[1]))

    # ---------------------------------------------------------------- key matrix
    for r in range(3):
        for c in range(3):
            n = d.key_index(r, c)
            mid = f"Net-(D{n}-A)"
            p2 = b.pad(f"SW{n}", 2)
            a = b.pad(f"D{n}", 2)
            k = b.pad(f"D{n}", 1)
            xr = kx[c] + 7.0
            b.track(mid, B, [p2, (xr, p2[1]), (xr, a[1]), a])                 # switch -> diode anode
            b.track(f"ROW{r}", B, [k, (k[0], ky[r] + 6.5)])                   # cathode -> via
            b.via(f"ROW{r}", k[0], ky[r] + 6.5)
            b.via("GND", kx[c] - 2.0, ky[r] + 8.5)                            # ground stitching

    for c in range(3):                                                        # column trunks (B.Cu)
        b.track(f"COL{c}", B, [b.pad(f"SW{d.key_index(r, c)}", 1) for r in range(3)])

    # columns into the ESP32 (B.Cu), nested so nothing crosses
    col_pin = {0: 2, 1: 3, 2: 4}
    # the three column lanes go up between the pins of the encoder module's header (one lane per gap)
    chan_x = {c: d.ENC_HEADER[0] + (c - 1.5) * 2.54 for c in range(3)}
    band_y = {0: 41.2, 1: 42.0, 2: 42.8}
    for c in range(3):
        start = b.pad(f"SW{d.key_index(0, c)}", 1)
        pin = b.pad("U1", col_pin[c])
        pts = [start]
        if c in band_y:
            pts += [(start[0], band_y[c]), (chan_x[c], band_y[c])]
        pts += [(chan_x[c], pin[1]), pin]
        b.track(f"COL{c}", B, pts)

    # row trunks + risers along the right edge (F.Cu)
    row_pin = {0: 7, 1: 6, 2: 5}
    for r in range(3):
        yt = ky[r] + 6.5
        xr = 56.3 + 0.7 * r
        pin = b.pad("U1", row_pin[r])
        b.track(f"ROW{r}", F, [(kx[0] + 0.35, yt), (kx[1] + 0.35, yt), (kx[2] + 0.35, yt), (xr, yt), (xr, pin[1]), pin])

    # ---------------------------------------------------------------- encoder module
    e_s1, e_s2, e_key, e_5v = (b.pad("ENC1", n) for n in (2, 3, 4, 5))
    p = b.pad("U1", 8)                                      # S1 -> IO6: straight up, then right
    b.track("ENC_A", F, [e_s1, (e_s1[0], p[1]), p], chamfer=0.8)
    p = b.pad("U1", 9)                                      # S2 -> IO7: straight up, then right
    b.track("ENC_B", F, [e_s2, (e_s2[0], p[1]), p], chamfer=0.8)
    p = b.pad("U1", 10)                                     # KEY -> IO8: loops under the pin row and up the west side
    loop_x = 36.2
    b.track("ENC_SW", F, [e_key, (e_key[0], e_key[1] + 2.2), (loop_x, e_key[1] + 2.2),
                          (loop_x, p[1] + (p[0] - loop_x)), p], chamfer=0.6)

    # ---------------------------------------------------------------- display bus (F.Cu) and power
    for ds_pin, u_pin, net in ((7, 15, "TFT_BLK"), (6, 14, "TFT_DC"), (5, 13, "TFT_RES"),
                               (4, 12, "TFT_SDA"), (3, 11, "TFT_SCK")):
        s, e = b.pad("DS1", ds_pin), b.pad("U1", u_pin)
        b.track(net, F, [s, (s[0], e[1]), e], chamfer=0.8)
    s, e = b.pad("DS1", 2), b.pad("U1", 16)
    b.track("+3V3", B, [s, (s[0], e[1]), e], width=PW, chamfer=0.8)
    # the encoder module's "5V" pin joins the 3V3 run
    # (around the outside of the KEY loop on the front, then through a via to the 3V3 run on the back)
    v33 = (35.3, 26.0)
    b.track("+3V3", F, [e_5v, (e_5v[0], e_5v[1] + 3.0), (v33[0], e_5v[1] + 3.0), v33], width=PW)
    b.via("+3V3", *v33)
    b.track("+3V3", B, [v33, (v33[0], e[1])], width=PW)

    for x, y in ((8.0, 30.0), (49.5, 15.0), (8.0, 43.6), (28.0, 24.0), (53.5, 39.3)):
        b.via("GND", x, y)

    # ---------------------------------------------------------------- ground pours
    b.zone("GND", F, "GND_F")
    b.zone("GND", B, "GND_B")

    # ---------------------------------------------------------------- silkscreen
    FS, BS = pcbnew.F_SilkS, pcbnew.B_SilkS
    for n in range(10, 19):                                   # left column seen from the top
        x, y = b.pad("U1", n)
        b.text(d.ESP_PINS[n].replace("IO", ""), x - 1.3, y, FS, 0.8, justify="right")
    for n in range(1, 10):
        x, y = b.pad("U1", n)
        b.text(d.ESP_PINS[n].split("/")[0].replace("IO", ""), x - 1.3, y, FS, 0.8, justify="right")
    b.text("ESP32-S3 UNDER", ex, ey - 1.2, FS, 0.9)
    b.text("USB THIS EDGE", ex, ey + 0.6, FS, 0.9)
    for r in range(3):
        for c in range(3):
            b.text(f"K{d.key_index(r, c)}", kx[c] + 4.4, ky[r] + 2.2, FS, 1.0)
    b.text(f"CtrlWright  rev {d.REV}", 16.0, 33.5, BS, 1.4)
    b.text("3x3 MX hot-swap / encoder module / ST7789", 16.0, 36.1, BS, 0.8)
    b.text("COL: RX,1,2  ROW: 5,4,3  ENC: 6,7,8  TFT: 9-13", 16.0, 37.9, BS, 0.8)
    b.text("TRIM PINS", ex, ey + 2.4, FS, 0.8)

    # stock KiCad footprints draw their silkscreen 0.12 mm wide: thicken every silkscreen stroke to SILK_W
    for fp in b.board.GetFootprints():
        items = list(fp.GraphicalItems()) + list(fp.GetFields())
        for item in items:
            if item.GetLayer() not in (FS, BS):
                continue
            if isinstance(item, pcbnew.PCB_SHAPE):
                if item.GetWidth() < FromMM(SILK_W):
                    item.SetWidth(FromMM(SILK_W))
            elif hasattr(item, "SetTextThickness") and item.GetTextThickness() < FromMM(SILK_W):
                item.SetTextThickness(FromMM(SILK_W))

    # ---------------------------------------------------------------- design rules + fill + save
    bds = b.board.GetDesignSettings()
    bds.m_MinClearance = FromMM(0.15)
    bds.m_TrackMinWidth = FromMM(0.15)
    bds.m_ViasMinSize = FromMM(0.5)
    bds.m_MinThroughDrill = FromMM(0.3)
    bds.m_CopperEdgeClearance = FromMM(0.3)
    bds.m_HoleClearance = FromMM(0.25)
    bds.m_HoleToHoleMin = FromMM(0.25)
    try:
        nc = bds.m_NetSettings.GetDefaultNetclass()
        nc.SetClearance(FromMM(0.2)); nc.SetTrackWidth(FromMM(TW))
        nc.SetViaDiameter(FromMM(VIA_D)); nc.SetViaDrill(FromMM(VIA_H))
    except Exception as exc:                                   # API differs between versions
        print("netclass defaults not set:", exc)

    pcbnew.ZONE_FILLER(b.board).Fill(b.board.Zones())
    pcbnew.SaveBoard(str(OUT), b.board)
    print("saved", OUT)
    print("footprints:", len(b.board.GetFootprints()), "tracks+vias:", len(b.board.GetTracks()),
          "nets:", b.board.GetNetCount())


if __name__ == "__main__":
    build()
