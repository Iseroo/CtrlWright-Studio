// Bootloader repair over USB, without the BOOT button.
//
// The pad's bootloader starts the firmware. Pads flashed over the cable before firmware 2.9.1 have a bootloader whose
// header says "read the flash at 80 MHz". On this board that gives read errors with some firmware images: the
// bootloader rejects the firmware and retries until a read happens to succeed (minutes), and an update from the app
// goes back to the old firmware. At 40 MHz every read succeeds. An update cannot change the bootloader, so the app
// does it the way esptool does:
//   1. open the pad's port at 1200 baud and drop DTR: the firmware restarts into the chip's built-in download mode
//   2. talk to that download mode with esptool-js: read the bootloader, change the speed in its header, fix its hash
//   3. write it back, read it back, and restart the pad
// Nothing else in the flash is touched: firmware, keys, pictures and settings stay.
import { md5Hex } from "./firmware";

const RTC_CNTL_OPTION1_REG = 0x6000812c;   // ESP32-S3
const FORCE_DOWNLOAD_BOOT = 0x1;

export const ESPRESSIF_VID = 0x303a;
const BOOTLOADER_MAX = 0x8000;              // the partition table starts at 0x8000
const IMAGE_MAGIC = 0xe9;
const SPEED_MHZ: Record<number, number> = { 0x0: 40, 0x1: 26, 0x2: 20, 0xf: 80 };

export interface BootloaderResult {
  mhzBefore: number;   // speed found in the header
  repaired: boolean;   // the header was rewritten to 40 MHz
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Speed in an image header (MHz), 0 if unknown. */
export const headerMhz = (image: Uint8Array) => SPEED_MHZ[image[3] & 0x0f] ?? 0;

/**
 * Length of an ESP image (header, segments, checksum, appended SHA-256), after checking its checksum and hash.
 * Throws when anything does not add up: then nothing may be written.
 */
export async function imageLength(image: Uint8Array): Promise<{ length: number; dataLength: number }> {
  if (image.length < 24 || image[0] !== IMAGE_MAGIC) throw new Error("The pad's bootloader does not look like a bootloader image.");
  const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
  const segments = image[1];
  if (segments < 1 || segments > 16) throw new Error("The pad's bootloader has an unexpected number of parts.");
  let pos = 24;                              // 8-byte header + 16-byte extended header
  let checksum = 0xef;
  for (let i = 0; i < segments; i++) {
    if (pos + 8 > image.length) throw new Error("The pad's bootloader is cut short.");
    const len = view.getUint32(pos + 4, true);
    pos += 8;
    if (pos + len > image.length) throw new Error("The pad's bootloader is cut short.");
    for (let j = 0; j < len; j++) checksum ^= image[pos + j];
    pos += len;
  }
  pos = (pos + 16) & ~15;                    // zero padding, then the checksum as the last byte of a 16-byte block
  if (pos > image.length || image[pos - 1] !== checksum) throw new Error("The pad's bootloader has a bad checksum.");
  const dataLength = pos;
  if (image[23] === 1) {                     // SHA-256 of everything before it is appended
    if (pos + 32 > image.length) throw new Error("The pad's bootloader is cut short.");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", image.slice(0, pos)));
    if (!digest.every((b, i) => b === image[pos + i])) throw new Error("The pad's bootloader has a bad hash.");
    pos += 32;
  }
  return { length: pos, dataLength };
}

/** A copy of the bootloader with 40 MHz in its header and its hash recomputed. */
export async function patchTo40(image: Uint8Array): Promise<Uint8Array> {
  const { length, dataLength } = await imageLength(image);
  const out = image.slice(0, length);
  out[3] = (out[3] & 0xf0) | 0x0;
  if (length > dataLength) out.set(new Uint8Array(await crypto.subtle.digest("SHA-256", out.slice(0, dataLength))), dataLength);
  await imageLength(out);                    // must still check out
  return out;
}

/** Restart the pad's firmware into the chip's download mode (1200 baud, DTR dropped). The port must be closed. */
export async function enterDownloadMode(port: SerialPort) {
  // Windows can take a moment to let go of a port that was just closed.
  for (let attempt = 0; ; attempt++) {
    try {
      await port.open({ baudRate: 1200 });
      break;
    } catch (err) {
      if (attempt >= 10) throw new Error(`The pad's port stayed busy (${err instanceof Error ? err.message : err}). Close other programs that use it and try again.`);
      await port.close().catch(() => {});
      await sleep(400);
    }
  }
  try {
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
    await sleep(200);
  } finally {
    await port.close().catch(() => {});
  }
}

/** Wait for a port of the pad that is not `old` (the download mode comes up as a new USB device). */
export async function findDownloadPort(old: SerialPort | null, timeoutMs = 12000): Promise<SerialPort> {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const ports = await navigator.serial.getPorts();
    const oldGone = !old || !ports.includes(old) || old.connected === false;
    const found = ports.find((p) => p !== old && p.connected !== false && p.getInfo().usbVendorId === ESPRESSIF_VID);
    if (found && oldGone) {
      await sleep(800);                      // let Windows finish setting the new port up
      return found;
    }
    await sleep(400);
  }
  throw new Error("The pad did not come up in download mode. Unplug it, plug it back in and try again.");
}

/** Restart a pad that sits in download mode back into its firmware (RTS pulses the chip's reset line). */
export async function leaveDownloadMode(port: SerialPort) {
  try {
    if (!port.readable) await port.open({ baudRate: 115200 });
    await port.setSignals({ dataTerminalReady: false, requestToSend: true });
    await sleep(150);
    await port.setSignals({ dataTerminalReady: false, requestToSend: false });
  } catch { /* gone already */ }
  await port.close().catch(() => {});
}

/**
 * Check the bootloader of a pad in download mode on `port`, rewrite it to 40 MHz if needed, and restart the pad.
 */
export async function checkAndRepair(port: SerialPort, onStatus: (text: string) => void = () => {}): Promise<BootloaderResult> {
  const { ESPLoader, Transport } = await import("esptool-js");
  const transport = new Transport(port, false);
  const log: string[] = [];
  const terminal = { clean() {}, writeLine(t: string) { log.push(t); }, write(t: string) { log.push(t); } };
  const loader = new ESPLoader({ transport, baudrate: 115200, romBaudrate: 115200, terminal });
  try {
    onStatus("Talking to the pad's download mode…");
    for (let attempt = 0; ; attempt++) {
      try {
        await loader.main("no_reset");
        break;
      } catch (err) {
        if (attempt >= 3) throw err;
        try { await transport.disconnect(); } catch { /* not open */ }
        await sleep(1000);
      }
    }
    if (!/ESP32-S3/i.test(loader.chip.CHIP_NAME)) throw new Error(`That is not a CtrlWright pad (chip: ${loader.chip.CHIP_NAME}).`);
    onStatus("Reading the bootloader…");
    const region = await loader.readFlash(0, BOOTLOADER_MAX);
    const mhzBefore = headerMhz(region);
    if (mhzBefore === 40) return { mhzBefore, repaired: false };
    const fixed = await patchTo40(region);
    onStatus("Writing the bootloader…");
    await loader.writeFlash({
      fileArray: [{ data: fixed, address: 0 }],
      flashMode: "keep", flashFreq: "keep", flashSize: "keep",
      eraseAll: false, compress: true,
      calculateMD5Hash: (image) => md5Hex(image),
    });
    const back = await loader.readFlash(0, fixed.length);
    if (!back.every((b, i) => b === fixed[i]))
      throw new Error("The bootloader did not read back as written. Do not unplug the pad; press Repair again.");
    return { mhzBefore, repaired: true };
  } catch (err) {
    const detail = log.slice(-3).join(" ").trim();
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(detail && !message.includes(detail) ? `${message} (${detail})` : message);
  } finally {
    onStatus("Restarting the pad…");
    // The 1200-baud restart sets "force download mode", which survives a reset: clear it first, as esptool.py does
    // (arduino-esp32 issue 6762), or the pad comes back in download mode instead of its firmware.
    try { await loader.writeReg(RTC_CNTL_OPTION1_REG, 0, FORCE_DOWNLOAD_BOOT); } catch { /* not connected */ }
    try { await loader.after("hard_reset", false); } catch { /* the pad may already be gone */ }
    try { await transport.disconnect(); } catch { /* ignore */ }
    await leaveDownloadMode(port);           // in case the connection never came up: never leave the pad there
  }
}
