// Key codes as the firmware expects them (Arduino Keyboard convention):
//   0..127    ASCII character, US layout
//   128..135  modifier keys
//   136..239  HID usage + 136  (F-keys, arrows, ...)
//   0xF0..    media keys (handled before the rule above)

export const MOD_CTRL = 0x01;
export const MOD_SHIFT = 0x02;
export const MOD_ALT = 0x04;
export const MOD_GUI = 0x08;

export const MODIFIERS: { bit: number; label: string }[] = [
  { bit: MOD_CTRL, label: "Ctrl" },
  { bit: MOD_SHIFT, label: "Shift" },
  { bit: MOD_ALT, label: "Alt" },
  { bit: MOD_GUI, label: "Win" },
];

export const MEDIA_KEYS: { code: number; label: string }[] = [
  { code: 0xf0, label: "Play / Pause" },
  { code: 0xf1, label: "Volume up" },
  { code: 0xf2, label: "Volume down" },
  { code: 0xf3, label: "Mute" },
  { code: 0xf4, label: "Next track" },
  { code: 0xf5, label: "Previous track" },
];

export const isMediaKey = (code: number) => code >= 0xf0;

const u = (usage: number) => usage + 136;

// KeyboardEvent.code -> firmware key code, for keys that are not plain characters
const SPECIAL: Record<string, { code: number; label: string }> = {
  Enter: { code: u(0x28), label: "Enter" },
  NumpadEnter: { code: u(0x58), label: "Num Enter" },
  Escape: { code: u(0x29), label: "Esc" },
  Backspace: { code: u(0x2a), label: "Backspace" },
  Tab: { code: u(0x2b), label: "Tab" },
  Space: { code: 32, label: "Space" },
  CapsLock: { code: u(0x39), label: "Caps Lock" },
  PrintScreen: { code: u(0x46), label: "Print Screen" },
  ScrollLock: { code: u(0x47), label: "Scroll Lock" },
  Pause: { code: u(0x48), label: "Pause" },
  Insert: { code: u(0x49), label: "Insert" },
  Home: { code: u(0x4a), label: "Home" },
  PageUp: { code: u(0x4b), label: "Page Up" },
  Delete: { code: u(0x4c), label: "Delete" },
  End: { code: u(0x4d), label: "End" },
  PageDown: { code: u(0x4e), label: "Page Down" },
  ArrowRight: { code: u(0x4f), label: "Right" },
  ArrowLeft: { code: u(0x50), label: "Left" },
  ArrowDown: { code: u(0x51), label: "Down" },
  ArrowUp: { code: u(0x52), label: "Up" },
  ContextMenu: { code: u(0x65), label: "Menu" },
  NumpadDivide: { code: u(0x54), label: "Num /" },
  NumpadMultiply: { code: u(0x55), label: "Num *" },
  NumpadSubtract: { code: u(0x56), label: "Num -" },
  NumpadAdd: { code: u(0x57), label: "Num +" },
  NumpadDecimal: { code: u(0x63), label: "Num ." },
};
for (let i = 1; i <= 12; i++) SPECIAL[`F${i}`] = { code: u(0x3a + i - 1), label: `F${i}` };
for (let i = 1; i <= 9; i++) SPECIAL[`Numpad${i}`] = { code: u(0x59 + i - 1), label: `Num ${i}` };
SPECIAL["Numpad0"] = { code: u(0x62), label: "Num 0" };

// Physical character keys (US positions) -> the unshifted ASCII character
const CHAR_BY_CODE: Record<string, string> = {
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", Semicolon: ";",
  Quote: "'", Backquote: "`", Comma: ",", Period: ".", Slash: "/",
};
for (let i = 0; i < 26; i++) CHAR_BY_CODE[`Key${String.fromCharCode(65 + i)}`] = String.fromCharCode(97 + i);
for (let i = 0; i <= 9; i++) CHAR_BY_CODE[`Digit${i}`] = String(i);

const MODIFIER_CODES: Record<string, number> = {
  ControlLeft: MOD_CTRL, ControlRight: MOD_CTRL, ShiftLeft: MOD_SHIFT, ShiftRight: MOD_SHIFT,
  AltLeft: MOD_ALT, AltRight: MOD_ALT, MetaLeft: MOD_GUI, MetaRight: MOD_GUI,
};

/** Modifier bit for a pressed modifier key, or 0. */
export function modifierBit(e: { code: string }): number {
  return MODIFIER_CODES[e.code] ?? 0;
}

/** Firmware key code for a (non-modifier) key event, or 0 if the key cannot be sent. */
export function codeFromEvent(e: { code: string }): number {
  if (SPECIAL[e.code]) return SPECIAL[e.code].code;
  const ch = CHAR_BY_CODE[e.code];
  return ch ? ch.charCodeAt(0) : 0;
}

export function modsFromEvent(e: { ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }): number {
  return (e.ctrlKey ? MOD_CTRL : 0) | (e.shiftKey ? MOD_SHIFT : 0) | (e.altKey ? MOD_ALT : 0) | (e.metaKey ? MOD_GUI : 0);
}

const LABEL_BY_CODE = new Map<number, string>();
for (const s of Object.values(SPECIAL)) LABEL_BY_CODE.set(s.code, s.label);
for (const m of MEDIA_KEYS) LABEL_BY_CODE.set(m.code, m.label);
// codes written by the first Python app
LABEL_BY_CODE.set(176, "Enter").set(177, "Esc").set(178, "Backspace").set(179, "Tab");
[["Ctrl", 128], ["Shift", 129], ["Alt", 130], ["Win", 131], ["Right Ctrl", 132], ["Right Shift", 133],
 ["Right Alt", 134], ["Right Win", 135]].forEach(([l, c]) => LABEL_BY_CODE.set(c as number, l as string));

export function keyLabel(code: number): string {
  if (!code) return "";
  const known = LABEL_BY_CODE.get(code);
  if (known) return known;
  if (code === 32) return "Space";
  if (code > 32 && code < 127) return String.fromCharCode(code).toUpperCase();
  return `#${code}`;
}

export function modsLabel(mods: number): string[] {
  return MODIFIERS.filter((m) => mods & m.bit).map((m) => m.label);
}

/** "Ctrl + Shift + S" */
export function comboLabel(mods: number, keys: number[]): string {
  const parts = [...modsLabel(mods), ...keys.filter(Boolean).map(keyLabel)];
  return parts.join(" + ");
}

/** Keys offered in drop-downs for people who prefer picking over pressing. */
export const PICKABLE_KEYS: { code: number; label: string }[] = [
  ...Array.from({ length: 26 }, (_, i) => ({ code: 97 + i, label: String.fromCharCode(65 + i) })),
  ...Array.from({ length: 10 }, (_, i) => ({ code: 48 + i, label: String(i) })),
  ...Object.values(SPECIAL).filter((s, i, a) => a.findIndex((x) => x.code === s.code) === i),
];
