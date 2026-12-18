// Firmware files for the pad's self-update (firmware/src/fwupdate.cpp): checking a .bin and its MD5.

export const FW_SLOT_BYTES = 0x140000;          // one program slot in firmware/partitions.csv
const ESP_IMAGE_MAGIC = 0xe9;
const CHIP_ID_ESP32S3 = 9;

export interface FirmwareFile {
  name: string;
  bytes: Uint8Array;
  md5: string;
  version?: string;      // known for a release download; a file chosen by hand has none
}

/** Check that a file is an ESP32-S3 application image that fits a program slot. Throws a readable error. */
export async function readFirmwareFile(file: File): Promise<FirmwareFile> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length < 32 || bytes[0] !== ESP_IMAGE_MAGIC)
    throw new Error(`${file.name} is not a firmware file. Choose firmware.bin from firmware/.pio/build/ctrlwright.`);
  const chip = bytes[12] | (bytes[13] << 8);
  if (chip !== CHIP_ID_ESP32S3) throw new Error(`${file.name} was built for another chip, not the ESP32-S3.`);
  if (bytes.length > FW_SLOT_BYTES)
    throw new Error(`${file.name} is ${(bytes.length / 1048576).toFixed(2)} MB; the pad has room for 1.25 MB.`);
  return { name: file.name, bytes, md5: md5Hex(bytes) };
}

/** True when version `a` is newer than `b` ("2.7.0" vs "2.6.0"; anything after "-" or "+" is ignored). */
export function isNewer(a: string, b: string): boolean {
  const parse = (v: string) => v.replace(/^v/, "").split(/[-+]/)[0].split(".").map((n) => parseInt(n, 10) || 0);
  const [x, y] = [parse(a), parse(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
}

// ---------------------------------------------------------------- MD5 (RFC 1321); Web Crypto has no MD5
const S = [7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21];
const K = Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) >>> 0);

export function md5Hex(data: Uint8Array): string {
  const len = data.length;
  const padded = new Uint8Array(((len + 8) >> 6) * 64 + 64);
  padded.set(data);
  padded[len] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, (len * 8) >>> 0, true);
  view.setUint32(padded.length - 4, Math.floor(len / 0x20000000), true);

  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const m = new Uint32Array(16);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) m[i] = view.getUint32(off + i * 4, true);
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++) {
      let f: number, g: number;
      if (i < 16) { f = (b & c) | (~b & d); g = i; }
      else if (i < 32) { f = (d & b) | (~d & c); g = (5 * i + 1) % 16; }
      else if (i < 48) { f = b ^ c ^ d; g = (3 * i + 5) % 16; }
      else { f = c ^ (b | ~d); g = (7 * i) % 16; }
      const t = d;
      d = c;
      c = b;
      const x = (a + f + K[i] + m[g]) >>> 0;
      b = (b + ((x << S[i]) | (x >>> (32 - S[i])))) >>> 0;
      a = t;
    }
    a0 = (a0 + a) >>> 0; b0 = (b0 + b) >>> 0; c0 = (c0 + c) >>> 0; d0 = (d0 + d) >>> 0;
  }
  const out = new DataView(new ArrayBuffer(16));
  [a0, b0, c0, d0].forEach((v, i) => out.setUint32(i * 4, v, true));
  return Array.from(new Uint8Array(out.buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
