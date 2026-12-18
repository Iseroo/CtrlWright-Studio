// A Transport moves text lines to and from the pad. Two implementations:
//   WebSerialTransport  the real USB serial port (Web Serial, built into Electron/Chromium)
//   MockTransport       a simulated pad that speaks the same protocol. Development only (npm run dev, "?sim"):
//                       it is not reachable from the packaged app.
import { IMG_H, IMG_W, MAX_PAGES, MAX_SLOTS, SLOTS_PER_PAGE } from "./model";

export interface Transport {
  readonly name: string;
  onLine: (line: string) => void;
  onClose: () => void;
  open(): Promise<void>;
  close(): Promise<void>;
  write(line: string): Promise<void>;
}

export class WebSerialTransport implements Transport {
  onLine: (line: string) => void = () => {};
  onClose: () => void = () => {};
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private closing = false;

  constructor(readonly port: SerialPort, readonly name: string) {}

  async open() {
    await this.port.open({ baudRate: 115200, bufferSize: 16384 });
    this.writer = this.port.writable!.getWriter();
    void this.readLoop();
  }

  private async readLoop() {
    const decoder = new TextDecoder();
    let buffer = "";
    try {
      this.reader = this.port.readable!.getReader();
      for (;;) {
        const { value, done } = await this.reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          const line = buffer.slice(0, nl).replace(/\r$/, "");
          buffer = buffer.slice(nl + 1);
          if (line) this.onLine(line);
        }
      }
    } catch {
      // unplugged or port error: fall through to close
    } finally {
      try { this.reader?.releaseLock(); } catch { /* already released */ }
      if (!this.closing) {
        await this.close();
        this.onClose();
      }
    }
  }

  async write(line: string) {
    if (!this.writer) throw new Error("Not connected");
    await this.writer.write(new TextEncoder().encode(line + "\n"));
  }

  async close() {
    if (this.closing) return;
    this.closing = true;
    try { await this.reader?.cancel(); } catch { /* ignore */ }
    try { this.reader?.releaseLock(); } catch { /* ignore */ }      // a locked stream would make close() fail
    try { this.writer?.releaseLock(); } catch { /* ignore */ }
    try { await this.port.close(); } catch { /* ignore */ }
  }
}

interface MockStep { code: number; mods: number; delayMs: number; action: number }
interface MockAct {
  type: "HID" | "CDC" | "SEQ" | "TXT" | "WEB";
  mods: number;
  keys: number[];
  event: string;
  steps: MockStep[];
  blob: string;           // base64 text (TXT) or request (WEB)
}
interface MockSlot {
  label: string;
  image: string;          // base64 of the RGB565 data, "" = none
  image2: string;
  flags: number;
  altMask: number;
  toggle: boolean;
  label2: string;
  acts: MockAct[];        // press, double, hold, second
}
interface MockProfile { name: string; counts: number[]; slots: MockSlot[] }

const mockAct = (): MockAct => ({ type: "HID", mods: 0, keys: [0, 0, 0, 0, 0, 0], event: "", steps: [], blob: "" });

function mockProfile(name: string): MockProfile {
  const d: [string, number, number][] = [["Copy", 99, 1], ["Paste", 118, 1], ["Undo", 122, 1], ["Vol -", 0xf2, 0], ["Play", 0xf0, 0],
    ["Vol +", 0xf1, 0], ["Save", 115, 1], ["SelAll", 97, 1], ["Mute", 0xf3, 0]];
  const slots: MockSlot[] = [];
  for (let i = 0; i < MAX_SLOTS; i++) {
    const def = d[i];
    const acts = [mockAct(), mockAct(), mockAct(), mockAct()];
    if (def) { acts[0].mods = def[2]; acts[0].keys = [def[1], 0, 0, 0, 0, 0]; }
    slots.push({ label: def ? def[0] : "", image: "", image2: "", flags: 0, altMask: 1, toggle: false, label2: "", acts });
  }
  return { name, counts: [9, 0, 0], slots };
}

const SIM_STEPS = 64;

/** Behaves like firmware 2.9 as far as the serial protocol goes. */
let simSlot = "app0";        // the simulated pad's running program slot; an update switches it, as on the real pad

export class MockTransport implements Transport {
  readonly name = "Simulated pad";
  onLine: (line: string) => void = () => {};
  onClose: () => void = () => {};
  private profiles = [1, 2, 3, 4].map((n) => mockProfile(`Profile ${n}`));
  private active = 0;
  private page = 0;
  private out = "AUTO";
  /** Bootloader flash speed the simulated pad reports; the app's repair sets it to 40 (development only). */
  bootMhz = 80;
  private img: { slot: number; second: boolean; data: string } | null = null;
  private fw: { size: number; got: number } | null = null;
  private open_ = false;
  private wifi = { on: false, ssid: "", connected: false };
  media = "";
  volume = "";
  lock = 0;               // 0 none, 1 PC, 2 PIN
  pin = "";
  sleeping = false;

  private get p() { return this.profiles[this.active]; }

  async open() { this.open_ = true; }
  async close() { this.open_ = false; }

  private reply(...lines: string[]) {
    lines.forEach((l, i) => setTimeout(() => this.open_ && this.onLine(l), 3 + Math.floor(i / 8)));
  }

  /** Pretend a key was pressed on the pad (variant: 0 press, 1 double, 2 hold). */
  simulatePress(local: number, variant = 0) {
    const gi = this.page * SLOTS_PER_PAGE + local;
    const s = this.p.slots[gi];
    if (local >= this.p.counts[this.page]) return;
    const used = variant && s.altMask & (1 << variant) ? variant : 0;
    const isToggle = (s.flags & 1) !== 0 && used === 0;           // only a plain press switches a two-state key
    const a = s.acts[isToggle && s.toggle ? 3 : used];
    const out: string[] = [];
    if (a.type === "CDC") out.push(`EVENT:${a.event}`);
    if (a.type === "TXT") out.push(`TYPE:${a.blob}`);
    if (a.type === "WEB") out.push(`WEB:${gi}:${this.wifi.connected ? 200 : -1}`);
    if (isToggle) {
      s.toggle = !s.toggle;
      out.push(`TOGGLE:${gi}:${s.toggle ? 1 : 0}`);
    }
    out.push(used ? `FIRED:${gi}:${used}` : `FIRED:${gi}`);
    this.reply(...out);
  }

  async write(line: string) {
    const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < MAX_SLOTS;
    const slots = this.p.slots, counts = this.p.counts;
    const variantOk = (v: number) => Number.isInteger(v) && v >= 0 && v < 4;
    if (line === "PING") return this.reply("PONG");
    if (line === "GET_INFO") {
      return this.reply(`INFO:FW:2.9.0-sim:USB:1:BLE:0:OUT:${this.out}:PROFILE:${this.active}:OTA:1:SLOT:${simSlot}:LOCK:${this.lock}:PIN:${this.pin ? 1 : 0}` +
        `:KEYS:2:WIFI:${this.wifi.connected ? 2 : this.wifi.on ? 1 : 0}:MAXSTEPS:${SIM_STEPS}:BOOTMHZ:${this.bootMhz}`);
    }
    if (line === "LOCK") {
      if (!this.pin) return this.reply("ERR:NO_PIN");
      if (this.lock !== 2) { this.lock = 2; return this.reply("LOCKED:2", "ACK:LOCK"); }
      return this.reply("ACK:LOCK");
    }
    if (line === "UNLOCK") {
      const was = this.lock;
      this.lock = 0;
      return was ? this.reply("UNLOCKED", "ACK:UNLOCK") : this.reply("ACK:UNLOCK");
    }
    if (line.startsWith("PC_LOCK:")) {
      const on = line.slice(8) === "1";
      if (on && this.lock === 0) { this.lock = 1; return this.reply("LOCKED:1", "ACK:PC_LOCK"); }
      if (!on && this.lock === 1) { this.lock = 0; return this.reply("UNLOCKED", "ACK:PC_LOCK"); }
      return this.reply("ACK:PC_LOCK");
    }
    if (line.startsWith("PC_SLEEP:")) { this.sleeping = line.endsWith("1"); return this.reply("ACK:PC_SLEEP"); }
    if (line.startsWith("WIFI_SET:")) {
      const [ssid] = line.slice(9).split(":");
      this.wifi = { on: !!ssid, ssid: ssid ? atob(ssid) : "", connected: !!ssid };
      return this.reply("ACK:WIFI_SET");
    }
    if (line.startsWith("WIFI_ENABLE:")) {
      this.wifi.on = line.endsWith("1");
      this.wifi.connected = this.wifi.on && !!this.wifi.ssid;
      return this.reply("ACK:WIFI_ENABLE");
    }
    if (line === "GET_WIFI") {
      const w = this.wifi;
      return this.reply(`WIFI:${w.on ? 1 : 0}:${w.connected ? 1 : 0}:${btoa(w.ssid)}:${w.connected ? "192.168.1.77" : ""}:${w.connected ? -58 : 0}`);
    }
    if (line.startsWith("SET_PIN:")) {
      const pin = line.slice(8);
      if (pin && !/^[1-9]{4,8}$/.test(pin)) return this.reply("ERR:PIN_FORMAT");
      this.pin = pin;
      if (!pin && this.lock === 2) { this.lock = 0; return this.reply("UNLOCKED", "ACK:PIN"); }
      return this.reply("ACK:PIN");
    }
    if (line.startsWith("SET_VOLUME:")) { this.volume = line.slice(11); return this.reply("ACK:VOLUME"); }
    if (line.startsWith("FW_BEGIN:")) { this.fw = { size: Number(line.split(":")[1]), got: 0 }; return this.reply("ACK:FW_BEGIN"); }
    if (line.startsWith("FW_DATA:")) {
      if (!this.fw) return this.reply("ERR:FW:NOT_STARTED");
      this.fw.got += atob(line.slice(8)).length;
      return this.reply(`ACK:FW_DATA:${this.fw.got}`);
    }
    if (line === "FW_ABORT") { this.fw = null; return this.reply("ACK:FW_ABORT"); }
    if (line === "FW_END") {
      if (!this.fw || this.fw.got !== this.fw.size) return this.reply("ERR:FW:SHORT");
      this.fw = null;
      simSlot = simSlot === "app0" ? "app1" : "app0";
      this.reply("ACK:FW_END");
      setTimeout(() => { this.open_ = false; this.onClose(); }, 300);     // the pad restarts
      return;
    }
    if (line.startsWith("SET_OUTPUT:")) { this.out = line.slice(11); return this.reply("ACK:OUTPUT"); }
    if (line === "BLE_FORGET") return this.reply("ACK:BLE_FORGET");
    if (line.startsWith("SET_TIME:")) return this.reply("ACK:TIME");
    if (line.startsWith("SET_MEDIA:")) { this.media = line.slice(10); return this.reply("ACK:MEDIA"); }
    if (line === "GET_PROFILES") {
      return this.reply(...this.profiles.map((p, i) => `PROF:${i}:${i === this.active ? 1 : 0}:${p.name}`), "END_PROFILES");
    }
    if (line.startsWith("SET_PROFILE_NAME:")) {
      const rest = line.slice(17), c = rest.indexOf(":"), i = Number(rest.slice(0, c));
      if (this.profiles[i]) { this.profiles[i].name = rest.slice(c + 1); this.reply(`ACK:PROFILE_NAME:${i}`); }
      return;
    }
    if (line.startsWith("SET_PROFILE:")) {
      const i = Number(line.slice(12));
      if (this.profiles[i]) { this.active = i; this.page = 0; this.reply(`ACK:PROFILE:${i}`); }
      return;
    }
    if (line.startsWith("SET_SLOT_COUNT:")) {
      const [p, n] = line.slice(15).split(":").map(Number);
      if (p >= 0 && p < MAX_PAGES && n >= 0 && n <= SLOTS_PER_PAGE) { counts[p] = n; this.reply("ACK:COUNT"); }
      return;
    }
    const setAct = (a: MockAct, type: string, mods: string, keys: string, event: string) => {
      const t = (["HID", "CDC", "TXT", "WEB"].includes(type) ? type : "HID") as MockAct["type"];
      if (type !== "SEQ") a.type = t;
      a.mods = Number(mods) || 0;
      a.keys = [...keys.split(",").map((k) => Number(k) || 0), 0, 0, 0, 0, 0, 0].slice(0, 6);
      a.event = event;
    };
    if (line.startsWith("SET_SLOT:")) {
      const parts = line.slice(9).split(":");
      const idx = Number(parts[0]);
      if (!valid(idx) || parts.length < 6) return;
      const s = slots[idx];
      s.label = parts[2];
      setAct(s.acts[0], parts[1], parts[3], parts[4], parts.slice(5).join(":"));
      const pg = Math.floor(idx / SLOTS_PER_PAGE), local = idx % SLOTS_PER_PAGE;
      if (local + 1 > counts[pg]) counts[pg] = local + 1;
      return this.reply(`ACK:${idx}`);
    }
    if (line.startsWith("SET_ACT:")) {
      const parts = line.slice(8).split(":");
      const idx = Number(parts[0]), v = Number(parts[1]);
      if (!valid(idx) || !variantOk(v) || parts.length < 6) return;
      setAct(slots[idx].acts[v], parts[2], parts[3], parts[4], parts.slice(5).join(":"));
      return this.reply(`ACK:ACT:${idx}:${v}`);
    }
    if (line.startsWith("SET_KEY:")) {
      const [idx, flags, mask] = line.slice(8).split(":").map(Number);
      if (!valid(idx)) return;
      const s = slots[idx];
      s.flags = flags;
      s.altMask = mask | 1;
      for (let v = 1; v < 4; v++) if (!(s.altMask & (1 << v))) s.acts[v] = mockAct();
      if (!(flags & 1)) { s.label2 = ""; s.image2 = ""; s.toggle = false; }
      return this.reply(`ACK:KEY:${idx}`);
    }
    if (line.startsWith("SET_LABEL2:")) {
      const rest = line.slice(11), c = rest.indexOf(":"), idx = Number(rest.slice(0, c));
      if (valid(idx)) { slots[idx].label2 = rest.slice(c + 1); this.reply(`ACK:LABEL2:${idx}`); }
      return;
    }
    if (line.startsWith("SET_TOGGLE:")) {
      const [idx, on] = line.slice(11).split(":").map(Number);
      if (valid(idx)) { slots[idx].toggle = on === 1; this.reply(`ACK:TOGGLE:${idx}`); }
      return;
    }
    if (line.startsWith("SET_TEXT:") || line.startsWith("SET_WEB:")) {
      const web = line.startsWith("SET_WEB:");
      const parts = line.slice(web ? 8 : 9).split(":");
      const idx = Number(parts[0]), v = Number(parts[1]);
      if (!valid(idx) || !variantOk(v)) return;
      const a = slots[idx].acts[v];
      a.type = web ? "WEB" : "TXT";
      a.blob = parts[2] ?? "";
      a.steps = [];
      return this.reply(`ACK:${web ? "WEB" : "TEXT"}:${idx}:${v}`);
    }
    if (line.startsWith("IMG_BEGIN:")) {
      const idx = Number(line.slice(10).split(":")[0]);
      if (valid(idx)) { this.img = { slot: idx, second: line.endsWith(":B"), data: "" }; this.reply(`ACK:IMG_BEGIN:${idx}`); }
      return;
    }
    if (line.startsWith("IMG_DATA:")) {
      if (!this.img) return this.reply("ERR:IMG_NOT_STARTED");
      this.img.data += line.slice(9);
      return this.reply(`ACK:IMG_DATA:${Math.floor((this.img.data.length * 3) / 4)}`);
    }
    if (line.startsWith("IMG_END:")) {
      const idx = Number(line.slice(8));
      if (!this.img || this.img.slot !== idx) return;
      const { data, second } = this.img;
      this.img = null;
      const bytes = Math.floor((data.length * 3) / 4);
      if (bytes >= IMG_W * IMG_H * 2) {
        if (second) slots[idx].image2 = data; else slots[idx].image = data;
        return this.reply(`ACK:IMG:${idx}:${bytes}`);
      }
      return this.reply(`ERR:IMG_SHORT:${bytes}:${IMG_W * IMG_H * 2}`);
    }
    if (line.startsWith("GET_IMG:")) {
      const idx = Number(line.slice(8).split(":")[0]);
      if (!valid(idx)) return;
      const data = line.endsWith(":B") ? slots[idx].image2 : slots[idx].image;
      if (!data) return this.reply(`NO_IMG:${idx}`);
      const out = [`IMG:${idx}:${IMG_W * IMG_H * 2}`];
      for (let c = 0; c < data.length; c += 240) out.push(`IMGD:${data.slice(c, c + 240)}`);
      out.push(`END_IMG:${idx}`);
      return this.reply(...out);
    }
    if (line.startsWith("CLR_IMG:")) {
      const idx = Number(line.slice(8).split(":")[0]);
      if (valid(idx)) {
        if (line.endsWith(":B")) slots[idx].image2 = ""; else slots[idx].image = "";
        this.reply(`ACK:CLR_IMG:${idx}`);
      }
      return;
    }
    if (line.startsWith("SET_SEQ:")) {
      const [idx, n, v = 0] = line.slice(8).split(":").map(Number);
      if (!valid(idx) || !(n >= 0 && n <= SIM_STEPS) || !variantOk(v)) return;
      const a = slots[idx].acts[v];
      a.steps = [];
      a.blob = "";
      if (n === 0 && a.type !== "CDC") a.type = "HID";
      return this.reply(`ACK:SET_SEQ:${idx}:${n}`);
    }
    if (line.startsWith("SEQ_STEP:")) {
      const f = line.slice(9).split(":").map(Number);
      const v = f[6] ?? 0;
      if (!valid(f[0]) || !(f[1] >= 0 && f[1] < SIM_STEPS) || !variantOk(v)) return;
      slots[f[0]].acts[v].steps[f[1]] = { code: f[2], mods: f[3], delayMs: f[4], action: f[5] };
      return this.reply(`ACK:SEQ_STEP:${f[0]}:${f[1]}`);
    }
    if (line.startsWith("SEQ_END:")) {
      const [idx, v = 0] = line.slice(8).split(":").map(Number);
      if (valid(idx) && variantOk(v)) { slots[idx].acts[v].type = "SEQ"; this.reply(`ACK:SEQ_END:${idx}`); }
      return;
    }
    if (line.startsWith("SET_PAGE:")) {
      const p = Number(line.slice(9));
      if (p >= 0 && p < MAX_PAGES && counts[p] > 0) { this.page = p; this.reply(`PAGE:${p}`, `ACK:PAGE:${p}`); }
      return;
    }
    if (line === "GET_CONFIG") {
      const out: string[] = counts.map((n, p) => `PAGE:${p}:COUNT:${n}`);
      const data = (i: number, v: number, a: MockAct) => {
        if (a.type === "SEQ" && a.steps.length) {
          out.push(`SEQ:${i}:${a.steps.length}`);
          a.steps.forEach((st, si) => out.push(`STEP:${i}:${si}:${st.code}:${st.mods}:${st.delayMs}:${st.action}${v ? `:${v}` : ""}`));
        } else if (a.type === "TXT") out.push(`TEXT:${i}:${v}:${a.blob}`);
        else if (a.type === "WEB") out.push(`WEB:${i}:${v}:${a.blob}`);
      };
      slots.forEach((s, i) => {
        const a = s.acts[0];
        out.push(`SLOT:${i}:${a.type}:${s.label}:${a.mods}:${a.keys.join(",")}:${a.event}:${s.image ? 1 : 0}`);
        data(i, 0, a);
        if (s.flags || s.altMask > 1) {
          out.push(`KEY:${i}:${s.flags}:${s.altMask}:${s.toggle ? 1 : 0}:${s.image2 ? 1 : 0}:${s.label2}`);
          for (let v = 1; v < 4; v++) {
            if (!(s.altMask & (1 << v))) continue;
            const b = s.acts[v];
            out.push(`ACT:${i}:${v}:${b.type}:${b.mods}:${b.keys.join(",")}:${b.event}`);
            data(i, v, b);
          }
        }
      });
      out.push("END_CONFIG");
      return this.reply(...out);
    }
  }
}
