import { comboLabel, isMediaKey, keyLabel } from "./keys";

export const SLOTS_PER_PAGE = 9;
export const MAX_PAGES = 3;
export const MAX_SLOTS = SLOTS_PER_PAGE * MAX_PAGES;
export const MAX_KEYS = 6;
export const MAX_SEQ_STEPS = 20;
export const MAX_LABEL = 31;
export const MAX_EVENT = 31;
export const IMG_W = 76;
export const IMG_H = 46;

export type SlotType = "HID" | "CDC" | "SEQ";

export interface SeqStep {
  keycode: number;
  mods: number;
  delayMs: number;
  keyDown: boolean;
}

export interface Slot {
  type: SlotType;
  label: string;
  mods: number;
  keys: number[];          // always MAX_KEYS long, 0 = unused
  event: string;
  steps: SeqStep[];
  image: string | null;    // PNG data URL, IMG_W x IMG_H
  deviceHasImage: boolean; // the pad has an image for this slot that the app does not have
}

export interface Profile {
  pageCounts: number[];
  slots: Slot[];
}

/** What the PC does when the pad sends EVENT:<name>. */
export interface PcAction {
  kind: "open" | "url" | "command";
  target: string;
  args: string;
}
export type ActionMap = Record<string, PcAction>;

export type SlotKind = "shortcut" | "media" | "sequence" | "action" | "page" | "lock" | "empty";

/** The CDC event of a "Lock pad" key: the pad handles it itself (firmware/src/macro.cpp). */
export const LOCK_EVENT = "LOCK";

export function emptySlot(): Slot {
  return { type: "HID", label: "", mods: 0, keys: new Array(MAX_KEYS).fill(0), event: "", steps: [], image: null, deviceHasImage: false };
}

function hid(label: string, key: number, mods = 0): Slot {
  const s = emptySlot();
  s.label = label;
  s.keys[0] = key;
  s.mods = mods;
  return s;
}

/** Same defaults the firmware ships with. */
export function defaultProfile(): Profile {
  const slots = Array.from({ length: MAX_SLOTS }, emptySlot);
  const c = (ch: string) => ch.charCodeAt(0);
  const first = [
    hid("Copy", c("c"), 1), hid("Paste", c("v"), 1), hid("Undo", c("z"), 1),
    hid("Vol -", 0xf2), hid("Play", 0xf0), hid("Vol +", 0xf1),
    hid("Save", c("s"), 1), hid("SelAll", c("a"), 1), hid("Mute", 0xf3),
  ];
  first.forEach((s, i) => (slots[i] = s));
  return { pageCounts: [9, 0, 0], slots };
}

export function slotKind(s: Slot): SlotKind {
  if (s.type === "SEQ") return "sequence";
  if (s.type === "CDC") return s.event.startsWith("PAGE:") ? "page" : s.event === LOCK_EVENT ? "lock" : "action";
  const used = s.keys.filter(Boolean);
  if (used.length === 0 && s.mods === 0) return s.label || s.image || s.deviceHasImage ? "shortcut" : "empty";
  if (used.length > 0 && used.every(isMediaKey)) return "media";
  return "shortcut";
}

export function slotSummary(s: Slot): string {
  switch (slotKind(s)) {
    case "media": return s.keys.filter(Boolean).map(keyLabel).join(", ");
    case "sequence": return `${s.steps.length} step sequence`;
    case "action": return s.event ? `PC action "${s.event}"` : "PC action";
    case "page": return `Go to page ${Number(s.event.slice(5)) + 1}`;
    case "lock": return "Lock the pad";
    case "empty": return "Empty";
    default: return comboLabel(s.mods, s.keys) || "No keys set";
  }
}

/** Cut text so that it fits `maxBytes` bytes of UTF-8 (the pad stores fixed-size byte buffers). */
export function limitBytes(text: string, maxBytes: number): string {
  const enc = new TextEncoder();
  let out = "";
  let used = 0;
  for (const ch of text) {
    const n = enc.encode(ch).length;
    if (used + n > maxBytes) break;
    out += ch;
    used += n;
  }
  return out;
}

export function sanitizeLabel(text: string): string {
  return limitBytes(text.replace(/[:\r\n]/g, ""), MAX_LABEL);
}

/** Keep only characters the pad's font can draw (Latin with accents); other letters lose their accents or become "?". */
export function padText(text: string): string {
  let out = "";
  for (const ch of text.replace(/[\r\n\t]+/g, " ")) {
    const cp = ch.codePointAt(0)!;
    if ((cp >= 0x20 && cp < 0x7f) || (cp >= 0xa1 && cp <= 0x17f) || "–—‘’“”•…€".includes(ch)) out += ch;
    else {
      const base = ch.normalize("NFKD").replace(/[̀-ͯ]/g, "");
      out += base && /^[\x20-\x7e]+$/.test(base) ? base : "?";
    }
  }
  return out.replace(/\?{2,}/g, "?").trim();
}

/** RGB565 bytes (high byte first, as stored on the pad) -> PNG data URL. */
export function rgb565ToDataUrl(bytes: Uint8Array): string {
  const canvas = document.createElement("canvas");
  canvas.width = IMG_W;
  canvas.height = IMG_H;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(IMG_W, IMG_H);
  for (let i = 0, p = 0; i + 1 < bytes.length && p < img.data.length; i += 2, p += 4) {
    const v = (bytes[i] << 8) | bytes[i + 1];
    img.data[p] = ((v >> 11) & 0x1f) * 255 / 31;
    img.data[p + 1] = ((v >> 5) & 0x3f) * 255 / 63;
    img.data[p + 2] = (v & 0x1f) * 255 / 31;
    img.data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

export function sanitizeEvent(text: string): string {
  return limitBytes(text.replace(/[\r\n]/g, ""), MAX_EVENT);
}

export const PROFILE_NAME_BYTES = 19;
export interface PadProfile {
  index: number;
  name: string;
  active: boolean;
}

export const cloneProfile = (p: Profile): Profile => JSON.parse(JSON.stringify(p));

/** Slots are equal as far as the pad is concerned. */
export function sameOnDevice(a: Slot, b: Slot): boolean {
  return a.type === b.type && a.label === b.label && a.mods === b.mods && a.event === b.event &&
    a.keys.join() === b.keys.join() && JSON.stringify(a.steps) === JSON.stringify(b.steps) &&
    a.image === b.image && a.deviceHasImage === b.deviceHasImage;
}

// ---------------------------------------------------------------- images

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That file is not an image the app can read."));
    img.src = src;
  });
}

/** Scale and centre-crop any image file to the button size. Returns a PNG data URL. */
export async function fileToButtonImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = IMG_W;
    canvas.height = IMG_H;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, IMG_W, IMG_H);
    const scale = Math.max(IMG_W / img.width, IMG_H / img.height);
    const w = img.width * scale, h = img.height * scale;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, (IMG_W - w) / 2, (IMG_H - h) / 2, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** RGB565, high byte first, base64: the format the pad stores. */
export async function imageToRgb565Base64(dataUrl: string): Promise<string> {
  const img = await loadImage(dataUrl);
  const canvas = document.createElement("canvas");
  canvas.width = IMG_W;
  canvas.height = IMG_H;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(img, 0, 0, IMG_W, IMG_H);
  const px = ctx.getImageData(0, 0, IMG_W, IMG_H).data;
  let bin = "";
  for (let i = 0; i < px.length; i += 4) {
    const v = ((px[i] & 0xf8) << 8) | ((px[i + 1] & 0xfc) << 3) | (px[i + 2] >> 3);
    bin += String.fromCharCode(v >> 8, v & 0xff);
  }
  return btoa(bin);
}

// ---------------------------------------------------------------- profile files (compatible with the first Python app)

export function exportProfile(p: Profile, actions: ActionMap): string {
  return JSON.stringify({
    app: "ctrlwright-studio",
    version: 1,
    page_counts: p.pageCounts,
    slots: p.slots.map((s) => ({
      type: s.type, label: s.label, hid_keys: s.keys, hid_mods: s.mods, cdc_event: s.event,
      seq_steps: s.steps, image_png: s.image ?? undefined,
    })),
    pc_actions: actions,
  }, null, 2);
}

export function importProfile(text: string): { profile: Profile; actions: ActionMap | null } {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.slots)) throw new Error("This file is not a CtrlWright profile.");
  const profile: Profile = { pageCounts: [9, 0, 0], slots: Array.from({ length: MAX_SLOTS }, emptySlot) };
  if (Array.isArray(data.page_counts)) {
    profile.pageCounts = [0, 1, 2].map((i) => Math.max(0, Math.min(SLOTS_PER_PAGE, Number(data.page_counts[i]) || 0)));
  }
  data.slots.slice(0, MAX_SLOTS).forEach((sd: any, i: number) => {
    const s = emptySlot();
    s.type = sd.type === "CDC" || sd.type === "SEQ" ? sd.type : "HID";
    s.label = sanitizeLabel(String(sd.label ?? ""));
    s.mods = Number(sd.hid_mods) || 0;
    const keys = Array.isArray(sd.hid_keys) ? sd.hid_keys.map((k: any) => Number(k) || 0) : [];
    s.keys = [...keys, 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS);
    s.event = sanitizeEvent(String(sd.cdc_event ?? ""));
    s.steps = (Array.isArray(sd.seq_steps) ? sd.seq_steps : []).slice(0, MAX_SEQ_STEPS).map((st: any) => ({
      keycode: Number(st.keycode) || 0, mods: Number(st.mods) || 0,
      delayMs: Math.max(0, Math.min(65535, Number(st.delayMs) || 0)), keyDown: !!st.keyDown,
    }));
    if (typeof sd.image_png === "string" && sd.image_png.startsWith("data:image/")) s.image = sd.image_png;
    else if (typeof sd.image_b64 === "string" && sd.image_b64.length > 0) s.image = `data:image/png;base64,${sd.image_b64}`;
    profile.slots[i] = s;
  });
  const actions = data.pc_actions && typeof data.pc_actions === "object" ? (data.pc_actions as ActionMap) : null;
  return { profile, actions };
}
