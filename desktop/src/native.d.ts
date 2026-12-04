import type { PcAction } from "./lib/model";

export interface NativePort {
  portId: string;
  name: string;
  label: string;
  isPad: boolean;
}

export interface AppSettings {
  closeToTray: boolean;
  startWithWindows: boolean;
  /** Look for new versions of the app and the pad's firmware on GitHub. */
  checkUpdates: boolean;
  /** Lock the pad while the PC is locked (and unlock it with the PC). */
  lockWithPc: boolean;
}

/** The PC's master volume. */
export interface PcVolume {
  percent: number;
  muted: boolean;
}

/** The app's own update: "available" means a portable copy, which has to be downloaded by hand. */
export type AppUpdate =
  | { state: "none" }
  | { state: "downloading"; version: string; percent: number }
  | { state: "ready"; version: string }
  | { state: "available"; version: string; url: string };

/** The firmware published with the latest release. */
export interface LatestFirmware {
  version: string;
  md5: string;
  size: number;
  url: string;
  release: string;
}

export interface NativeApi {
  setPreferredPort(portId: string | null, silent?: boolean): Promise<void>;
  onPortList(cb: (ports: NativePort[]) => void): void;
  onPortChosen(cb: (port: NativePort) => void): void;
  /** Called with what is playing on the PC ("" when nothing is), now and on every change. */
  onMedia(cb: (text: string) => void): void;
  /** Called with the PC's master volume, now (if known) and on every change. */
  onVolume(cb: (v: PcVolume) => void): void;
  /** Called with whether the PC is locked, now and on every change. */
  onPcLock(cb: (locked: boolean) => void): void;
  runAction(action: PcAction): Promise<{ ok: boolean; error?: string }>;
  pickFile(): Promise<string | null>;
  getSettings(): Promise<AppSettings>;
  setSettings(patch: AppSettings): Promise<AppSettings>;
  version(): Promise<string>;
  /** Connect to the pad again after `delayMs` (it restarts after a firmware update). */
  reconnectSoon(delayMs: number): Promise<void>;
  /** Called with the app's update state, now and on every change. */
  onAppUpdate(cb: (u: AppUpdate) => void): void;
  /** Close the app, install the downloaded update and start again. */
  installAppUpdate(): Promise<void>;
  /** The firmware in the latest GitHub release, or null (offline, none published, or update checks off). */
  latestFirmware(): Promise<LatestFirmware | null>;
  downloadFirmware(url: string): Promise<Uint8Array<ArrayBuffer>>;
}

declare global {
  interface Window {
    native?: NativeApi;
    __padAutoConnect?: (fresh?: boolean) => void;
  }
}
