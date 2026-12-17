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
  /** Turn the pad's screen off while the PC sleeps or its screen is off. */
  sleepWithPc: boolean;
  /** Switch the pad's profile to follow the program in front. */
  autoProfile: boolean;
  autoRules: AutoRule[];
  /** Profile to use when no rule matches (-1 = leave it as it is). */
  autoFallback: number;
}

/** "When this program (and/or a window whose title contains this) is in front, use this profile." First match wins. */
export interface AutoRule {
  program: string;        // file name, e.g. "code.exe" ("" = any)
  title: string;          // part of the window title ("" = any)
  profile: number;
}

/** The program in front (its file name and window title). */
export interface Foreground {
  program: string;
  title: string;
}

export interface AudioOutput {
  id: string;
  name: string;
  isDefault: boolean;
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
  runAction(action: PcAction): Promise<{ ok: boolean; error?: string; message?: string }>;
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
  /** Type text into the program in front, any characters (emoji too), whatever the keyboard layout. */
  typeText(text: string): Promise<void>;
  audioOutputs(): Promise<AudioOutput[]>;
  /** The icon Windows shows for a file or program, as a PNG data URL. */
  programIcon(path: string): Promise<string | null>;
  /** Called when the PC goes to sleep or its screen turns off (true), and when it wakes (false). */
  onPcSleep(cb: (asleep: boolean) => void): void;
  /** Called with the program in front whenever it changes (only while automatic profile switching is on). */
  onForeground(cb: (fg: Foreground) => void): void;
}

declare global {
  interface Window {
    native?: NativeApi;
    __padAutoConnect?: (fresh?: boolean) => void;
  }
}
