// The pad's Bluetooth data channel. Over Bluetooth there is no serial port, but the pad's HID descriptor has a
// vendor-defined output report (usage page 0xFF60, report 3) that takes the same short commands as the serial
// protocol. Only the PC's state (SET_VOLUME, PC_LOCK, PC_SLEEP) and the profile and page (SET_PROFILE, SET_PAGE,
// firmware 2.9) are accepted there (firmware/src/protocol.cpp).
// Windows keeps the keyboard reports to itself; WebHID only sees this vendor collection.

const USAGE_PAGE = 0xff60;
const REPORT_ID = 3;
const REPORT_SIZE = 32;

// The parts of WebHID used here (the DOM library has no WebHID types).
interface HidCollection { usagePage: number }
interface HidDevice {
  readonly opened: boolean;
  readonly collections: HidCollection[];
  open(): Promise<void>;
  sendReport(reportId: number, data: BufferSource): Promise<void>;
}
interface Hid {
  getDevices(): Promise<HidDevice[]>;
  addEventListener(type: "connect" | "disconnect", cb: () => void): void;
}

const hid = (): Hid | null => ((navigator as unknown as { hid?: Hid }).hid ?? null);

export class BleLink {
  private device: HidDevice | null = null;
  /** Called when the pad appears or goes away over Bluetooth. */
  onChange: (connected: boolean) => void = () => {};

  constructor() {
    const h = hid();
    if (!h) return;
    h.addEventListener("connect", () => void this.find());
    h.addEventListener("disconnect", () => void this.find());
  }

  get connected() { return !!this.device; }

  /** Look for the pad among the HID devices the app may use (see setDevicePermissionHandler in main.cjs). */
  async find() {
    const h = hid();
    let found: HidDevice | null = null;
    try {
      const list = h ? await h.getDevices() : [];
      found = list.find((d) => d.collections.some((c) => c.usagePage === USAGE_PAGE)) ?? null;
      if (found && !found.opened) await found.open();
    } catch {
      found = null;
    }
    const was = !!this.device;
    this.device = found;
    if (was !== !!found) this.onChange(!!found);
  }

  /** Send one command; false if the pad is not reachable over Bluetooth. */
  async send(command: string): Promise<boolean> {
    if (!this.device) return false;
    const data = new Uint8Array(REPORT_SIZE);
    data.set(new TextEncoder().encode(command).subarray(0, REPORT_SIZE));
    try {
      await this.device.sendReport(REPORT_ID, data);
      return true;
    } catch {
      this.device = null;
      this.onChange(false);
      return false;
    }
  }

  setVolume(percent: number, muted: boolean) { return this.send(`SET_VOLUME:${Math.round(percent)}:${muted ? 1 : 0}`); }
  setPcLock(locked: boolean) { return this.send(`PC_LOCK:${locked ? 1 : 0}`); }
  setPcSleep(asleep: boolean) { return this.send(`PC_SLEEP:${asleep ? 1 : 0}`); }
  setProfile(index: number) { return this.send(`SET_PROFILE:${index}`); }
}
