import { comboLabel, isMediaKey, keyLabel } from "./keys";

export const SLOTS_PER_PAGE = 9;
export const MAX_PAGES = 3;
export const MAX_SLOTS = SLOTS_PER_PAGE * MAX_PAGES;
export const MAX_KEYS = 6;
export const MAX_SEQ_STEPS = 64;          // firmware 2.9 and later
export const OLD_MAX_SEQ_STEPS = 20;      // earlier firmware
export const MAX_TEXT_BYTES = 240;
export const MAX_WEB_BYTES = 700;
export const MAX_LABEL = 31;
export const MAX_EVENT = 31;
export const IMG_W = 76;
export const IMG_H = 46;

export type SlotType = "HID" | "CDC" | "SEQ" | "TXT" | "WEB";

export interface SeqStep {
  keycode: number;         // key code, or a Unicode code point when `char` is set
  mods: number;
  delayMs: number;
  keyDown: boolean;
  char?: boolean;          // type this character (firmware 2.9+)
}

/** A web request the pad sends itself over Wi-Fi (firmware 2.9+). */
export interface WebRequest {
  method: string;
  url: string;
  headers: string;         // "Name: value" lines
  body: string;
}

/** One thing a key can do. A key has a press and optionally a double press, a hold and a second (toggle) state. */
export interface KeyAction {
  type: SlotType;
  mods: number;
  keys: number[];          // always MAX_KEYS long, 0 = unused
  event: string;
  steps: SeqStep[];
  text: string;            // TXT: what is typed
  web: WebRequest | null;  // WEB
}

export type Variant = "double" | "hold" | "second";
export const VARIANTS: Variant[] = ["double", "hold", "second"];
export const VARIANT_NUMBER: Record<Variant, number> = { double: 1, hold: 2, second: 3 };

export interface Slot extends KeyAction {
  label: string;
  image: string | null;    // PNG data URL, IMG_W x IMG_H
  deviceHasImage: boolean; // the pad has an image for this slot that the app does not have
  toggle: boolean;         // two states: the press runs `alt.second` in the second state
  toggleOn: boolean;       // the state the pad reports (not sent back unless changed on purpose)
  label2: string;
  image2: string | null;
  deviceHasImage2: boolean;
  alt: Record<Variant, KeyAction | null>;
}

export interface Profile {
  pageCounts: number[];
  slots: Slot[];
}

/** What the PC does when the pad sends EVENT:<name>. */
export interface PcAction {
  /**
   * open / url / command: start something. audio-output: make `target` (a device name, or "" for the next one) the
   * default speakers. mic-mute: `target` "toggle", "on" or "off". app-volume: `target` program (e.g. spotify.exe), `args`
   * a change such as "+10", "-10", "50" or "mute". web: an HTTP request from the PC (`target` URL, `args` method,
   * `headers`, `body`).
   */
  kind: "open" | "url" | "command" | "audio-output" | "mic-mute" | "app-volume" | "web";
  target: string;
  args: string;
  headers?: string;
  body?: string;
}
export type ActionMap = Record<string, PcAction>;

export type SlotKind = "shortcut" | "media" | "sequence" | "text" | "web" | "action" | "page" | "lock" | "empty";

/** The CDC event of a "Lock pad" key: the pad handles it itself (firmware/src/macro.cpp). */
export const LOCK_EVENT = "LOCK";

export function emptyAction(): KeyAction {
  return { type: "HID", mods: 0, keys: new Array(MAX_KEYS).fill(0), event: "", steps: [], text: "", web: null };
}

export function emptySlot(): Slot {
  return {
    ...emptyAction(), label: "", image: null, deviceHasImage: false,
    toggle: false, toggleOn: false, label2: "", image2: null, deviceHasImage2: false,
    alt: { double: null, hold: null, second: null },
  };
}

/** Only the action part of a slot. */
export function actionOf(s: KeyAction): KeyAction {
  return { type: s.type, mods: s.mods, keys: [...s.keys], event: s.event, steps: s.steps, text: s.text, web: s.web };
}

export function emptyWeb(): WebRequest {
  return { method: "GET", url: "", headers: "", body: "" };
}

/** The stored form of a web request: method, URL, header lines, an empty line, the body. */
export function webSpec(w: WebRequest): string {
  const headers = w.headers.split(/\r?\n/).map((h) => h.trim()).filter(Boolean);
  return [w.method.toUpperCase() || "GET", w.url.trim(), ...headers, "", w.body].join("\n");
}

export function parseWebSpec(text: string): WebRequest {
  const lines = text.split("\n");
  const method = (lines[0] ?? "GET").trim() || "GET";
  const url = (lines[1] ?? "").trim();
  const headers: string[] = [];
  let i = 2;
  for (; i < lines.length && lines[i].trim() !== ""; i++) headers.push(lines[i].trim());
  return { method, url, headers: headers.join("\n"), body: lines.slice(i + 1).join("\n") };
}

/** Does the key use the extended features (double press, hold, toggle, text, web)? Older firmware cannot store them. */
export function needsNewFirmware(s: Slot): boolean {
  const extended = (a: KeyAction | null) => !!a && (a.type === "TXT" || a.type === "WEB" || a.steps.some((st) => st.char) || a.steps.length > OLD_MAX_SEQ_STEPS);
  return s.toggle || !!s.alt.double || !!s.alt.hold || extended(s) || extended(s.alt.second);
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

export function slotKind(s: KeyAction & { label?: string; image?: string | null; deviceHasImage?: boolean }): SlotKind {
  if (s.type === "SEQ") return "sequence";
  if (s.type === "TXT") return "text";
  if (s.type === "WEB") return "web";
  if (s.type === "CDC") return s.event.startsWith("PAGE:") ? "page" : s.event === LOCK_EVENT ? "lock" : "action";
  const used = s.keys.filter(Boolean);
  if (used.length === 0 && s.mods === 0) return s.label || s.image || s.deviceHasImage ? "shortcut" : "empty";
  if (used.length > 0 && used.every(isMediaKey)) return "media";
  return "shortcut";
}

export function slotSummary(s: KeyAction): string {
  switch (slotKind(s)) {
    case "media": return s.keys.filter(Boolean).map(keyLabel).join(", ");
    case "sequence": return `${s.steps.length} step sequence`;
    case "text": return s.text ? `Types "${s.text.length > 24 ? s.text.slice(0, 23) + "…" : s.text}"` : "Types a text";
    case "web": return s.web?.url ? `${s.web.method} ${s.web.url.replace(/^https?:\/\//, "").slice(0, 32)}` : "Web request";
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

/** The pad's font has this character (Latin with accents and a few symbols). */
export function padCanDraw(ch: string): boolean {
  const cp = ch.codePointAt(0)!;
  return (cp >= 0x20 && cp < 0x7f) || (cp >= 0xa1 && cp <= 0x17f) || "–—‘’“”•…€".includes(ch);
}

/** Text the pad cannot draw by itself (emoji, other scripts): the app draws it into the key's picture instead. */
export function needsPictureLabel(text: string): boolean {
  for (const ch of text) if (!padCanDraw(ch)) return true;
  return false;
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
export function sameAction(a: KeyAction | null, b: KeyAction | null): boolean {
  if (!a || !b) return a === b;
  return a.type === b.type && a.mods === b.mods && a.event === b.event && a.keys.join() === b.keys.join() &&
    JSON.stringify(a.steps) === JSON.stringify(b.steps) && a.text === b.text && JSON.stringify(a.web) === JSON.stringify(b.web);
}

export function sameOnDevice(a: Slot, b: Slot): boolean {
  return sameAction(a, b) && a.label === b.label && a.image === b.image && a.deviceHasImage === b.deviceHasImage &&
    a.toggle === b.toggle && a.label2 === b.label2 && a.image2 === b.image2 && a.deviceHasImage2 === b.deviceHasImage2 &&
    VARIANTS.every((v) => sameAction(a.alt[v], b.alt[v]));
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

const actionToFile = (a: KeyAction) => ({
  type: a.type, hid_keys: a.keys, hid_mods: a.mods, cdc_event: a.event, seq_steps: a.steps,
  text: a.text || undefined, web: a.web ?? undefined,
});

/** A profile file: keys, pictures, the profile's name and the PC actions it uses. Version 2 adds the 2.9 key features. */
export function exportProfile(p: Profile, actions: ActionMap, name?: string): string {
  return JSON.stringify({
    app: "ctrlwright-studio",
    version: 2,
    name,
    page_counts: p.pageCounts,
    slots: p.slots.map((s) => ({
      ...actionToFile(s), label: s.label, image_png: s.image ?? undefined,
      toggle: s.toggle || undefined, label2: s.label2 || undefined, image2_png: s.image2 ?? undefined,
      double: s.alt.double ? actionToFile(s.alt.double) : undefined,
      hold: s.alt.hold ? actionToFile(s.alt.hold) : undefined,
      second: s.alt.second ? actionToFile(s.alt.second) : undefined,
    })),
    pc_actions: actions,
  }, null, 2);
}

function actionFromFile(sd: any): KeyAction {
  const a = emptyAction();
  a.type = ["CDC", "SEQ", "TXT", "WEB"].includes(sd?.type) ? sd.type : "HID";
  a.mods = Number(sd?.hid_mods) || 0;
  const keys = Array.isArray(sd?.hid_keys) ? sd.hid_keys.map((k: any) => Number(k) || 0) : [];
  a.keys = [...keys, 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS);
  a.event = sanitizeEvent(String(sd?.cdc_event ?? ""));
  a.steps = (Array.isArray(sd?.seq_steps) ? sd.seq_steps : []).slice(0, MAX_SEQ_STEPS).map((st: any) => ({
    keycode: Number(st.keycode) || 0, mods: Number(st.mods) || 0,
    delayMs: Math.max(0, Math.min(65535, Number(st.delayMs) || 0)), keyDown: !!st.keyDown, ...(st.char ? { char: true } : {}),
  }));
  a.text = limitBytes(String(sd?.text ?? ""), MAX_TEXT_BYTES);
  if (sd?.web && typeof sd.web === "object") {
    a.web = { method: String(sd.web.method ?? "GET"), url: String(sd.web.url ?? ""), headers: String(sd.web.headers ?? ""), body: String(sd.web.body ?? "") };
  }
  return a;
}

/** A file with several profiles (all of the pad's). */
export function exportProfiles(list: { name: string; profile: Profile }[], actions: ActionMap): string {
  return JSON.stringify({
    app: "ctrlwright-studio",
    version: 2,
    profiles: list.map((p) => JSON.parse(exportProfile(p.profile, {}, p.name))),
    pc_actions: actions,
  }, null, 2);
}

export interface ImportedProfile { profile: Profile; name: string | null }

/** Every profile in a file: one for a single-profile file, several for a file of all profiles. */
export function importProfiles(text: string): { profiles: ImportedProfile[]; actions: ActionMap | null } {
  const data = JSON.parse(text);
  if (data && Array.isArray(data.profiles)) {
    const profiles = data.profiles.map((p: unknown) => {
      const r = importProfile(JSON.stringify(p));
      return { profile: r.profile, name: r.name };
    });
    if (profiles.length === 0) throw new Error("This file holds no profiles.");
    const actions = data.pc_actions && typeof data.pc_actions === "object" ? (data.pc_actions as ActionMap) : null;
    return { profiles, actions };
  }
  const r = importProfile(text);
  return { profiles: [{ profile: r.profile, name: r.name }], actions: r.actions };
}

export function importProfile(text: string): { profile: Profile; actions: ActionMap | null; name: string | null } {
  const data = JSON.parse(text);
  if (!data || !Array.isArray(data.slots)) throw new Error("This file is not a CtrlWright profile.");
  const profile: Profile = { pageCounts: [9, 0, 0], slots: Array.from({ length: MAX_SLOTS }, emptySlot) };
  if (Array.isArray(data.page_counts)) {
    profile.pageCounts = [0, 1, 2].map((i) => Math.max(0, Math.min(SLOTS_PER_PAGE, Number(data.page_counts[i]) || 0)));
  }
  const png = (v: any) => (typeof v === "string" && v.startsWith("data:image/") ? v : null);
  data.slots.slice(0, MAX_SLOTS).forEach((sd: any, i: number) => {
    const s: Slot = { ...emptySlot(), ...actionFromFile(sd) };
    s.label = sanitizeLabel(String(sd.label ?? ""));
    s.image = png(sd.image_png) ?? (typeof sd.image_b64 === "string" && sd.image_b64.length > 0 ? `data:image/png;base64,${sd.image_b64}` : null);
    s.toggle = !!sd.toggle;
    s.label2 = sanitizeLabel(String(sd.label2 ?? ""));
    s.image2 = s.toggle ? png(sd.image2_png) : null;
    s.alt = {
      double: sd.double ? actionFromFile(sd.double) : null,
      hold: sd.hold ? actionFromFile(sd.hold) : null,
      second: s.toggle ? actionFromFile(sd.second ?? {}) : null,
    };
    profile.slots[i] = s;
  });
  const actions = data.pc_actions && typeof data.pc_actions === "object" ? (data.pc_actions as ActionMap) : null;
  const name = typeof data.name === "string" && data.name.trim() ? data.name.trim() : null;
  return { profile, actions, name };
}
