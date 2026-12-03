// Client for the pad's line-based serial protocol (firmware/src/protocol.cpp).
import {
  emptySlot, imageToRgb565Base64, limitBytes, MAX_KEYS, MAX_PAGES, MAX_SEQ_STEPS, MAX_SLOTS, padText, PROFILE_NAME_BYTES,
  rgb565ToDataUrl, sameOnDevice, sanitizeEvent, sanitizeLabel, SLOTS_PER_PAGE, type PadProfile, type Profile, type Slot,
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
}

/** none: unlocked. pc: locked because the PC is locked. pin: locked until the PIN (or the app) unlocks it. */
export type LockState = "none" | "pc" | "pin";
const LOCK_STATES: LockState[] = ["none", "pc", "pin"];

export type DeviceEvent =
  | { type: "fired"; slot: number }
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

  constructor(readonly transport: Transport) {
    transport.onLine = (line) => this.handleLine(line);
  }

  private handleLine(line: string) {
    if (!/^(STEP:|SLOT:|ACK:IMG_DATA|ACK:FW_DATA|IMGD:|ACK:MEDIA|ACK:TIME|ACK:VOLUME|ACK:PC_LOCK)/.test(line)) this.onLog("rx", line);
    if (this.collector) this.collector(line);
    if (this.pending && this.pending.match(line)) {
      const p = this.pending;
      this.pending = null;
      clearTimeout(p.timer);
      p.resolve(line);
      return;
    }
    if (line.startsWith("FIRED:")) this.onEvent({ type: "fired", slot: Number(line.slice(6)) });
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
      return {
        firmware: v.FW ?? "?", usb: v.USB === "1", ble: v.BLE === "1", output: (v.OUT as OutputMode) ?? "AUTO",
        profile: Number(v.PROFILE) || 0, ota: v.OTA === "1",
        lock: LOCK_STATES[Number(v.LOCK)] ?? "none", pin: v.PIN === "1", lockable: v.LOCK !== undefined,
      };
    } catch {
      return { firmware: "legacy", usb: true, ble: false, output: "USB", profile: 0, ota: false, lock: "none", pin: false, lockable: false };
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
  async readImage(slot: number): Promise<string | null> {
    return this.exclusive(async () => {
      const chunks: string[] = [];
      this.collector = (l) => { if (l.startsWith("IMGD:")) chunks.push(l.slice(5)); };
      let end: string;
      try {
        end = await this.ask(`GET_IMG:${slot}`, (l) => l === `END_IMG:${slot}` || l === `NO_IMG:${slot}`, 6000, true);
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
      if (reply.startsWith("ERR:")) throw new Error(`The pad rejected slot ${i + 1}: ${reply}`);
    };
    // a slot that used to be a sequence must have its steps removed first (this also resets its type)
    if (slot.type !== "SEQ" && (!known || known.type === "SEQ")) await expect(`SET_SEQ:${i}:0`, "ACK:SET_SEQ");

    const keys = [...slot.keys, 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS).join(",");
    const type = slot.type === "CDC" ? "CDC" : "HID";
    await expect(`SET_SLOT:${i}:${type}:${sanitizeLabel(slot.label)}:${slot.mods}:${keys}:${sanitizeEvent(slot.event)}`, `ACK:${i}`);

    if (slot.type === "SEQ") {
      const steps = slot.steps.slice(0, MAX_SEQ_STEPS);
      await expect(`SET_SEQ:${i}:${steps.length}`, "ACK:SET_SEQ");
      for (let s = 0; s < steps.length; s++) {
        const st = steps[s];
        await expect(`SEQ_STEP:${i}:${s}:${st.keycode}:${st.mods}:${st.delayMs}:${st.keyDown ? 1 : 0}`, "ACK:SEQ_STEP");
      }
      await expect(`SEQ_END:${i}`, "ACK:SEQ_END");
    }

    if (slot.image && (!known || known.image !== slot.image)) {
      const b64 = await imageToRgb565Base64(slot.image);
      await expect(`IMG_BEGIN:${i}`, "ACK:IMG_BEGIN");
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
    } else if (!slot.image && !slot.deviceHasImage && (!known || known.image || known.deviceHasImage)) {
      await expect(`CLR_IMG:${i}`, "ACK:CLR_IMG");
    }
  }
}

/** Turn the GET_CONFIG reply into a profile. Images are not sent back by the pad, only a flag. */
export function parseConfig(lines: string[]): Profile {
  const profile: Profile = { pageCounts: [0, 0, 0], slots: Array.from({ length: MAX_SLOTS }, emptySlot) };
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
      s.type = parts[2] === "CDC" || parts[2] === "SEQ" ? parts[2] : "HID";
      s.label = parts[3];
      s.mods = Number(parts[4]) || 0;
      s.keys = [...parts[5].split(",").map((k) => Number(k) || 0), 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS);
      s.event = parts.slice(6, parts.length - 1).join(":");
      s.deviceHasImage = parts[parts.length - 1] === "1";
    } else if ((m = line.match(/^STEP:(\d+):(\d+):(\d+):(\d+):(\d+):(\d+)$/))) {
      const i = Number(m[1]), si = Number(m[2]);
      if (i < MAX_SLOTS && si < MAX_SEQ_STEPS) {
        profile.slots[i].steps[si] = { keycode: Number(m[3]), mods: Number(m[4]), delayMs: Number(m[5]), keyDown: m[6] === "1" };
      }
    }
  }
  for (const s of profile.slots) s.steps = Array.from(s.steps, (st) => st ?? { keycode: 0, mods: 0, delayMs: 0, keyDown: false });
  return profile;
}
