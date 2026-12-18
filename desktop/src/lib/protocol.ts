// Client for the pad's line-based serial protocol (firmware/src/protocol.cpp).
import {
  emptyAction, emptySlot, imageToRgb565Base64, limitBytes, MAX_KEYS, MAX_PAGES, MAX_SEQ_STEPS, MAX_SLOTS, MAX_TEXT_BYTES,
  MAX_WEB_BYTES, needsNewFirmware, OLD_MAX_SEQ_STEPS, padText, parseWebSpec, PROFILE_NAME_BYTES, rgb565ToDataUrl, sameAction,
  sameOnDevice, sanitizeEvent, sanitizeLabel, SLOTS_PER_PAGE, VARIANT_NUMBER, VARIANTS, webSpec, type KeyAction, type PadProfile,
  type Profile, type SeqStep, type Slot, type SlotType,
} from "./model";
import { toBase64, type FirmwareFile } from "./firmware";
import type { Transport } from "./transport";

export type OutputMode = "AUTO" | "USB" | "BLE";

export interface DeviceInfo {
  firmware: string;      // "legacy" for the first firmware, which has no GET_INFO
  usb: boolean;
  ble: boolean;
  output: OutputMode;
  profile: number;       // active profile on the pad (0 for firmware without profiles)
  ota: boolean;          // the pad can update its own firmware (2.5.0 and later)
  lock: LockState;       // "none" for firmware before 2.7.0
  pin: boolean;          // a PIN is set on the pad
  lockable: boolean;     // the firmware knows about locking (2.7.0 and later)
  keys2: boolean;        // double press, hold, toggle keys, texts, web requests, PC sleep (2.9.0 and later)
  wifi: "off" | "on" | "connected" | null;   // null: the firmware has no Wi-Fi
  maxSteps: number;
  slot: string;          // program slot it runs from ("app0", "app1"; "" before 2.5.0)
  bootMhz: number | null; // flash speed in the bootloader's header (2.9.1 and later; null: unknown). 80 can fail to start firmware.
}

export interface WifiState { enabled: boolean; connected: boolean; ssid: string; ip: string; rssi: number }

const utf8ToBase64 = (text: string) => toBase64(new TextEncoder().encode(text));
const base64ToUtf8 = (b64: string) => {
  try { return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))); } catch { return ""; }
};
const stepAction = (st: SeqStep) => (st.char ? 2 : st.keyDown ? 1 : 0);
const SLOT_TYPES: SlotType[] = ["HID", "CDC", "SEQ", "TXT", "WEB"];
const asType = (t: string): SlotType => (SLOT_TYPES.includes(t as SlotType) ? (t as SlotType) : "HID");

/** none: unlocked. pc: locked because the PC is locked. pin: locked until the PIN (or the app) unlocks it. */
export type LockState = "none" | "pc" | "pin";
const LOCK_STATES: LockState[] = ["none", "pc", "pin"];

export type DeviceEvent =
  | { type: "fired"; slot: number; variant: number }
  | { type: "type"; text: string }               // text for the app to type (characters a keyboard cannot send)
  | { type: "toggle"; slot: number; on: boolean }
  | { type: "web"; slot: number; status: number }
  | { type: "select"; page: number; slot: number }
  | { type: "page"; page: number }
  | { type: "event"; name: string }
  | { type: "profile"; index: number }           // the profile was switched on the pad itself
  | { type: "lock"; state: LockState };          // the pad locked or unlocked

interface Pending {
  match: (line: string) => boolean;
  resolve: (line: string) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class DeviceClient {
  onEvent: (e: DeviceEvent) => void = () => {};
  onLog: (direction: "tx" | "rx", line: string) => void = () => {};
  private pending: Pending | null = null;
  private collector: ((line: string) => void) | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  /** What the connected firmware can store; set by info(). */
  keys2 = false;

  constructor(readonly transport: Transport) {
    transport.onLine = (line) => this.handleLine(line);
  }

  private handleLine(line: string) {
    if (!/^(STEP:|SLOT:|KEY:|ACT:|TEXT:|WEB:\d+:\d+:|TYPE:|ACK:IMG_DATA|ACK:FW_DATA|IMGD:|ACK:MEDIA|ACK:TIME|ACK:VOLUME|ACK:PC_LOCK)/.test(line)) this.onLog("rx", line);
    if (this.collector) this.collector(line);
    if (this.pending && this.pending.match(line)) {
      const p = this.pending;
      this.pending = null;
      clearTimeout(p.timer);
      p.resolve(line);
      return;
    }
    if (line.startsWith("FIRED:")) {
      const [slot, variant] = line.slice(6).split(":").map(Number);
      this.onEvent({ type: "fired", slot, variant: variant || 0 });
    } else if (line.startsWith("TYPE:")) this.onEvent({ type: "type", text: base64ToUtf8(line.slice(5)) });
    else if (/^TOGGLE:\d+:[01]$/.test(line)) this.onEvent({ type: "toggle", slot: Number(line.split(":")[1]), on: line.endsWith(":1") });
    else if (/^WEB:\d+:-?\d+$/.test(line)) this.onEvent({ type: "web", slot: Number(line.split(":")[1]), status: Number(line.split(":")[2]) });
    else if (line.startsWith("SEL:")) {
      const [page, slot] = line.slice(4).split(":").map(Number);
      this.onEvent({ type: "select", page, slot });
    } else if (line.startsWith("EVENT:")) this.onEvent({ type: "event", name: line.slice(6) });
    else if (/^PAGE:\d+$/.test(line)) this.onEvent({ type: "page", page: Number(line.slice(5)) });
    else if (/^PROFILE:\d+$/.test(line)) this.onEvent({ type: "profile", index: Number(line.slice(8)) });
    else if (/^LOCKED:[12]$/.test(line)) this.onEvent({ type: "lock", state: LOCK_STATES[Number(line.slice(7))] });
    else if (line === "UNLOCKED") this.onEvent({ type: "lock", state: "none" });
  }

  /** Run one exchange at a time, in order. */
  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const next = this.chain.then(job, job);
    this.chain = next.catch(() => {});
    return next;
  }

  private async send(line: string, quiet = false) {
    if (!quiet) this.onLog("tx", line);
    await this.transport.write(line);
  }

  private ask(cmd: string, match: (line: string) => boolean, timeoutMs = 3000, quiet = false): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        reject(new Error(`The pad did not answer "${cmd.split(":")[0]}".`));
      }, timeoutMs);
      this.pending = { match, resolve, reject, timer };
      this.send(cmd, quiet).catch((err) => {
        clearTimeout(timer);
        this.pending = null;
        reject(err);
      });
    });
  }

  private request(cmd: string, prefix: string, timeoutMs?: number) {
    return this.exclusive(() => this.ask(cmd, (l) => l.startsWith(prefix) || l.startsWith("ERR:"), timeoutMs));
  }

  /** Check that something on the other end speaks the protocol. */
  async hello(): Promise<DeviceInfo> {
    let ok = false;
    for (let attempt = 0; attempt < 4 && !ok; attempt++) {
      try {
        await this.exclusive(() => this.ask("PING", (l) => l === "PONG", 700));
        ok = true;
      } catch { /* the pad may still be booting: try again */ }
    }
    if (!ok) throw new Error("No CtrlWright answered on that port.");
    return this.info();
  }

  async info(): Promise<DeviceInfo> {
    try {
      const line = await this.exclusive(() => this.ask("GET_INFO", (l) => l.startsWith("INFO:"), 700));
      // INFO:FW:<v>:USB:<0|1>:BLE:<0|1>:OUT:<mode>:PROFILE:<n>[:OTA:1:SLOT:<app0|app1>][:LOCK:<0|1|2>:PIN:<0|1>]
      const f = line.split(":");
      const v: Record<string, string> = {};
      for (let i = 1; i + 1 < f.length; i += 2) v[f[i]] = f[i + 1];
      this.keys2 = v.KEYS === "2";
      return {
        firmware: v.FW ?? "?", usb: v.USB === "1", ble: v.BLE === "1", output: (v.OUT as OutputMode) ?? "AUTO",
        profile: Number(v.PROFILE) || 0, ota: v.OTA === "1",
        lock: LOCK_STATES[Number(v.LOCK)] ?? "none", pin: v.PIN === "1", lockable: v.LOCK !== undefined,
        keys2: this.keys2, wifi: v.WIFI === undefined ? null : (["off", "on", "connected"] as const)[Number(v.WIFI)] ?? "off",
        maxSteps: Number(v.MAXSTEPS) || OLD_MAX_SEQ_STEPS,
        slot: v.SLOT ?? "", bootMhz: v.BOOTMHZ === undefined ? null : Number(v.BOOTMHZ) || null,
      };
    } catch {
      this.keys2 = false;
      return {
        firmware: "legacy", usb: true, ble: false, output: "USB", profile: 0, ota: false, lock: "none", pin: false, lockable: false,
        keys2: false, wifi: null, maxSteps: OLD_MAX_SEQ_STEPS, slot: "", bootMhz: null,
      };
    }
  }

  /**
   * Send new firmware. The pad writes it into its spare program slot, checks the MD5 and restarts into it,
   * so the serial port goes away at the end. If anything fails the pad keeps running its current firmware.
   */
  async updateFirmware(fw: FirmwareFile, onProgress: (done: number, total: number) => void = () => {}) {
    const CHUNK = 768;                                // 1024 base64 characters per line
    await this.exclusive(async () => {
      const ok = (prefix: string) => (l: string) => l.startsWith(prefix) || l.startsWith("ERR:");
      const check = (reply: string) => {
        if (reply.startsWith("ERR:")) throw new Error(`The pad refused the update (${reply.slice(4).replace(/^FW:/, "")}).`);
      };
      check(await this.ask(`FW_BEGIN:${fw.bytes.length}:${fw.md5}`, ok("ACK:FW_BEGIN"), 8000));
      try {
        for (let pos = 0; pos < fw.bytes.length; pos += CHUNK) {
          const line = `FW_DATA:${toBase64(fw.bytes.subarray(pos, pos + CHUNK))}`;
          check(await this.ask(line, ok("ACK:FW_DATA"), 4000, true));
          onProgress(Math.min(pos + CHUNK, fw.bytes.length), fw.bytes.length);
        }
        check(await this.ask("FW_END", ok("ACK:FW_END"), 15000));
      } catch (err) {
        await this.send("FW_ABORT").catch(() => {});
        throw err;
      }
    });
  }

  async setOutput(mode: OutputMode) { await this.request(`SET_OUTPUT:${mode}`, "ACK:OUTPUT"); }
  async forgetBonds() { await this.request("BLE_FORGET", "ACK:BLE_FORGET"); }
  async setPage(page: number) { await this.request(`SET_PAGE:${page}`, "ACK:PAGE"); }

  /** Give the pad the PC's local date and time (it has no battery-backed clock). */
  async setTime(now = new Date()) {
    const localSeconds = Math.floor(now.getTime() / 1000) - now.getTimezoneOffset() * 60;
    try {
      await this.exclusive(() => this.ask(`SET_TIME:${localSeconds}`, (l) => l === "ACK:TIME", 600, true));
      return true;
    } catch {
      return false;
    }
  }

  /** What is playing on the PC, for the pad's top bar ("" = nothing). Send again every few seconds as a keep-alive. */
  async setMedia(text: string) {
    try {
      await this.exclusive(() => this.ask(`SET_MEDIA:${limitBytes(padText(text), 120)}`, (l) => l === "ACK:MEDIA", 600, true));
    } catch { /* older firmware: no now-playing text */ }
  }

  /** Lock the pad until its PIN is entered (or the app unlocks it). Fails if no PIN is set. */
  async lockNow() {
    const reply = await this.request("LOCK", "ACK:LOCK");
    if (reply.startsWith("ERR:")) throw new Error("Set a PIN first.");
  }

  async unlock() { await this.request("UNLOCK", "ACK:UNLOCK"); }

  /** Tell the pad whether the PC is locked: it locks and unlocks with the PC. */
  async setPcLock(locked: boolean) {
    try {
      await this.exclusive(() => this.ask(`PC_LOCK:${locked ? 1 : 0}`, (l) => l === "ACK:PC_LOCK", 800, true));
    } catch { /* older firmware */ }
  }

  /** Set the pad's PIN (4 to 8 digits, each 1 to 9), or remove it with "". */
  async setPin(pin: string) {
    if (pin && !/^[1-9]{4,8}$/.test(pin)) throw new Error("The PIN must be 4 to 8 digits, each from 1 to 9.");
    const reply = await this.request(`SET_PIN:${pin}`, "ACK:PIN");
    if (reply.startsWith("ERR:")) throw new Error("The pad did not accept the PIN.");
  }

  /** The PC's master volume, so the pad can show it when it changes the volume. Send on change and as a keep-alive. */
  async setVolume(percent: number, muted: boolean) {
    try {
      await this.exclusive(() => this.ask(`SET_VOLUME:${Math.round(percent)}:${muted ? 1 : 0}`, (l) => l === "ACK:VOLUME", 600, true));
    } catch { /* older firmware */ }
  }

  /** The PC went to sleep or turned its screen off (true), or woke (false): the pad's screen follows. */
  async setPcSleep(asleep: boolean) {
    if (!this.keys2) return;
    try {
      await this.exclusive(() => this.ask(`PC_SLEEP:${asleep ? 1 : 0}`, (l) => l === "ACK:PC_SLEEP", 800, true));
    } catch { /* not answered: nothing to do */ }
  }

  /** Set a toggle key's state, for example from the real microphone mute state. */
  async setToggle(slot: number, on: boolean) {
    if (!this.keys2) return;
    await this.request(`SET_TOGGLE:${slot}:${on ? 1 : 0}`, "ACK:TOGGLE");
  }

  /** The Wi-Fi network the pad joins for its own web requests ("" forgets it). Stays on the pad. */
  async setWifi(ssid: string, password: string) {
    await this.request(`WIFI_SET:${utf8ToBase64(ssid)}:${utf8ToBase64(password)}`, "ACK:WIFI_SET", 4000);
  }

  async enableWifi(on: boolean) { await this.request(`WIFI_ENABLE:${on ? 1 : 0}`, "ACK:WIFI_ENABLE", 4000); }

  async wifiState(): Promise<WifiState | null> {
    try {
      const line = await this.request("GET_WIFI", "WIFI:", 1500);
      const f = line.split(":");          // WIFI:<on>:<connected>:<b64 ssid>:<ip>:<rssi>
      return { enabled: f[1] === "1", connected: f[2] === "1", ssid: base64ToUtf8(f[3] ?? ""), ip: f[4] ?? "", rssi: Number(f[5]) || 0 };
    } catch {
      return null;
    }
  }

  /** The profiles stored on the pad. Firmware without profiles reports a single one. */
  async listProfiles(): Promise<PadProfile[]> {
    return this.exclusive(async () => {
      const lines: string[] = [];
      this.collector = (l) => lines.push(l);
      try {
        await this.ask("GET_PROFILES", (l) => l === "END_PROFILES", 1500);
      } catch {
        return [{ index: 0, name: "Profile 1", active: true }];
      } finally {
        this.collector = null;
      }
      const out: PadProfile[] = [];
      for (const l of lines) {
        const m = l.match(/^PROF:(\d+):([01]):(.*)$/);
        if (m) out.push({ index: Number(m[1]), active: m[2] === "1", name: m[3] });
      }
      return out.length ? out : [{ index: 0, name: "Profile 1", active: true }];
    });
  }

  async setProfile(index: number) { await this.request(`SET_PROFILE:${index}`, "ACK:PROFILE:", 4000); }

  async renameProfile(index: number, name: string) {
    const clean = limitBytes(padText(name).replace(/:/g, ""), PROFILE_NAME_BYTES) || `Profile ${index + 1}`;
    await this.request(`SET_PROFILE_NAME:${index}:${clean}`, "ACK:PROFILE_NAME");
    return clean;
  }

  /** Download one key's picture from the pad as a PNG data URL (null if it has none). */
  async readImage(slot: number, second = false): Promise<string | null> {
    return this.exclusive(async () => {
      const chunks: string[] = [];
      this.collector = (l) => { if (l.startsWith("IMGD:")) chunks.push(l.slice(5)); };
      let end: string;
      try {
        end = await this.ask(`GET_IMG:${slot}${second ? ":B" : ""}`, (l) => l === `END_IMG:${slot}` || l === `NO_IMG:${slot}`, 6000, true);
      } finally {
        this.collector = null;
      }
      if (end.startsWith("NO_IMG") || chunks.length === 0) return null;
      const bin = atob(chunks.join(""));
      return rgb565ToDataUrl(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    });
  }

  /** Everything the active profile holds: keys, sequences and pictures. */
  async readAll(onProgress: (done: number, total: number) => void = () => {}): Promise<Profile> {
    const profile = await this.readConfig();
    const withImage = profile.slots.map((s, i) => (s.deviceHasImage ? i : -1)).filter((i) => i >= 0);
    let done = 0;
    onProgress(0, withImage.length);
    for (const i of withImage) {
      let image: string | null = null;
      try {
        image = await this.readImage(i);
      } catch { /* firmware that cannot send pictures back: keep the "picture on the pad" marker */ }
      if (image) {
        profile.slots[i].image = image;
        profile.slots[i].deviceHasImage = false;
      }
      onProgress(++done, withImage.length);
    }
    for (let i = 0; i < MAX_SLOTS; i++) {
      const s = profile.slots[i];
      if (!s.deviceHasImage2) continue;
      try {
        const image = await this.readImage(i, true);
        if (image) { s.image2 = image; s.deviceHasImage2 = false; }
      } catch { /* keep the marker */ }
    }
    return profile;
  }

  /** Ask the pad to draw its own test picture on a key (firmware 2.0.1+). */
  async testPicture(slot: number) {
    const reply = await this.request(`IMG_TEST:${slot}`, "ACK:IMG_TEST", 4000);
    if (reply.startsWith("ERR:")) throw new Error(`The pad could not make the test picture: ${reply}`);
  }

  async readConfig(): Promise<Profile> {
    return this.exclusive(async () => {
      const lines: string[] = [];
      this.collector = (l) => lines.push(l);
      try {
        await this.ask("GET_CONFIG", (l) => l === "END_CONFIG", 8000);
      } finally {
        this.collector = null;
      }
      return parseConfig(lines);
    });
  }

  /**
   * Write everything that differs from `known` (what the pad is believed to hold; null = unknown).
   * Calls onProgress(done, total) after each slot.
   */
  async writeProfile(profile: Profile, known: Profile | null, onProgress: (done: number, total: number) => void = () => {}) {
    const changed: number[] = [];
    for (let i = 0; i < MAX_SLOTS; i++) {
      const page = Math.floor(i / SLOTS_PER_PAGE), local = i % SLOTS_PER_PAGE;
      const inUse = local < profile.pageCounts[page];
      if (!known ? inUse : !sameOnDevice(profile.slots[i], known.slots[i])) changed.push(i);
    }
    let done = 0;
    onProgress(0, changed.length);
    for (const i of changed) {
      await this.writeSlot(i, profile.slots[i], known?.slots[i] ?? null);
      onProgress(++done, changed.length);
    }
    for (let p = 0; p < MAX_PAGES; p++) {
      if (!known || known.pageCounts[p] !== profile.pageCounts[p]) {
        await this.request(`SET_SLOT_COUNT:${p}:${profile.pageCounts[p]}`, "ACK:COUNT");
      }
    }
    return changed.length;
  }

  private async writeSlot(i: number, slot: Slot, known: Slot | null) {
    const expect = async (cmd: string, prefix: string, timeout?: number) => {
      const reply = await this.request(cmd, prefix, timeout);
      if (reply.startsWith("ERR:")) throw new Error(`The pad rejected key ${i + 1}: ${reply}`);
    };
    if (!this.keys2 && needsNewFirmware(slot)) {
      throw new Error(`Key ${(i % SLOTS_PER_PAGE) + 1} on page ${Math.floor(i / SLOTS_PER_PAGE) + 1} uses features that need ` +
        "firmware 2.9 or later (double press, hold, two states, text or web request). Update the pad's firmware first.");
    }
    const keys = (a: KeyAction) => [...a.keys, 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS).join(",");
    const wire = (t: SlotType) => (t === "SEQ" ? "HID" : t);    // a sequence becomes one at SEQ_END

    // a key that used to have steps, a text or a request must have them removed first (this also resets its kind)
    const hadData = (a: KeyAction | null) => !a || a.type === "SEQ" || a.type === "TXT" || a.type === "WEB";
    if (slot.type !== "SEQ" && hadData(known)) await expect(`SET_SEQ:${i}:0`, "ACK:SET_SEQ");
    await expect(`SET_SLOT:${i}:${wire(slot.type)}:${sanitizeLabel(slot.label)}:${slot.mods}:${keys(slot)}:${sanitizeEvent(slot.event)}`, `ACK:${i}`);
    await this.writeActionData(i, 0, slot, expect);

    if (this.keys2) {
      let mask = 1;
      for (const v of VARIANTS) if (slot.alt[v] && (v !== "second" || slot.toggle)) mask |= 1 << VARIANT_NUMBER[v];
      await expect(`SET_KEY:${i}:${slot.toggle ? 1 : 0}:${mask}`, "ACK:KEY");
      for (const v of VARIANTS) {
        const a = slot.alt[v];
        if (!a || (v === "second" && !slot.toggle)) continue;
        const was = known?.alt[v] ?? null;
        if (known && sameAction(a, was)) continue;
        const n = VARIANT_NUMBER[v];
        if (a.type !== "SEQ" && hadData(was)) await expect(`SET_SEQ:${i}:0:${n}`, "ACK:SET_SEQ");
        await expect(`SET_ACT:${i}:${n}:${wire(a.type)}:${a.mods}:${keys(a)}:${sanitizeEvent(a.event)}`, "ACK:ACT");
        await this.writeActionData(i, n, a, expect);
      }
      if (slot.toggle && (!known || known.label2 !== slot.label2 || !known.toggle)) {
        await expect(`SET_LABEL2:${i}:${sanitizeLabel(slot.label2)}`, "ACK:LABEL2");
      }
    }

    await this.writePicture(i, false, slot.image, slot.deviceHasImage, known ? known.image : null, !known || !!known.image || known.deviceHasImage);
    if (this.keys2 && slot.toggle) {
      const knownHad = !known || !known.toggle || !!known.image2 || known.deviceHasImage2;
      await this.writePicture(i, true, slot.image2, slot.deviceHasImage2, known?.toggle ? known.image2 : null, knownHad);
    }
  }

  /** Steps, text or request of one action (variant 0 = the press). */
  private async writeActionData(i: number, v: number, a: KeyAction, expect: (cmd: string, prefix: string, timeout?: number) => Promise<void>) {
    const sfx = v ? `:${v}` : "";
    if (a.type === "SEQ") {
      const steps = a.steps.slice(0, this.keys2 ? MAX_SEQ_STEPS : OLD_MAX_SEQ_STEPS);
      await expect(`SET_SEQ:${i}:${steps.length}${sfx}`, "ACK:SET_SEQ");
      for (let s = 0; s < steps.length; s++) {
        const st = steps[s];
        const action = this.keys2 ? stepAction(st) : st.keyDown ? 1 : 0;
        await expect(`SEQ_STEP:${i}:${s}:${st.keycode}:${st.mods}:${st.delayMs}:${action}${sfx}`, "ACK:SEQ_STEP");
      }
      await expect(`SEQ_END:${i}${sfx}`, "ACK:SEQ_END");
    } else if (a.type === "TXT") {
      await expect(`SET_TEXT:${i}:${v}:${utf8ToBase64(limitBytes(a.text, MAX_TEXT_BYTES))}`, "ACK:TEXT", 4000);
    } else if (a.type === "WEB") {
      const spec = webSpec(a.web ?? parseWebSpec(""));
      if (new TextEncoder().encode(spec).length > MAX_WEB_BYTES) throw new Error(`The web request on key ${i + 1} is too long (at most ${MAX_WEB_BYTES} bytes).`);
      await expect(`SET_WEB:${i}:${v}:${utf8ToBase64(spec)}`, "ACK:WEB", 4000);
    }
  }

  private async writePicture(i: number, second: boolean, image: string | null, onPadOnly: boolean, knownImage: string | null, knownHad: boolean) {
    const sfx = second ? ":B" : "";
    if (image && knownImage !== image) {
      const b64 = await imageToRgb565Base64(image);
      const begin = await this.request(`IMG_BEGIN:${i}${sfx}`, "ACK:IMG_BEGIN");
      if (begin.startsWith("ERR:")) throw new Error(`The pad could not take the picture for key ${i + 1}: ${begin}`);
      // Short lines (under 256 bytes) fit any receive buffer. Firmware 2.0.1+ answers every chunk,
      // so the upload paces itself; older firmware says nothing and gets a fixed pause instead.
      const CHUNK = 240;
      let acked = true;
      for (let c = 0; c < b64.length; c += CHUNK) {
        const line = `IMG_DATA:${b64.slice(c, c + CHUNK)}`;
        if (acked) {
          try {
            const reply = await this.exclusive(() => this.ask(line, (l) => l.startsWith("ACK:IMG_DATA") || l.startsWith("ERR:"), 700, true));
            if (reply.startsWith("ERR:")) throw new Error(`The pad rejected the picture for key ${i + 1}: ${reply}`);
          } catch (err) {
            if (err instanceof Error && err.message.startsWith("The pad rejected")) throw err;
            acked = false;                       // no reply: the first firmware, carry on with pauses
          }
        } else {
          await this.exclusive(() => this.send(line, true));
          await sleep(20);
        }
      }
      const done = await this.request(`IMG_END:${i}`, "ACK:IMG:", 6000);
      if (done.startsWith("ERR:IMG_SHORT")) {
        throw new Error(`The picture for key ${i + 1} did not arrive completely (${done}). Try sending again.`);
      }
      if (done.startsWith("ERR:")) throw new Error(`The pad could not store the picture for key ${i + 1}: ${done}`);
    } else if (!image && !onPadOnly && knownHad) {
      const reply = await this.request(`CLR_IMG:${i}${sfx}`, "ACK:CLR_IMG");
      if (reply.startsWith("ERR:")) throw new Error(`The pad rejected key ${i + 1}: ${reply}`);
    }
  }
}

/** Turn the GET_CONFIG reply into a profile. Images are not sent back by the pad, only a flag. */
export function parseConfig(lines: string[]): Profile {
  const profile: Profile = { pageCounts: [0, 0, 0], slots: Array.from({ length: MAX_SLOTS }, emptySlot) };
  const variantName = (v: number) => VARIANTS.find((name) => VARIANT_NUMBER[name] === v);
  const actionAt = (i: number, v: number): KeyAction | null => {
    if (!(i >= 0 && i < MAX_SLOTS)) return null;
    if (v === 0) return profile.slots[i];
    const name = variantName(v);
    if (!name) return null;
    return (profile.slots[i].alt[name] ??= emptyAction());
  };
  for (const line of lines) {
    let m: RegExpMatchArray | null;
    if ((m = line.match(/^PAGE:(\d+):COUNT:(\d+)$/))) {
      if (Number(m[1]) < MAX_PAGES) profile.pageCounts[Number(m[1])] = Math.min(SLOTS_PER_PAGE, Number(m[2]));
    } else if (line.startsWith("SLOT:")) {
      // SLOT:<i>:<type>:<label>:<mods>:<k,k,k,k,k,k>:<event (may contain ':')>:<hasImage>
      const parts = line.split(":");
      const i = Number(parts[1]);
      if (!(i >= 0 && i < MAX_SLOTS) || parts.length < 8) continue;
      const s = profile.slots[i];
      s.type = asType(parts[2]);
      s.label = parts[3];
      s.mods = Number(parts[4]) || 0;
      s.keys = [...parts[5].split(",").map((k) => Number(k) || 0), 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS);
      s.event = parts.slice(6, parts.length - 1).join(":");
      s.deviceHasImage = parts[parts.length - 1] === "1";
    } else if ((m = line.match(/^KEY:(\d+):(\d+):(\d+):([01]):([01]):(.*)$/))) {
      const i = Number(m[1]);
      if (i >= MAX_SLOTS) continue;
      const s = profile.slots[i];
      s.toggle = (Number(m[2]) & 1) !== 0;
      s.toggleOn = m[4] === "1";
      s.deviceHasImage2 = m[5] === "1";
      s.label2 = m[6];
    } else if ((m = line.match(/^ACT:(\d+):(\d+):([A-Z]+):(\d+):([\d,]*):(.*)$/))) {
      const a = actionAt(Number(m[1]), Number(m[2]));
      if (!a) continue;
      a.type = asType(m[3]);
      a.mods = Number(m[4]) || 0;
      a.keys = [...m[5].split(",").map((k) => Number(k) || 0), 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS);
      a.event = m[6];
    } else if ((m = line.match(/^STEP:(\d+):(\d+):(\d+):(\d+):(\d+):(\d+)(?::(\d+))?$/))) {
      const a = actionAt(Number(m[1]), Number(m[7] ?? 0)), si = Number(m[2]);
      if (a && si < MAX_SEQ_STEPS) {
        const act = Number(m[6]);
        a.steps[si] = { keycode: Number(m[3]), mods: Number(m[4]), delayMs: Number(m[5]), keyDown: act === 1, ...(act === 2 ? { char: true } : {}) };
      }
    } else if ((m = line.match(/^(TEXT|WEB):(\d+):(\d+):([A-Za-z0-9+/=]*)$/))) {
      const a = actionAt(Number(m[2]), Number(m[3]));
      if (!a) continue;
      const text = base64ToUtf8(m[4]);
      if (m[1] === "TEXT") a.text = text;
      else a.web = parseWebSpec(text);
    }
  }
  const fill = (a: KeyAction) => { a.steps = Array.from(a.steps, (st) => st ?? { keycode: 0, mods: 0, delayMs: 0, keyDown: false }); };
  for (const s of profile.slots) {
    fill(s);
    for (const v of VARIANTS) if (s.alt[v]) fill(s.alt[v]!);
    if (!s.toggle) s.alt.second = null;
  }
  return profile;
}
