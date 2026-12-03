# Tooling: how this project is built

This file covers which tools exist on this machine, where they are, and how Claude (or you) drives each one.
The project has three parts. Each one has its own toolchain:

| Part | Tool | How it is driven |
|---|---|---|
| PCB (schematic, layout, Gerbers) | **KiCad 10.0.8** | Scripts using KiCad's bundled Python (`pcbnew`) and `kicad-cli`. KiCad MCP server is optional. |
| Case (3D, printable) | **build123d** (Python code-CAD) → STEP/STL; **Fusion** to view/edit | Python scripts in `case/`. Fusion MCP server is optional. |
| Firmware (ESP32-S3) | **PlatformIO** (espressif32 6.12.0, Arduino) | `pio run` / `pio run -t upload` |

The scripted route is the primary one because it is reproducible: every board and case is regenerated from source files, diffable, and checked headlessly (DRC, renders).
The MCP servers add live, interactive control of the KiCad and Fusion GUIs on top of that.

---

## 1. KiCad 10 (PCB)

### Installed

| What | Where |
|---|---|
| KiCad 10.0.8 (new, installed via `winget install KiCad.KiCad`) | `C:\Program Files\KiCad\10.0\` |
| KiCad 8.0.7 (old, left untouched) | `D:\KiCAD\` |
| `kicad-cli` | `C:\Program Files\KiCad\10.0\bin\kicad-cli.exe` |
| Bundled Python 3.11 with `pcbnew` | `C:\Program Files\KiCad\10.0\bin\python.exe` |
| Stock libraries | `C:\Program Files\KiCad\10.0\share\kicad\{symbols,footprints,3dmodels}` |
| User config | `%APPDATA%\kicad\10.0\` |

On first launch KiCad 10 offers to import your 8.0 settings. Accepting is fine. The project files will be KiCad 10 format, so open them with 10, not 8.

### How Claude uses it (no GUI needed)

```bash
K="/c/Program Files/KiCad/10.0/bin"
"$K/python.exe" hardware/scripts/build_pcb.py          # generate/modify the board with pcbnew
"$K/kicad-cli.exe" sch erc  -o erc.rpt  hardware/ctrlwright.kicad_sch
"$K/kicad-cli.exe" pcb drc  -o drc.rpt  hardware/ctrlwright.kicad_pcb
"$K/kicad-cli.exe" pcb render --side top --perspective -w 1200 --height 900 -o render.png hardware/ctrlwright.kicad_pcb
"$K/kicad-cli.exe" pcb export gerbers -o fab/gerbers/ hardware/ctrlwright.kicad_pcb
"$K/kicad-cli.exe" pcb export drill   -o fab/gerbers/ hardware/ctrlwright.kicad_pcb
"$K/kicad-cli.exe" pcb export step    -o case/ref/pcb.step hardware/ctrlwright.kicad_pcb   # PCB as 3D model for the case
"$K/kicad-cli.exe" sch export pdf     -o docs/schematic.pdf hardware/ctrlwright.kicad_sch
```

- `pcb render` produces a PNG that Claude reads to check the layout visually.
- `pcb export step` is the bridge to the case: the case script imports the real PCB with its components.
- `kicad-cli` prints its messages in Hungarian (it follows your system locale). That is harmless.
- All of the above was smoke-tested on 2026-11-14: a board generated from Python passed DRC, rendered, and exported Gerbers.

### Footprint notes for this build

| Part | Footprint |
|---|---|
| MX switch reference | stock `Button_Switch_Keyboard:SW_Cherry_MX_1.00u_PCB` (no hot-swap version ships with KiCad) |
| Kailh MX hot-swap socket | **custom**, project library `hardware/lib/ctrlwright.pretty` (to be made from the Kailh CPG151101S11 datasheet) |
| Rotary encoder EC11 | stock `Rotary_Encoder:RotaryEncoder_Alps_EC11E-Switch_Vertical_H20mm` |
| ESP32-S3 Super Mini | **custom**, project library (2×8 pin module, dimensions measured from the board) |
| TFT (ST7789) | custom header footprint matching the module's pin row |

---

## 2. Case: build123d + Fusion

### Installed

| What | Where |
|---|---|
| Python 3.12 venv with `build123d 0.13`, `trimesh`, `matplotlib`, `numpy` | `case/.venv/` (made with `uv`) |
| Preview renderer (STL → 4-view PNG) | `case/tools/preview.py` |
| Autodesk Fusion (build 2704.1.53) | already installed |
| FreeCAD 1.0.2, Blender 5.2 | already installed (backup viewers; Blender also has an MCP connected) |

### How Claude uses it

```bash
cd case
.venv/Scripts/python.exe case.py                     # writes out/*.step and out/*.stl
.venv/Scripts/python.exe tools/preview.py out/preview.png out/bottom.stl out/top.stl
```

- Units in build123d are **millimetres**.
- STEP files open directly in Fusion (Upload or File → Open). That is where you can inspect, tweak, or make print-ready changes.
- STL files go straight to the slicer.
- Recreating the parametric source in Fusion's own timeline is not needed. The build123d script is the source of truth.

### Fusion MCP (optional, live control of Fusion)

Server: [faust-machines/fusion360-mcp-server](https://github.com/faust-machines/fusion360-mcp-server) (MIT, about 93 tools: sketches, extrude, fillet, shell, export STEP/STL, `render_view` screenshots, `execute_code`).
It has two halves:

1. **A Fusion add-in** that listens on `localhost:9876`. It lives in `%APPDATA%\Autodesk\Autodesk Fusion 360\API\AddIns\Fusion360MCP`.
2. **The MCP server** that Claude launches: `uvx fusion360-mcp-server --mode socket`.

Notes: Fusion API units are **centimetres**. Run one operation per call. `ping` checks the link.
Status: **not active yet**. See "Pending setup" below.

---

## 3. Firmware: PlatformIO

| What | Where |
|---|---|
| PlatformIO Core 6.1.19 | `C:\Users\barnu\.pyenv\pyenv-win\versions\3.11.9\Scripts\platformio.exe` |
| Core dir (platforms, toolchains) | `D:\.platformio` |
| Platform | `espressif32@6.12.0` (Arduino-ESP32 2.0.x) |

```bash
cd firmware
pio run                 # build
pio run -t upload       # flash over USB (CDC auto-reset; hold BOOT + tap RST if the board is wedged)
pio device monitor      # serial
```

If `pio` crashes with `UnicodeEncodeError`, set `PYTHONIOENCODING=utf-8` first. That is a Windows console encoding issue.

**Bluetooth:** the ESP32-S3 has **BLE only, no Classic Bluetooth**. Wireless means BLE HID (HID-over-GATT), using the NimBLE-Arduino library. Windows, macOS, Linux, Android and iOS all support it. USB HID stays available at the same time.

---

## 4. KiCad MCP (optional, live control of KiCad)

Server: [mixelpixx/KiCAD-MCP-Server](https://github.com/mixelpixx/KiCAD-MCP-Server) v2.9.0 (MIT, supports KiCad 9 and 10).
It is cloned at `C:\Users\barnu\mcp-servers\KiCAD-MCP-Server` (stable branch). It is **not built yet**.
It adds schematic and PCB editing tools, JLCPCB part lookup, and Freerouting autorouting. For live GUI sync, enable KiCad's IPC API under *Preferences → Plugins → Enable IPC API Server*.

Freerouting (autorouter) needs **Java 21+**. This machine has Java 17 (Zulu), so autorouting would need `winget install EclipseAdoptium.Temurin.21.JRE` plus the Freerouting JAR.
For a 9-key board, hand-routing with scripts or in the GUI is fine. Autorouting is optional.

---

## Pending setup (needs your go-ahead)

Claude Code's auto-mode safety check would not let Claude run the third-party MCP code. That covers `npm install`/build of the KiCad server and copying the Fusion add-in into Fusion. You can run these yourself in PowerShell, or allow them and Claude will do it.

```powershell
# KiCad MCP: installs npm deps, pip-installs its Python deps into KiCad's Python, builds, runs diagnostics
cd $env:USERPROFILE\mcp-servers\KiCAD-MCP-Server
.\setup-windows.ps1

# Register it with Claude Code (all projects)
claude mcp add --scope user kicad --env KICAD_PYTHON="C:\Program Files\KiCad\10.0\bin\python.exe" --env LOG_LEVEL=info -- node "$env:USERPROFILE\mcp-servers\KiCAD-MCP-Server\dist\index.js"

# Fusion add-in: copy into Fusion, then in Fusion: Shift+S -> Add-Ins -> Fusion360MCP -> Run (tick "Run on Startup")
Copy-Item -Recurse "$env:USERPROFILE\mcp-servers\fusion360-mcp-server\addon" "$env:APPDATA\Autodesk\Autodesk Fusion 360\API\AddIns\Fusion360MCP"

# Register the Fusion MCP server with Claude Code
claude mcp add --scope user fusion360 -- uvx fusion360-mcp-server --mode socket
```

Then restart the Claude session and check `claude mcp list`.

---

## Project skills

`.claude/skills/` holds short how-to skills that Claude loads automatically for this project:

- `pcb-kicad`: driving KiCad 10 from scripts, checks, exports
- `case-cad`: build123d case workflow, preview, Fusion hand-off
- `firmware-esp32`: PlatformIO build/flash, USB + BLE HID notes
