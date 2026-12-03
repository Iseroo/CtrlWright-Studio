# CtrlWright PCB (rev 1.1)

60 × 100 mm, 2 layers. 3×3 MX hot-swap keys, 5-pin encoder module, GMT130 1.3" display, ESP32-S3 Super Mini.

Rev 1.1 replaces the bare-encoder footprint with a 1×5 header for the round encoder module (GND, S1, S2, KEY, 5V), moves the display 4 mm to the left and moves the rear-left screw hole next to the display. The pin map is unchanged.

Everything here is generated from one file, [scripts/design.py](scripts/design.py) (geometry, pin map, netlist).
Do not hand-edit the `.kicad_sch` / `.kicad_pcb`: change `design.py` or the generators and rebuild.
You can still open `ctrlwright.kicad_pro` in **KiCad 10** to look around.

```bash
./build.sh        # regenerate footprints, schematic, PCB; run ERC, DRC and schematic/PCB parity
./export_fab.sh   # Gerbers zip, BOM, placement file, 1:1 paper templates, renders, PCB STEP for the case
```

Current state: ERC clean, DRC clean, schematic and PCB agree on every net.

## Layout (seen from the top)

- Display top-left, encoder module to its right, 3×3 keys below.
- The encoder module plugs in from the top, sitting straight: its pin row is directly below the knob (towards the keys), parallel to the key rows and 14 mm away from the ESP32's pins, GND on the left. Its round board floats 2.5 mm above the PCB, partly over the ESP32's solder joints.
- The ESP32-S3 Super Mini is soldered **under** the board at the top-right. Its USB-C port points out of the top edge.
- All SMD parts (9 hot-swap sockets, 9 diodes) are on the bottom. The top carries only the display, the encoder module and the switches.
- 4 × M2 holes: two at the rear (one beside the display, one in the right corner), two between the lower key rows.

## Pin map

| Function | Net | ESP32 pin label | GPIO |
|---|---|---|---|
| Key column 0 / 1 / 2 (inputs, pull-up) | COL0 / COL1 / COL2 | RX / 1 / 2 | 44 / 1 / 2 |
| Key row 0 / 1 / 2 (driven low to scan) | ROW0 / ROW1 / ROW2 | 5 / 4 / 3 | 5 / 4 / 3 |
| Encoder S1 / S2 | ENC_A / ENC_B | 6 / 7 | 6 / 7 |
| Encoder KEY (push button) | ENC_SW | 8 | 8 |
| Encoder module "5V" pin | +3V3 | 3V3 | n/a |
| Display SCK / SDA (MOSI) | TFT_SCK / TFT_SDA | 9 / 10 | 9 / 10 |
| Display RES / DC / BLK | TFT_RES / TFT_DC / TFT_BLK | 11 / 12 / 13 | 11 / 12 / 13 |
| Display + logic power | +3V3 | 3V3 | n/a |
| Spare (debug UART TX) | n/a | TX | 43 |

Keys are numbered K1..K9 left to right, top to bottom. Key (row r, column c) is `SW(3r+c+1)`.
Each key is `COLc → switch → diode → ROWr` (cathode on the row).
The display has no CS pin, so it is the only device on that SPI bus.

## Parts to buy

| Qty | Part | Note |
|---|---|---|
| 9 | Kailh MX hot-swap socket (CPG151101S11) | you have these |
| 9 | **1N4148W, SOD-123 (SMD)** | not in your parts list yet |
| 1 | Round encoder module, 5 pins (GND S1 S2 KEY 5V) | you have it |
| 1 | GMT130-V1.0 display with 7-pin header | you have it |
| 1 | ESP32-S3 Super Mini with pins | you have it |
| 4 | M2 × 12 screw | case |

PCB order settings (for example JLCPCB): 2 layers, 1.6 mm, any colour, HASL. Upload `fab/ctrlwright-gerbers.zip`.

## Check before ordering

Print `out/fit-check-top.pdf` and `out/fit-check-bottom.pdf` at **100 % scale** and lay the real parts on the paper.

1. **ESP32-S3 Super Mini**: the two pin rows must land on the two 9-pad columns (assumed 15.24 mm apart, 2.54 mm pitch).
2. **Encoder module**: its 5 pins must land on the straight row of 5 pads below the knob circle, with GND on the square pad (left end). With the pins in place the knob shaft should sit over the small circle. The shaft position and board size are estimates (pins 10 mm from the shaft, 26 mm board): if the shaft is off, tell me the real distance before ordering.
3. **Display**: 7 pins in a row, and with the glass facing up and the pins at the top the order left→right is GND VCC SCK SDA RES DC BLK.
4. **Hot-swap socket**: lay one on the bottom template.

## Assembly order

1. Diodes (bottom). The line on the diode goes to the line on the silkscreen.
2. Hot-swap sockets (bottom).
3. ESP32 (bottom, USB towards the board edge, pins pushed up through the board, soldered on the top). **Trim its pin tips flush on the top side**: the encoder module's board sits right above them.
4. Encoder module (top). Its pins are soldered on the bottom.
5. Display (top) last. Its pins are soldered on the bottom.
