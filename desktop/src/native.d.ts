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
}

export interface NativeApi {
  setPreferredPort(portId: string | null): Promise<void>;
  onPortList(cb: (ports: NativePort[]) => void): void;
  onPortChosen(cb: (port: NativePort) => void): void;
  /** Called with what is playing on the PC ("" when nothing is), now and on every change. */
  onMedia(cb: (text: string) => void): void;
  runAction(action: PcAction): Promise<{ ok: boolean; error?: string }>;
  pickFile(): Promise<string | null>;
  getSettings(): Promise<AppSettings>;
  setSettings(patch: AppSettings): Promise<AppSettings>;
  version(): Promise<string>;
  /** Connect to the pad again after `delayMs` (it restarts after a firmware update). */
  reconnectSoon(delayMs: number): Promise<void>;
}

declare global {
  interface Window {
    native?: NativeApi;
    __padAutoConnect?: () => void;
  }
}
