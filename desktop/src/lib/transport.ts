// A Transport moves text lines to and from the pad. Two implementations:
//   WebSerialTransport  the real USB serial port (Web Serial, built into Electron/Chromium)
//   MockTransport       a simulated pad that speaks the same protocol. Development only (npm run dev, "?sim"):
//                       it is not reachable from the packaged app.
import { IMG_H, IMG_W, MAX_PAGES, MAX_SEQ_STEPS, MAX_SLOTS, SLOTS_PER_PAGE, type SeqStep } from "./model";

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

  constructor(private port: SerialPort, readonly name: string) {}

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
    try { this.writer?.releaseLock(); } catch { /* ignore */ }
    try { await this.port.close(); } catch { /* ignore */ }
  }
}

interface MockSlot {
  type: "HID" | "CDC" | "SEQ";
  label: string;
  mods: number;
  keys: number[];
  event: string;
  image: string;          // base64 of the RGB565 data, "" = none
  steps: SeqStep[];
}
interface MockProfile { name: string; counts: number[]; slots: MockSlot[] }

function mockProfile(name: string): MockProfile {
  const d: [string, number, number][] = [["Copy", 99, 1], ["Paste", 118, 1], ["Undo", 122, 1], ["Vol -", 0xf2, 0], ["Play", 0xf0, 0],
    ["Vol +", 0xf1, 0], ["Save", 115, 1], ["SelAll", 97, 1], ["Mute", 0xf3, 0]];
  const slots: MockSlot[] = [];
  for (let i = 0; i < MAX_SLOTS; i++) {
    const def = d[i];
    slots.push({ type: "HID", label: def ? def[0] : "", mods: def ? def[2] : 0, keys: [def ? def[1] : 0, 0, 0, 0, 0, 0], event: "", image: "", steps: [] });
  }
  return { name, counts: [9, 0, 0], slots };
}

/** Behaves like firmware 2.3 as far as the serial protocol goes. */
export class MockTransport implements Transport {
  readonly name = "Simulated pad";
  onLine: (line: string) => void = () => {};
  onClose: () => void = () => {};
  private profiles = [1, 2, 3, 4].map((n) => mockProfile(`Profile ${n}`));
  private active = 0;
  private page = 0;
  private out = "AUTO";
  private img: { slot: number; data: string } | null = null;
  private fw: { size: number; got: number } | null = null;
  private open_ = false;
  media = "";
  volume = "";
  lock = 0;               // 0 none, 1 PC, 2 PIN
  pin = "";

  private get p() { return this.profiles[this.active]; }

  async open() { this.open_ = true; }
  async close() { this.open_ = false; }

  private reply(...lines: string[]) {
    lines.forEach((l, i) => setTimeout(() => this.open_ && this.onLine(l), 3 + Math.floor(i / 8)));
  }

  /** Pretend a key was pressed on the pad. */
  simulatePress(local: number) {
    const gi = this.page * SLOTS_PER_PAGE + local;
    const s = this.p.slots[gi];
    if (local >= this.p.counts[this.page]) return;
    if (s.type === "CDC") this.reply(`EVENT:${s.event}`, `FIRED:${gi}`);
    else this.reply(`FIRED:${gi}`);
  }

  async write(line: string) {
    const valid = (i: number) => Number.isInteger(i) && i >= 0 && i < MAX_SLOTS;
    const slots = this.p.slots, counts = this.p.counts;
    if (line === "PING") return this.reply("PONG");
    if (line === "GET_INFO") {
      return this.reply(`INFO:FW:2.7.0-sim:USB:1:BLE:0:OUT:${this.out}:PROFILE:${this.active}:OTA:1:SLOT:app0:LOCK:${this.lock}:PIN:${this.pin ? 1 : 0}`);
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
    if (line.startsWith("SET_SLOT:")) {
      const parts = line.slice(9).split(":");
      const idx = Number(parts[0]);
      if (!valid(idx) || parts.length < 6) return;
      const s = slots[idx];
      s.type = parts[1] === "CDC" ? "CDC" : "HID";
      s.label = parts[2];
      s.mods = Number(parts[3]) || 0;
      s.keys = [...parts[4].split(",").map((k) => Number(k) || 0), 0, 0, 0, 0, 0, 0].slice(0, 6);
      s.event = parts.slice(5).join(":");
      const pg = Math.floor(idx / SLOTS_PER_PAGE), local = idx % SLOTS_PER_PAGE;
      if (local + 1 > counts[pg]) counts[pg] = local + 1;
      return this.reply(`ACK:${idx}`);
    }
    if (line.startsWith("IMG_BEGIN:")) {
      const idx = Number(line.slice(10));
      if (valid(idx)) { this.img = { slot: idx, data: "" }; this.reply(`ACK:IMG_BEGIN:${idx}`); }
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
      const data = this.img.data;
      this.img = null;
      const bytes = Math.floor((data.length * 3) / 4);
      if (bytes >= IMG_W * IMG_H * 2) { slots[idx].image = data; return this.reply(`ACK:IMG:${idx}:${bytes}`); }
      return this.reply(`ERR:IMG_SHORT:${bytes}:${IMG_W * IMG_H * 2}`);
    }
    if (line.startsWith("GET_IMG:")) {
      const idx = Number(line.slice(8));
      if (!valid(idx)) return;
      const data = slots[idx].image;
      if (!data) return this.reply(`NO_IMG:${idx}`);
      const out = [`IMG:${idx}:${IMG_W * IMG_H * 2}`];
      for (let c = 0; c < data.length; c += 240) out.push(`IMGD:${data.slice(c, c + 240)}`);
      out.push(`END_IMG:${idx}`);
      return this.reply(...out);
    }
    if (line.startsWith("CLR_IMG:")) {
      const idx = Number(line.slice(8));
      if (valid(idx)) { slots[idx].image = ""; this.reply(`ACK:CLR_IMG:${idx}`); }
      return;
    }
    if (line.startsWith("SET_SEQ:")) {
      const [idx, n] = line.slice(8).split(":").map(Number);
      if (!valid(idx) || !(n >= 0 && n <= MAX_SEQ_STEPS)) return;
      slots[idx].steps = [];
      if (n === 0) slots[idx].type = "HID";
      return this.reply(`ACK:SET_SEQ:${idx}:${n}`);
    }
    if (line.startsWith("SEQ_STEP:")) {
      const v = line.slice(9).split(":").map(Number);
      if (!valid(v[0]) || !(v[1] >= 0 && v[1] < MAX_SEQ_STEPS)) return;
      slots[v[0]].steps[v[1]] = { keycode: v[2], mods: v[3], delayMs: v[4], keyDown: v[5] !== 0 };
      return this.reply(`ACK:SEQ_STEP:${v[0]}:${v[1]}`);
    }
    if (line.startsWith("SEQ_END:")) {
      const idx = Number(line.slice(8));
      if (valid(idx)) { slots[idx].type = "SEQ"; this.reply(`ACK:SEQ_END:${idx}`); }
      return;
    }
    if (line.startsWith("SET_PAGE:")) {
      const p = Number(line.slice(9));
      if (p >= 0 && p < MAX_PAGES && counts[p] > 0) { this.page = p; this.reply(`PAGE:${p}`, `ACK:PAGE:${p}`); }
      return;
    }
    if (line === "GET_CONFIG") {
      const out: string[] = counts.map((n, p) => `PAGE:${p}:COUNT:${n}`);
      slots.forEach((s, i) => {
        out.push(`SLOT:${i}:${s.type}:${s.label}:${s.mods}:${s.keys.join(",")}:${s.event}:${s.image ? 1 : 0}`);
        if (s.type === "SEQ" && s.steps.length) {
          out.push(`SEQ:${i}:${s.steps.length}`);
          s.steps.forEach((st, si) => out.push(`STEP:${i}:${si}:${st.keycode}:${st.mods}:${st.delayMs}:${st.keyDown ? 1 : 0}`));
        }
      });
      out.push("END_CONFIG");
      return this.reply(...out);
    }
  }
}
