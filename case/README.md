# CtrlWright case (draft 2, for PCB rev 1.1)

Two printed parts, 64.8 × 104.8 mm. Heights: 16.2 mm at the key plate, 20 mm at the display deck, 24 mm at the round podium under the knob.

```bash
.venv/Scripts/python.exe parts.py    # part models -> ../hardware/lib/3d/*.step
.venv/Scripts/python.exe case.py     # out/top.* out/bottom.* out/assembly.step + fit checks
.venv/Scripts/python.exe tools/preview.py out/preview_top.png out/top.stl
```

- [params.py](params.py) holds every case dimension. Board geometry is imported from `../hardware/scripts/design.py`.
- [case.py](case.py) builds the shells and checks them against the parts. Current result: zero overlap with the PCB, ESP32, display, encoder and switches.
- Open `out/assembly.step` in Fusion to see the case with all parts in place. `out/top.stl` and `out/bottom.stl` go to the slicer.

## How it goes together

- **Bottom shell**: tray with the USB-C opening in the rear wall. The PCB rests on a step along three walls and on six posts. Two small holes in the floor reach the ESP32's BOOT and RESET buttons.
- **Top shell**: switch plate (1.5 mm, 14.1 mm cut-outs) plus a raised deck with the display window, and a round podium that covers the encoder module. The encoder's threaded neck comes through the podium; its nut clamps the module in place.
- 4 × M2 × 12 screws go in from below, through the PCB, and self-tap into the top shell.

## Printing

- Bottom: as modelled, no supports.
- Top: right side up, supports from the build plate only (the underside is hidden).
- 0.2 mm layers, 3 walls. PETG or PLA.

## Measure before printing (values in `params.py` marked MEASURE)

These are estimates. The **PCB does not depend on them**, only the case does.

| Parameter | Meaning | Estimate |
|---|---|---|
| `DISP_ACTIVE_FROM_PINS` | pin row centre → centre of the lit screen area | 20.0 mm |
| `d.DISP_HEADER_TO_EDGE` (in design.py) | pin row centre → nearest display board edge | 2.0 mm |
| `d.DISP_BOARD` (in design.py) | display board width × height | 27.78 × 39.22 mm |
| `DISP_PCB_T + DISP_LCD_T` | display thickness, board bottom → glass top | 3.7 mm |
| `ESP_STACK` | ESP32: pin-header plastic + board + USB-C shell | 6.84 mm |
| `BUTTON_HOLES` | BOOT / RESET button positions | from a photo |
| `d.ENC_SHAFT_FROM_PINS` (in design.py) | encoder module: pin row → centre of the shaft | 10 mm |
| `d.ENC_BOARD_D` (in design.py) | encoder module: board diameter | 26 mm |
| `ENC_BODY`, `ENC_BUSH_D` | encoder body height above its board, thread diameter | 6.6 mm, 7 mm |

## Bottom shell variant with more room under the USB connector

`bottom_new.py` writes `out/bottom_new.stl` / `.step`: the same bottom shell with a 1 mm deep pocket in the floor
under the ESP32's USB-C receptacle (12.8 × 7.4 mm, behind the rear wall). It gives the connector 1.5 mm of room
instead of 0.4 mm, so it still fits if the real ESP32 stack is a little taller than estimated, and it removes most
of the ledge seen through the USB opening. The floor is 1.3 mm thick there. Print this one instead of `bottom.stl`.

## Snap-fit variant (no screws needed)

`snap.py` writes `out/top_snap.stl` / `.step` and `out/bottom_snap.stl` / `.step` (the bottom includes the USB
pocket from `bottom_new`). The originals are untouched; print both snap parts together, they do not mix with the
screwed ones.

- Side walls are 3 mm instead of 2 mm (`SNAP_WALL` in `snap.py`), so the case is 66.8 × 106.8 mm. The inside is unchanged.
- At the seam the wall is split in two (about 1.4 mm each): the bottom gets a 3 mm tall outer skirt, the top slides down inside it.
- Six wedge-shaped bumps on the top (2 per long side, 1 front, 1 rear) click into grooves in the skirt.
  `out/snap_section.png` shows the joint in section.
- The screw holes are unchanged, so M2 × 12 screws can still be added if the snap is too loose.
- Tuning in `snap.py`: `BUMP_H` (0.35 mm) sets how tight it is; `FIT` (0.15 mm) is the sliding gap. If it does not
  go together, lower `BUMP_H` or raise `FIT`; if it falls apart, raise `BUMP_H`.
- To open: pull the skirt outward at a long side with a fingernail or plastic pry tool and lift the top.
- PETG suits the snaps better than PLA (PLA works, but its bumps wear out after many openings).

## Top shell v2 (after the first test print)

`top_v2.py` writes `out/top_v2.*` (screwed, use with `bottom_new`); `top_v2.py --snap` writes `out/top_snap_v2.*`
(use with `bottom_snap`). The PCB is unchanged; only the case follows the real parts:

- Encoder module: shaft measured 8.0 mm from the centre of the pin row (10 mm was assumed). The knob hole and
  podium move 2 mm towards the keys, to PCB (44.9, 29.0). The podium is now 0.85 mm from the first key cap.
- Display: the window moves 4 mm up (window centre at PCB y 18.6), as measured on the first print.
- Switches are standard MX size and need no change. **Assembly order**: PCB into the bottom, close the top, then
  push the switches through the plate into the hot-swap sockets. The plate cannot go over switches that are
  already in the sockets, because a switch's top housing (about 15.6 mm) is wider than the plate hole (14 mm).

## Knob

`knob.py` writes `out/knob.stl` / `.step`: a 19 mm push-on knob, 17.4 mm tall, that covers the whole shaft and the
threaded bushing (and its nut), stopping 2 mm above the podium so the push button (1.5 mm travel) still has room.
`out/knob_section.png` shows it on the encoder.

- D-shaped hole (6.3 mm, flat at 4.7 mm) over the top 5 mm of the shaft, round below; it is a push fit.
- Print it upside down (top face on the bed), no supports.
- Too loose: lower `BORE_D` / `FLAT_W` by 0.1. Too tight: raise them. Wrong height: set `SHAFT_ABOVE_PODIUM`
  to the measured distance from the podium top to the shaft tip (now 17.8 mm, measured).

## Pictures

`tools/render_blender.py` renders the snap-fit v2 case with every part, keycaps and the knob in Blender (Cycles) and writes `../docs/images/case.png` and `case_exploded.png`. It needs Blender 5.2; set `BLENDER` to `blender.exe` if it is installed somewhere else. `tools/render_assembly.py` draws quicker matplotlib previews and the cross-section `out/assembly_section.png`.
