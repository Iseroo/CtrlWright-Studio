import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Icon, Logo } from "./components/Icon";
import { PadPreview } from "./components/PadPreview";
import { ActionEditor, SlotEditor } from "./components/SlotEditor";
import { AutoProfiles, ImportDialog, WifiCard, type ImportPlan } from "./components/DeviceCards";
import {
  cloneProfile, defaultProfile, emptySlot, exportProfile, exportProfiles, importProfiles, LOCK_EVENT, MAX_PAGES, MAX_SLOTS,
  OLD_MAX_SEQ_STEPS, sameOnDevice, SLOTS_PER_PAGE, VARIANTS, type ActionMap, type KeyAction, type PadProfile, type PcAction,
  type Profile, type Slot,
} from "./lib/model";
import { isNewer, readFirmwareFile, type FirmwareFile } from "./lib/firmware";
import { BleLink } from "./lib/blelink";
import { checkAndRepair, enterDownloadMode, findDownloadPort, type BootloaderResult } from "./lib/bootloader";
import { DeviceClient, type DeviceInfo, type LockState, type OutputMode } from "./lib/protocol";
import { MockTransport, WebSerialTransport, type Transport } from "./lib/transport";
import type { AppSettings, AppUpdate, AutoRule, Foreground, LatestFirmware, NativePort, PcVolume } from "./native";

type View = "keys" | "actions" | "device" | "activity";
interface LogLine { time: string; kind: "tx" | "rx" | "note"; text: string }
interface Toast { id: number; kind: "ok" | "error" | "info"; text: string }
type Conn =
  | { state: "off" }
  | { state: "connecting" }
  | { state: "loading"; done: number; total: number }
  | { state: "on"; name: string; info: DeviceInfo };
type Sync = "synced" | "pending" | "sending" | "error";
type FwState = { phase: "idle" } | { phase: "sending"; done: number; total: number } | { phase: "restarting" };

// Development only: "npm run dev" + "?sim" in the address uses a simulated pad. Not part of the packaged app.
const SIMULATE = import.meta.env.DEV && new URLSearchParams(location.search).has("sim");
const HISTORY_LIMIT = 100;

const load = <T,>(key: string, fallback: T): T => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};
const store = (key: string, value: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage unavailable: keep working in memory */ }
};
const clock = () => new Date().toLocaleTimeString([], { hour12: false });

/** Every action of a key: its press, double press, hold and second state. */
const actionsOf = (s: Slot): KeyAction[] => [s, ...VARIANTS.map((v) => s.alt[v]).filter((a): a is KeyAction => !!a)];

/** The first rule that matches the program in front, or null. */
function matchRule(rules: AutoRule[], fg: Foreground): AutoRule | null {
  const program = fg.program.toLowerCase(), title = fg.title.toLowerCase();
  return rules.find((r) => {
    if (!r.program.trim() && !r.title.trim()) return false;
    const p = r.program.trim().toLowerCase().replace(/\.exe$/, "");
    return (!p || program.replace(/\.exe$/, "") === p) && (!r.title.trim() || title.includes(r.title.trim().toLowerCase()));
  }) ?? null;
}

function normalise(p: Profile): Profile {
  const slots = Array.from({ length: MAX_SLOTS }, (_, i) => ({ ...emptySlot(), ...(p.slots?.[i] ?? {}) }));
  const pageCounts = [0, 1, 2].map((i) => Math.max(0, Math.min(SLOTS_PER_PAGE, Number(p.pageCounts?.[i]) || 0)));
  return { pageCounts, slots };
}

/** How many things differ between what the app shows and what the pad holds. */
function countChanges(profile: Profile, known: Profile | null): number {
  if (!known) return 0;
  let n = 0;
  for (let i = 0; i < MAX_SLOTS; i++) if (!sameOnDevice(profile.slots[i], known.slots[i])) n++;
  for (let p = 0; p < MAX_PAGES; p++) if (profile.pageCounts[p] !== known.pageCounts[p]) n++;
  return n;
}

export function App() {
  const [profile, setProfile] = useState<Profile>(() => normalise(defaultProfile()));
  const [past, setPast] = useState<Profile[]>([]);
  const [future, setFuture] = useState<Profile[]>([]);
  const [sync, setSync] = useState<Sync>("synced");
  const [padProfiles, setPadProfiles] = useState<PadProfile[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [actions, setActions] = useState<ActionMap>(() => load("actions", {} as ActionMap));
  const [view, setView] = useState<View>("keys");
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState(0);
  const [conn, setConn] = useState<Conn>({ state: "off" });
  const [ports, setPorts] = useState<NativePort[] | null>(null);
  const [log, setLog] = useState<LogLine[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [flash, setFlash] = useState<number | null>(null);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [version, setVersion] = useState("");
  const [fwFile, setFwFile] = useState<FirmwareFile | null>(null);
  const [fw, setFw] = useState<FwState>({ phase: "idle" });
  const fwPhase = useRef<FwState["phase"]>("idle");
  const setFwState = (next: FwState) => { fwPhase.current = next.phase; setFw(next); };
  const [appUpdate, setAppUpdate] = useState<AppUpdate>({ state: "none" });
  const [fwOffer, setFwOffer] = useState<LatestFirmware | null>(null);
  const [pinInput, setPinInput] = useState("");
  const [bleLinked, setBleLinked] = useState(false);
  const [importPlan, setImportPlan] = useState<ImportPlan | null>(null);
  const [backupBusy, setBackupBusy] = useState<string | null>(null);
  const [foreground, setForeground] = useState<Foreground | null>(null);
  const [bootBusy, setBootBusy] = useState<string | null>(null);     // bootloader check/repair in progress
  const waiting = useRef(false);                                      // waiting for the pad to restart: no error toasts
  const repairing = useRef(false);                                    // keeps automatic connecting away meanwhile
  const [bootChecked, setBootChecked] = useState<number | null>(null);  // speed found by a check (firmware before 2.9.1 cannot report it)
  const fwFrom = useRef<{ slot: string; version: string; expect: string | null } | null>(null);   // the update under way

  const client = useRef<DeviceClient | null>(null);
  const mock = useRef<MockTransport | null>(null);
  const known = useRef<Profile | null>(null);          // what the pad holds
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const pastRef = useRef(past);
  pastRef.current = past;
  const futureRef = useRef(future);
  futureRef.current = future;
  const actionsRef = useRef(actions);
  actionsRef.current = actions;
  const sending = useRef(false);
  const lastEditAt = useRef(0);
  const media = useRef("");
  const volume = useRef<PcVolume | null>(null);
  const pcLocked = useRef(false);
  const lockWithPc = useRef(true);
  const ble = useRef<BleLink | null>(null);
  const portName = useRef("USB serial port");
  const trying = useRef(false);
  const userOff = useRef(false);
  const settingsRef = useRef<AppSettings | null>(null);
  settingsRef.current = settings;
  const profileCache = useRef(new Map<number, Profile>());   // profiles read before, so switching back is quick
  const activeRef = useRef(0);
  const autoBusy = useRef(false);

  useEffect(() => store("actions", actions), [actions]);

  const note = useCallback((kind: LogLine["kind"], text: string) => {
    setLog((l) => [...l.slice(-399), { time: clock(), kind, text }]);
  }, []);
  const toast = useCallback((kind: Toast["kind"], text: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, kind, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), kind === "error" ? 7000 : 3500);
  }, []);
  const fail = useCallback((err: unknown) => {
    const text = err instanceof Error ? err.message : String(err);
    note("note", text);
    toast("error", text);
  }, [note, toast]);

  const connected = conn.state === "on";

  // ---------------------------------------------------------------- history (undo / redo)
  /** Every edit goes through here. Edits made in quick succession (typing) form one undo step. */
  const edit = useCallback((next: Profile) => {
    const now = Date.now();
    if (now - lastEditAt.current > 700) setPast([...pastRef.current.slice(-(HISTORY_LIMIT - 1)), profileRef.current]);
    lastEditAt.current = now;
    setFuture([]);
    setProfile(next);
  }, []);

  const undo = useCallback(() => {
    const p = pastRef.current;
    if (p.length === 0) return;
    setFuture([...futureRef.current, profileRef.current]);
    setPast(p.slice(0, -1));
    setProfile(p[p.length - 1]);
    lastEditAt.current = 0;
  }, []);

  const redo = useCallback(() => {
    const f = futureRef.current;
    if (f.length === 0) return;
    setPast([...pastRef.current, profileRef.current]);
    setFuture(f.slice(0, -1));
    setProfile(f[f.length - 1]);
    lastEditAt.current = 0;
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!connected || !(e.ctrlKey || e.metaKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [connected, undo, redo]);

  // ---------------------------------------------------------------- keeping the pad in step
  /** Send whatever differs to the pad, repeating until nothing has changed in the meantime. */
  const flush = useCallback(async () => {
    const c = client.current;
    if (!c || !known.current || sending.current) return;
    sending.current = true;
    setSync("sending");
    try {
      for (;;) {
        const snapshot = profileRef.current;
        if (countChanges(snapshot, known.current) === 0) break;
        await c.writeProfile(snapshot, known.current);
        known.current = snapshot;
      }
      setSync("synced");
    } catch (err) {
      setSync("error");
      fail(err);
      try { known.current = await c.readAll(); } catch { /* keep the last known state */ }
    } finally {
      sending.current = false;
    }
  }, [fail]);

  useEffect(() => {
    if (!connected || !known.current) return;
    if (countChanges(profile, known.current) === 0) {
      if (!sending.current) setSync("synced");
      return;
    }
    setSync((s) => (s === "sending" ? s : "pending"));
    const id = setTimeout(() => void flush(), 450);
    return () => clearTimeout(id);
  }, [profile, connected, flush]);

  // ---------------------------------------------------------------- device
  const runPcAction = useCallback(async (name: string) => {
    const action = actionsRef.current[name];
    if (!action || (!action.target.trim() && action.kind !== "mic-mute" && action.kind !== "audio-output")) {
      note("note", `The pad sent "${name}", but no PC action is set up for it.`);
      return;
    }
    if (!window.native) {
      note("note", `"${name}" would run here in the desktop app.`);
      return;
    }
    const r = await window.native.runAction(action);
    note("note", r.ok ? `Ran PC action "${name}".${r.message ? ` ${r.message}` : ""}` : `PC action "${name}" failed: ${r.error}`);
  }, [note]);

  /** Read the active profile (keys, sequences, pictures) and the profile list from the pad. */
  const loadFromPad = useCallback(async (c: DeviceClient, name: string, info: DeviceInfo, quick = false) => {
    const cached = profileCache.current.get(info.profile);
    let device: Profile;
    if (quick && cached) {
      // a profile read before: its keys come from the pad, its pictures from the copy (only this app changes them)
      device = await c.readConfig();
      device.slots.forEach((s, i) => {
        const was = cached.slots[i];
        if (s.deviceHasImage && was.image) { s.image = was.image; s.deviceHasImage = false; }
        if (s.deviceHasImage2 && was.image2) { s.image2 = was.image2; s.deviceHasImage2 = false; }
      });
      if (device.slots.some((s) => s.deviceHasImage || s.deviceHasImage2)) device = await c.readAll();
    } else {
      setConn({ state: "loading", done: 0, total: 0 });
      device = await c.readAll((done, total) => setConn({ state: "loading", done, total }));
    }
    profileCache.current.set(info.profile, cloneProfile(device));
    const list = await c.listProfiles();
    known.current = device;
    setProfile(device);
    setPast([]);
    setFuture([]);
    lastEditAt.current = 0;
    setPadProfiles(list);
    setPage(0);
    setSelected(0);
    setSync("synced");
    const active = list.find((p) => p.active)?.index ?? info.profile;
    activeRef.current = active;
    setConn({ state: "on", name, info: { ...info, profile: active } });
  }, []);

  /** Tell the pad (over USB, or over Bluetooth when there is no cable) whether the PC is locked and how loud it is. */
  const sendPcState = useCallback(async (c: DeviceClient | null) => {
    const locked = lockWithPc.current && pcLocked.current;
    const v = volume.current;
    if (c) {
      await c.setPcLock(locked);
      if (v) await c.setVolume(v.percent, v.muted);
    } else if (ble.current?.connected) {
      await ble.current.setPcLock(locked);
      if (v) await ble.current.setVolume(v.percent, v.muted);
    }
  }, []);

  const attach = useCallback(async (transport: Transport) => {
    setConn({ state: "connecting" });
    const c = new DeviceClient(transport);
    c.onLog = (dir, line) => note(dir, line);
    c.onEvent = (e) => {
      if (e.type === "fired") {
        setFlash(e.slot);
        setTimeout(() => setFlash((f) => (f === e.slot ? null : f)), 500);
      } else if (e.type === "type") {
        // characters the pad cannot type itself: emoji, other scripts, accents on any layout
        if (window.native) void window.native.typeText(e.text);
        else note("note", `The pad asked to type "${e.text}" (works in the desktop app).`);
      } else if (e.type === "toggle") {
        const flip = (p: Profile): Profile => ({ ...p, slots: p.slots.map((s, i) => (i === e.slot ? { ...s, toggleOn: e.on } : s)) });
        setProfile(flip);
        if (known.current) known.current = flip(known.current);
      } else if (e.type === "web") {
        note("note", e.status > 0 ? `The pad's web request (key ${(e.slot % 9) + 1}) answered ${e.status}.` : `The pad's web request (key ${(e.slot % 9) + 1}) failed.`);
      } else if (e.type === "event") {
        void runPcAction(e.name);
      } else if (e.type === "lock") {
        setConn((cur) => (cur.state === "on" ? { ...cur, info: { ...cur.info, lock: e.state } } : cur));
        note("note", e.state === "none" ? "The pad was unlocked." : e.state === "pc" ? "The pad locked with the PC." : "The pad was locked.");
      } else if (e.type === "profile") {
        // someone picked another profile in the pad's own menu: show that one
        void c.info().then((info) => loadFromPad(c, transport.name, info, true)).catch(fail);
      }
    };
    transport.onClose = () => {
      if (fwPhase.current !== "restarting") setBootChecked(null);   // unplugged: the next pad may be another one
      client.current = null;
      known.current = null;
      profileCache.current.clear();
      setConn({ state: "off" });
      note("note", fwPhase.current === "restarting" ? "The pad is restarting with the new firmware." : "The pad was disconnected.");
    };
    try {
      await transport.open();
      const info = await c.hello();
      client.current = c;
      await loadFromPad(c, transport.name, info);
      note("note", `Connected to ${transport.name} (firmware ${info.firmware}).`);
      if (fwPhase.current === "restarting") {
        fwPhase.current = "idle";
        setFw({ phase: "idle" });
        // The pad confirms a new firmware only from the other program slot. Same slot (or not the version that was
        // sent): the pad rejected the new firmware and started the old one again.
        const from = fwFrom.current;
        fwFrom.current = null;
        const took = !from || ((!from.slot || info.slot !== from.slot) && (!from.expect || info.firmware === from.expect));
        if (took) toast("ok", `Update finished: the pad now runs firmware ${info.firmware}.`);
        else {
          toast("error", `The update did not take: the pad went back to firmware ${info.firmware}. Press "Repair bootloader" under Pad & app, then install again.`);
          note("note", `Firmware update did not take: the pad still runs ${info.firmware} from ${info.slot || "its old slot"}.`);
        }
      }
      void c.setTime();
      void c.setMedia(media.current);
      void sendPcState(c);
      if (!info.keys2) note("note", "This firmware has no double press, hold, two-state keys, texts or Wi-Fi. Update it under Pad & app.");
    } catch (err) {
      await transport.close().catch(() => {});
      client.current = null;
      known.current = null;
      setConn({ state: "off" });
      if (waiting.current) note("note", err instanceof Error ? err.message : String(err));   // still restarting: try again
      else fail(err);
    }
  }, [fail, loadFromPad, note, runPcAction, sendPcState, toast]);

  const connect = useCallback(async (portId?: string, silent = false) => {
    if (!silent) userOff.current = false;
    if (client.current || trying.current || repairing.current) return;
    if (SIMULATE) {
      mock.current = new MockTransport();
      await attach(mock.current);
      return;
    }
    if (!("serial" in navigator)) {
      fail("This window cannot use serial ports. Use the desktop app.");
      return;
    }
    if (!silent) setPorts(null);
    trying.current = true;
    try {
      await window.native?.setPreferredPort(portId ?? null, silent);
      const port = await navigator.serial.requestPort();
      await attach(new WebSerialTransport(port, portName.current));
    } catch {
      // No port was handed over: either the chooser is now open, or nothing is plugged in.
    } finally {
      trying.current = false;
      void window.native?.setPreferredPort(null, false);
    }
  }, [attach, fail]);

  const disconnect = useCallback(async () => {
    const c = client.current;
    client.current = null;
    known.current = null;
    userOff.current = true;       // stay disconnected until the pad is plugged in again or Connect is pressed
    await c?.transport.close().catch(() => {});
    setConn({ state: "off" });
  }, []);

  useEffect(() => {
    const native = window.native;
    if (!native) return;
    native.onPortList((list) => setPorts(list));
    native.onPortChosen((p) => { portName.current = p.name; });
    native.onMedia((text) => {
      media.current = text;
      void client.current?.setMedia(text);
    });
    native.onVolume((v) => {
      volume.current = v;
      if (client.current) void client.current.setVolume(v.percent, v.muted);
      else void ble.current?.setVolume(v.percent, v.muted);
    });
    native.onPcSleep((asleep) => {
      if (settingsRef.current?.sleepWithPc === false) return;
      if (client.current) void client.current.setPcSleep(asleep);
      else void ble.current?.setPcSleep(asleep);
    });
    native.onForeground((fg) => setForeground(fg));
    native.onPcLock((locked) => {
      pcLocked.current = locked;
      if (!lockWithPc.current) return;
      if (client.current) void client.current.setPcLock(locked);
      else void ble.current?.setPcLock(locked);
    });
    // Bluetooth: the pad's data channel, used when it is not connected by cable
    const link = new BleLink();
    ble.current = link;
    link.onChange = (on) => {
      setBleLinked(on);
      note("note", on ? "The pad is reachable over Bluetooth (volume and PC lock go that way without the cable)." : "The pad's Bluetooth link went away.");
      if (on && !client.current) void sendPcState(null);
    };
    void link.find();
    void native.getSettings().then(setSettings);
    void native.version().then(setVersion);
    native.onAppUpdate(setAppUpdate);
    window.__padAutoConnect = (fresh) => {
      if (fresh) userOff.current = false;
      if (!userOff.current) void connect(undefined, true);
    };
    // safety net: while not connected, look for the pad every few seconds (the plug-in event can be missed)
    const retry = window.setInterval(() => { if (!userOff.current && !client.current) void connect(undefined, true); }, 4000);
    return () => { window.__padAutoConnect = undefined; window.clearInterval(retry); };
  }, [connect, note, sendPcState]);

  useEffect(() => {
    if (!settings) return;
    const was = lockWithPc.current;
    lockWithPc.current = settings.lockWithPc !== false;
    if (was !== lockWithPc.current && pcLocked.current) void sendPcState(client.current);
  }, [settings, sendPcState]);

  // Bluetooth only: look for the pad now and then, and repeat the volume (the pad treats it as stale after 15 s)
  useEffect(() => {
    const id = setInterval(() => {
      if (client.current) return;
      const link = ble.current;
      if (!link) return;
      if (!link.connected) void link.find();
      else if (volume.current) void link.setVolume(volume.current.percent, volume.current.muted);
    }, 10 * 1000);
    return () => clearInterval(id);
  }, []);

  // on connecting: is there newer firmware for the pad in the latest GitHub release?
  const padFirmware = conn.state === "on" && conn.info.ota ? conn.info.firmware : null;
  useEffect(() => {
    if (!padFirmware || !window.native || settings?.checkUpdates === false) {
      setFwOffer(null);
      return;
    }
    let stale = false;
    void window.native.latestFirmware().then((latest) => {
      if (stale) return;
      const offer = latest && isNewer(latest.version, padFirmware) ? latest : null;
      setFwOffer(offer);
      if (offer) note("note", `Firmware ${offer.version} is available for the pad (it runs ${padFirmware}).`);
    });
    return () => { stale = true; };
  }, [padFirmware, settings?.checkUpdates, note]);

  // while connected: keep the pad's clock right and repeat the now-playing text (the pad drops it after 30 s of silence)
  useEffect(() => {
    if (!connected) return;
    const clockId = setInterval(() => { void client.current?.setTime(); }, 10 * 60 * 1000);
    const mediaId = setInterval(() => {
      void client.current?.setMedia(media.current);
      if (volume.current) void client.current?.setVolume(volume.current.percent, volume.current.muted);
    }, 10 * 1000);
    return () => { clearInterval(clockId); clearInterval(mediaId); };
  }, [connected]);

  // ---------------------------------------------------------------- edits
  const gi = page * SLOTS_PER_PAGE + selected;
  const setSlot = (index: number, slot: Slot) =>
    edit({ ...profileRef.current, slots: profileRef.current.slots.map((s, i) => (i === index ? slot : s)) });
  const setCount = (pg: number, n: number) =>
    edit({ ...profileRef.current, pageCounts: profileRef.current.pageCounts.map((c, i) => (i === pg ? Math.max(0, Math.min(SLOTS_PER_PAGE, n)) : c)) });
  const setAction = (name: string, action: PcAction) => setActions((a) => ({ ...a, [name]: action }));

  const choosePage = (pg: number) => {
    setPage(pg);
    setSelected(0);
    if (client.current && known.current && known.current.pageCounts[pg] > 0) client.current.setPage(pg).catch(() => {});
  };

  const activeProfile = conn.state === "on" ? conn.info.profile : 0;
  const switchProfile = async (index: number) => {
    const c = client.current;
    if (!c || conn.state !== "on" || index === activeProfile) return;
    try {
      await flush();                                   // nothing may be left behind in the profile we are leaving
      await c.setProfile(index);
      await loadFromPad(c, conn.name, { ...conn.info, profile: index }, true);
    } catch (err) {
      fail(err);
    }
  };
  // automatic profiles: follow the program in front (the main process stays quiet while this window has focus)
  useEffect(() => {
    if (!foreground || !settings?.autoProfile) return;
    const rule = matchRule(settings.autoRules ?? [], foreground);
    const target = rule ? rule.profile : settings.autoFallback ?? -1;
    if (target < 0) return;
    if (client.current && conn.state === "on") {
      if (target === activeRef.current || autoBusy.current || sending.current) return;
      if (!padProfiles.some((p) => p.index === target)) return;
      autoBusy.current = true;
      note("note", `${foreground.program} is in front: switching the pad to ${padProfiles.find((p) => p.index === target)?.name ?? `profile ${target + 1}`}.`);
      void switchProfile(target).finally(() => { autoBusy.current = false; });
    } else if (!client.current && ble.current?.connected) {
      void ble.current.setProfile(target);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [foreground, settings?.autoProfile, settings?.autoRules, settings?.autoFallback]);

  const renameProfile = async () => {
    const c = client.current;
    if (!c || renaming === null) return;
    try {
      const name = await c.renameProfile(activeProfile, renaming);
      setPadProfiles((list) => list.map((p) => (p.index === activeProfile ? { ...p, name } : p)));
    } catch (err) {
      fail(err);
    }
    setRenaming(null);
  };

  const fileInput = useRef<HTMLInputElement>(null);
  const saveFile = (text: string, name: string) => {
    const blob = new Blob([text], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `ctrlwright-${name.replace(/[^\w-]+/g, "_")}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  const profileName = (index: number) => padProfiles.find((p) => p.index === index)?.name ?? `Profile ${index + 1}`;
  const usedActions = (list: Profile[]): ActionMap => {
    const out: ActionMap = {};
    for (const p of list) for (const s of p.slots) for (const a of actionsOf(s)) if (a.type === "CDC" && actions[a.event]) out[a.event] = actions[a.event];
    return out;
  };
  const exportFile = () => saveFile(exportProfile(profile, usedActions([profile]), profileName(activeProfile)), profileName(activeProfile));

  /** Read every profile from the pad (the pad shows each one briefly) and save them in one file. */
  const exportAll = async () => {
    const c = client.current;
    if (!c || conn.state !== "on") return;
    const start = activeProfile;
    try {
      await flush();
      const list: { name: string; profile: Profile }[] = [];
      for (const p of padProfiles) {
        setBackupBusy(`Reading ${p.name}…`);
        if (p.index === start) { list.push({ name: p.name, profile: profileRef.current }); continue; }
        await c.setProfile(p.index);
        const read = await c.readAll();
        profileCache.current.set(p.index, cloneProfile(read));
        list.push({ name: p.name, profile: read });
      }
      if (padProfiles.some((p) => p.index !== start)) await c.setProfile(start);
      saveFile(exportProfiles(list, usedActions(list.map((l) => l.profile))), "all-profiles");
      toast("ok", `Saved ${list.length} profiles.`);
    } catch (err) {
      fail(err);
    } finally {
      setBackupBusy(null);
    }
  };

  const importFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const r = importProfiles(await file.text());
      // one profile goes into the open one; several go into the pad's profiles in order
      const targets = r.profiles.map((_, i) => (r.profiles.length === 1 ? activeProfile : padProfiles[i]?.index ?? -1));
      setImportPlan({ fileName: file.name, entries: r.profiles, actions: r.actions, targets });
    } catch (err) {
      fail(err instanceof SyntaxError ? "That file is not a CtrlWright backup." : err);
    }
  };

  const runImport = async (plan: ImportPlan) => {
    const c = client.current;
    if (!c || conn.state !== "on") return;
    setImportPlan(null);
    const start = activeProfile;
    try {
      await flush();
      let count = 0;
      for (let i = 0; i < plan.entries.length; i++) {
        const target = plan.targets[i];
        if (target < 0) continue;
        const entry = plan.entries[i];
        setBackupBusy(`Writing ${entry.name ?? `profile ${i + 1}`} into ${profileName(target)}…`);
        if (target === start) {
          edit(normalise(entry.profile));               // the open profile: an edit like any other, undo works
        } else {
          await c.setProfile(target);
          const there = await c.readConfig();
          await c.writeProfile(normalise(entry.profile), there);
          profileCache.current.delete(target);
          if (entry.name) await c.renameProfile(target, entry.name).catch(() => {});
        }
        count++;
      }
      if (plan.entries.some((_, i) => plan.targets[i] >= 0 && plan.targets[i] !== start)) {
        await c.setProfile(start);
        setPadProfiles(await c.listProfiles());
      }
      const nameHere = plan.entries.find((_, i) => plan.targets[i] === start)?.name;
      if (nameHere) {
        const name = await c.renameProfile(start, nameHere).catch(() => null);
        if (name) setPadProfiles((list) => list.map((p) => (p.index === start ? { ...p, name } : p)));
      }
      if (plan.actions) setActions((a) => ({ ...a, ...plan.actions }));
      setPage(0);
      setSelected(0);
      toast("ok", `Restored ${count} profile${count === 1 ? "" : "s"} from ${plan.fileName}.`);
    } catch (err) {
      fail(err);
    } finally {
      setBackupBusy(null);
    }
  };

  const setOutput = async (mode: OutputMode) => {
    const c = client.current;
    if (!c || conn.state !== "on") return;
    try {
      await c.setOutput(mode);
      const info = await c.info();
      setConn({ ...conn, info: { ...info, profile: activeProfile } });
    } catch (err) {
      fail(err);
    }
  };
  const forgetBonds = async () => {
    try {
      await client.current?.forgetBonds();
      toast("ok", "Bluetooth pairings removed. Pair the pad again from your device.");
    } catch (err) {
      fail(err);
    }
  };
  const testPicture = async () => {
    const c = client.current;
    if (!c || conn.state !== "on") return;
    try {
      await c.testPicture(page * SLOTS_PER_PAGE);
      await loadFromPad(c, conn.name, conn.info);
      toast("ok", "The pad drew colour bars on key 1 of this page.");
    } catch (err) {
      fail(err);
    }
  };
  const fwInput = useRef<HTMLInputElement>(null);
  const chooseFirmware = async (file: File | undefined) => {
    if (!file) return;
    try {
      setFwFile(await readFirmwareFile(file));
    } catch (err) {
      setFwFile(null);
      fail(err);
    }
  };
  /** Wait until the pad is connected again (after a restart), or give up. */
  const waitForPad = async (ms: number) => {
    const end = Date.now() + ms;
    waiting.current = true;
    try {
      while (!client.current && Date.now() < end) {
        if (!trying.current) void connect(undefined, true);
        await new Promise((r) => setTimeout(r, 500));
      }
    } finally {
      waiting.current = false;
    }
    return client.current;
  };

  /**
   * Check the pad's bootloader and rewrite it to 40 MHz if needed (see lib/bootloader.ts). The pad restarts into its
   * download mode and back, so the connection drops for a few seconds. Returns null if it failed (already reported).
   */
  const repairBootloader = async (quiet = false): Promise<BootloaderResult | null> => {
    const c = client.current;
    if (!c || repairing.current) return null;
    repairing.current = true;
    let result: BootloaderResult | null = null;
    try {
      await flush();
      setBootBusy("Restarting the pad into download mode…");
      if (SIMULATE) {
        const m = mock.current;
        result = { mhzBefore: m?.bootMhz ?? 40, repaired: (m?.bootMhz ?? 40) !== 40 };
        if (m) m.bootMhz = 40;
        await new Promise((r) => setTimeout(r, 1200));
      } else {
        if (!(c.transport instanceof WebSerialTransport)) throw new Error("The bootloader can only be repaired over the USB cable.");
        const port = c.transport.port;
        client.current = null;
        known.current = null;
        await c.transport.close().catch(() => {});
        setConn({ state: "off" });
        await new Promise((r) => setTimeout(r, 300));
        // Windows sometimes reports the 1200-baud open as failed although the pad got the signal and restarted:
        // what counts is whether the download mode shows up.
        let touchError: unknown = null;
        await enterDownloadMode(port).catch((err) => { touchError = err; });
        const rom = await findDownloadPort(port, touchError ? 5000 : 12000).catch((err) => { throw touchError ?? err; });
        result = await checkAndRepair(rom, setBootBusy);
      }
      setBootChecked(result.repaired ? 40 : result.mhzBefore);
      note("note", result.repaired
        ? `Bootloader repaired: it read the flash at ${result.mhzBefore} MHz, now at 40 MHz.`
        : `Bootloader checked: it already reads the flash at ${result.mhzBefore} MHz.`);
    } catch (err) {
      fail(err instanceof Error ? new Error(`Bootloader repair: ${err.message}`) : err);
    } finally {
      repairing.current = false;
      userOff.current = false;
    }
    setBootBusy("Waiting for the pad to restart…");
    const back = await waitForPad(20000);
    if (back) {
      const fresh = await back.info().catch(() => null);      // shows the new bootloader speed
      if (fresh) setConn((cur) => (cur.state === "on" ? { ...cur, info: fresh } : cur));
    }
    setBootBusy(null);
    if (!back) toast("info", "The pad has not come back yet. Unplug it and plug it back in.");
    else if (result && !quiet) toast("ok", result.repaired ? "The bootloader is repaired. Firmware updates will start reliably now." : "The bootloader is fine; nothing was changed.");
    return back ? result : null;
  };

  const installFirmware = async (file: FirmwareFile | null = fwFile) => {
    let c = client.current;
    if (!c || !file || conn.state !== "on") return;
    try {
      // A bootloader at 80 MHz can reject the new firmware and go back to the old one: fix it first (once).
      const current = await c.info();
      if ((current.bootMhz ?? bootChecked) !== 40) {
        toast("info", "Checking the pad's bootloader before the update…");
        const checked = await repairBootloader(true);
        c = client.current;
        if (!checked || !c) throw new Error("The update was not started because the bootloader check did not finish. Try again.");
      }
      const before = await c.info();
      fwFrom.current = { slot: before.slot, version: before.firmware, expect: file.version ?? null };
      await flush();                                   // the pad must not miss an edit when it restarts
      setFwState({ phase: "sending", done: 0, total: file.bytes.length });
      const started = Date.now();
      await c.updateFirmware(file, (done, total) => setFw({ phase: "sending", done, total }));
      note("note", `Firmware ${file.name} sent in ${((Date.now() - started) / 1000).toFixed(1)} s. The pad is restarting.`);
      setFwState({ phase: "restarting" });
      setFwFile(null);
      setFwOffer(null);
      if (SIMULATE) setTimeout(() => void connect(), 2500);
      else void window.native?.reconnectSoon(4000);
      setTimeout(() => {
        if (fwPhase.current !== "restarting") return;
        setFwState({ phase: "idle" });
        toast("info", "The pad has not come back yet. Press Connect once it has restarted.");
      }, 20000);
    } catch (err) {
      setFwState({ phase: "idle" });
      fail(err);
    }
  };

  /** Download the firmware from the latest GitHub release, check it, and install it. */
  const installOfferedFirmware = async () => {
    const native = window.native;
    if (!native || !fwOffer) return;
    try {
      toast("info", `Downloading firmware ${fwOffer.version}…`);
      const bytes = await native.downloadFirmware(fwOffer.url);
      const file = await readFirmwareFile(new File([bytes], `firmware-${fwOffer.version}.bin`));
      if (file.md5 !== fwOffer.md5) throw new Error("The downloaded firmware does not match its checksum. Nothing was installed; try again later.");
      await installFirmware({ ...file, version: fwOffer.version });
    } catch (err) {
      fail(err);
    }
  };

  const setLockState = (lock: LockState, pin?: boolean) =>
    setConn((cur) => (cur.state === "on" ? { ...cur, info: { ...cur.info, lock, pin: pin ?? cur.info.pin } } : cur));

  const lockPad = async () => {
    try {
      await client.current?.lockNow();
      setLockState("pin");
    } catch (err) { fail(err); }
  };

  const unlockPad = async () => {
    try {
      await client.current?.unlock();
      setLockState("none");
      toast("ok", "The pad is unlocked.");
    } catch (err) { fail(err); }
  };

  const savePin = async (pin: string) => {
    const c = client.current;
    if (!c || conn.state !== "on") return;
    try {
      await c.setPin(pin);
      setLockState(!pin && conn.info.lock === "pin" ? "none" : conn.info.lock, !!pin);
      setPinInput("");
      toast("ok", pin ? "The pad's PIN is set." : "The PIN is removed: the pad no longer locks with a PIN.");
    } catch (err) { fail(err); }
  };

  const updateSettings: (patch: Partial<AppSettings>) => Promise<void> = async (patch) => {
    if (!window.native || !settings) return;
    setSettings(await window.native.setSettings({ ...settings, ...patch }));
  };

  // every action name used by a key, plus any that already has a definition
  const actionNames = useMemo(() => {
    const names = new Set<string>(Object.keys(actions));
    profile.slots.forEach((s) => actionsOf(s).forEach((a) => {
      if (a.type === "CDC" && a.event && !a.event.startsWith("PAGE:") && a.event !== LOCK_EVENT) names.add(a.event);
    }));
    return [...names].sort();
  }, [actions, profile]);
  const usedBy = (name: string) =>
    profile.slots.map((s, i) => (actionsOf(s).some((a) => a.type === "CDC" && a.event === name) ? `page ${Math.floor(i / 9) + 1} key ${(i % 9) + 1}` : "")).filter(Boolean);

  const info = conn.state === "on" ? conn.info : null;
  const bootMhz = info ? info.bootMhz ?? bootChecked : null;   // the pad's report, or what a check found
  const legacy = info?.firmware === "legacy";
  const busy = conn.state === "connecting" || conn.state === "loading";
  const syncLook = !connected ? "idle" : sync === "error" ? "bad" : sync === "synced" ? "ok" : "busy";

  return (
    <div className="app">
      <header className="titlebar">
        <div className="brand"><Logo />CtrlWright Studio</div>
        <div className="titlebar-right">
          {appUpdate.state === "ready" && (
            <button type="button" className="btn update" onClick={() => void window.native?.installAppUpdate()}
              title="Closes the app, installs the new version and starts it again">
              <Icon name="check" size={15} />Restart to update to {appUpdate.version}
            </button>
          )}
          {appUpdate.state === "downloading" && <span className="update-note">Downloading app {appUpdate.version}… {appUpdate.percent} %</span>}
          {appUpdate.state === "available" && (
            <button type="button" className="btn update" onClick={() => window.open(appUpdate.url)} title="Opens the release page in your browser">
              App {appUpdate.version} is out: download
            </button>
          )}
          {fwOffer && connected && fw.phase === "idle" && view !== "device" && (
            <button type="button" className="btn update" onClick={() => setView("device")}>Pad firmware {fwOffer.version} available</button>
          )}
          <span className={`status ${connected ? "on" : busy ? "connecting" : "off"}`}>
            <i />
            {conn.state === "on" ? <><b>{conn.name}</b><span>firmware {conn.info.firmware}</span>
              {conn.info.lock !== "none" && <span className="locked" title="The pad is locked"><Icon name="lock" size={13} />Locked</span>}</>
              : conn.state === "loading" ? <b>Reading the pad…</b>
              : conn.state === "connecting" ? <b>Connecting…</b> : bleLinked ? <b>Bluetooth only</b> : <b>Not connected</b>}
          </span>
          {connected ? (
            <button type="button" className="btn" onClick={disconnect}>Disconnect</button>
          ) : (
            <button type="button" className="btn primary" onClick={() => connect()} disabled={busy}><Icon name="plug" size={15} />Connect</button>
          )}
        </div>
      </header>

      <nav className="sidebar" aria-label="Sections">
        {([["keys", "Keys", "keys"], ["actions", "PC actions", "bolt"], ["device", "Pad & app", "chip"], ["activity", "Activity", "pulse"]] as const).map(([v, label, icon]) => (
          <button key={v} type="button" className={view === v ? "on" : ""} onClick={() => setView(v)} aria-current={view === v ? "page" : undefined}>
            <Icon name={icon} />{label}
          </button>
        ))}
        <div className="sidebar-foot">{version ? `Version ${version}` : SIMULATE ? "Simulated pad (dev)" : "Browser preview"}</div>
      </nav>

      <main className="content">
        {view === "keys" && (
          <div className="keys-view">
            <div className={`syncbar ${syncLook}`}>
              <span className="sync-icon">
                <Icon name={!connected ? "plug" : sync === "error" ? "alert" : sync === "synced" ? "check" : "spinner"} size={18}
                  className={connected && (sync === "pending" || sync === "sending") ? "spin" : ""} />
              </span>
              <div className="sync-text">
                {!connected ? (
                  <><b>Not connected</b><span>Connect the pad to see and edit its keys.</span></>
                ) : sync === "error" ? (
                  <><b>The last change did not reach the pad</b><span>Check the cable, then try again.</span></>
                ) : sync === "synced" ? (
                  <><b>All changes saved to the pad</b><span>Edits are sent as you make them.</span></>
                ) : (
                  <><b>Saving to the pad…</b><span>Edits are sent as you make them.</span></>
                )}
              </div>
              <div className="sync-actions">
                {connected && sync === "error" && (
                  <button type="button" className="btn" onClick={() => void flush()}><Icon name="retry" size={15} />Try again</button>
                )}
                {connected && renaming === null && (
                  <>
                    <select className="select profile-select" value={activeProfile} aria-label="Profile on the pad"
                      onChange={(e) => void switchProfile(Number(e.target.value))}>
                      {padProfiles.map((p) => <option key={p.index} value={p.index}>{p.name}</option>)}
                    </select>
                    <button type="button" className="btn ghost icon-only" title="Rename this profile" aria-label="Rename this profile"
                      onClick={() => setRenaming(padProfiles.find((p) => p.index === activeProfile)?.name ?? "")}><Icon name="pencil" size={16} /></button>
                  </>
                )}
                {connected && renaming !== null && (
                  <form className="row" onSubmit={(e) => { e.preventDefault(); void renameProfile(); }}>
                    <input className="input profile-input" value={renaming} maxLength={19} autoFocus aria-label="Profile name"
                      onChange={(e) => setRenaming(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setRenaming(null); }} />
                    <button type="submit" className="btn primary">Save</button>
                    <button type="button" className="btn ghost" onClick={() => setRenaming(null)}>Cancel</button>
                  </form>
                )}
                <span className="sync-sep" />
                <button type="button" className="btn ghost icon-only" title="Undo (Ctrl+Z)" aria-label="Undo" onClick={undo} disabled={!connected || past.length === 0}><Icon name="undo" /></button>
                <button type="button" className="btn ghost icon-only" title="Redo (Ctrl+Y)" aria-label="Redo" onClick={redo} disabled={!connected || future.length === 0}><Icon name="redo" /></button>
              </div>
            </div>

            <div className={`keys-body${connected ? "" : " locked"}`} inert={!connected}>
              <section className="stage">
                <div className="stage-top">
                  <div className="tabs" role="tablist" aria-label="Pages">
                    {profile.pageCounts.map((n, p) => (
                      <button key={p} type="button" role="tab" aria-selected={p === page} className={p === page ? "on" : ""} onClick={() => choosePage(p)}>
                        Page {p + 1}<span className="tab-count">{n}</span>
                      </button>
                    ))}
                  </div>
                  <div className="stepper" title="How many keys this page uses">
                    <button type="button" aria-label="Fewer keys on this page" onClick={() => setCount(page, profile.pageCounts[page] - 1)} disabled={profile.pageCounts[page] === 0}>−</button>
                    <b>{profile.pageCounts[page]} keys</b>
                    <button type="button" aria-label="More keys on this page" onClick={() => setCount(page, profile.pageCounts[page] + 1)} disabled={profile.pageCounts[page] === SLOTS_PER_PAGE}>+</button>
                  </div>
                </div>

                <PadPreview profile={profile} page={page} selected={selected} flash={flash}
                  usb={info ? info.usb : true} ble={info ? info.ble : false} onSelect={setSelected} />

                {SIMULATE && connected && (
                  <div className="row wrap">
                    <button type="button" className="btn ghost" onClick={() => mock.current?.simulatePress(selected)}><Icon name="play" size={14} />Press key {selected + 1}</button>
                    <button type="button" className="btn ghost" onClick={() => mock.current?.simulatePress(selected, 1)}>Double</button>
                    <button type="button" className="btn ghost" onClick={() => mock.current?.simulatePress(selected, 2)}>Hold</button>
                    <span className="muted">simulated pad</span>
                  </div>
                )}
              </section>

              <SlotEditor
                key={`${activeProfile}-${gi}`}
                slot={profile.slots[gi]} index={selected} page={page} active={selected < profile.pageCounts[page]}
                pageCounts={profile.pageCounts} actions={actions}
                keys2={info?.keys2 ?? false} maxSteps={info?.maxSteps ?? OLD_MAX_SEQ_STEPS}
                onChange={(s) => setSlot(gi, s)}
                onActionChange={setAction}
                onActivate={() => setCount(page, selected + 1)}
                onError={(m) => toast("error", m)}
              />
            </div>

            {!connected && (
              <div className="lock-card" role="status">
                {busy ? (
                  <>
                    <Icon name="spinner" size={26} className="spin" />
                    <h2>{conn.state === "loading" ? "Reading the pad" : "Connecting"}</h2>
                    <p className="help">
                      {conn.state === "loading" && conn.total > 0 ? `Pictures: ${conn.done} of ${conn.total}` : "Fetching keys, sequences and pictures…"}
                    </p>
                  </>
                ) : (
                  <>
                    <Icon name="plug" size={26} />
                    <h2>Connect your CtrlWright</h2>
                    <p className="help">Its keys, pictures and profiles are read from the pad, and every change you make is saved back to it straight away.</p>
                    <button type="button" className="btn primary" onClick={() => connect()}><Icon name="plug" size={15} />Connect</button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        {view === "actions" && (
          <div className="page">
            <h1>PC actions</h1>
            <p className="lead">
              A key of type "PC action" sends a name to this app, and the app does what you set up here.
              This works while the app is running and the pad is connected by USB cable. PC actions are kept on this computer, not on the pad.
            </p>
            {actionNames.length === 0 && <div className="card empty">No PC actions yet. Pick a key, choose "PC action" and give it a name.</div>}
            {actionNames.map((name) => (
              <div className="card action-card" key={name}>
                <div className="action-head">
                  <h2>{name}</h2>
                  <span className="muted">{usedBy(name).length ? `Used by ${usedBy(name).join(", ")}` : "Not used by any key in this profile"}</span>
                  {usedBy(name).length === 0 && (
                    <button type="button" className="btn ghost" onClick={() => setActions((a) => { const { [name]: _gone, ...rest } = a; return rest; })}>Delete</button>
                  )}
                </div>
                <ActionEditor action={actions[name]} onChange={(a) => setAction(name, a)} />
              </div>
            ))}
          </div>
        )}

        {view === "device" && (
          <div className="page">
            <h1>Pad &amp; app</h1>
            <div className="card">
              <h2>Pad</h2>
              {!info ? <p className="help">Connect the pad to see its status.</p> : (
                <dl className="facts">
                  <dt>Firmware</dt><dd>{legacy ? "First version (no Bluetooth)" : info.firmware}</dd>
                  <dt>USB keyboard</dt><dd>{info.usb ? "Connected" : "Not connected"}</dd>
                  <dt>Bluetooth</dt><dd>{legacy ? "Not available" : info.ble ? "Connected" : "Not connected"}</dd>
                </dl>
              )}
              <p className="help">Language, brightness, what the top bar shows and the knob's behaviour are set on the pad itself: hold the knob to open its menu.</p>
            </div>
            <div className="card">
              <h2>Where key presses go</h2>
              <div className="segmented">
                {([["AUTO", "Automatic"], ["USB", "USB only"], ["BLE", "Bluetooth only"]] as const).map(([m, label]) => (
                  <button key={m} type="button" className={info?.output === m ? "on" : ""} disabled={!info || legacy} onClick={() => setOutput(m)}>{label}</button>
                ))}
              </div>
              <p className="help">Automatic uses USB when the pad is plugged into a computer, and Bluetooth otherwise.</p>
              <button type="button" className="btn" disabled={!info || legacy} onClick={forgetBonds}>Forget Bluetooth pairings</button>
            </div>
            <div className="card">
              <h2>Lock</h2>
              {!info ? <p className="help">Connect the pad to set its PIN.</p> : !info.lockable ? (
                <p className="help">Firmware {legacy ? "this old" : info.firmware} cannot lock. Update the pad to 2.7.0 or later.</p>
              ) : (
                <>
                  <dl className="facts">
                    <dt>State</dt>
                    <dd>{info.lock === "none" ? "Unlocked" : info.lock === "pc" ? "Locked with the PC" : "Locked with the PIN"}</dd>
                    <dt>PIN</dt><dd>{info.pin ? "Set" : "Not set"}</dd>
                  </dl>
                  <div className="row wrap">
                    {info.lock === "none" ? (
                      <button type="button" className="btn" disabled={!info.pin} onClick={() => void lockPad()}
                        title={info.pin ? "Locks the pad until the PIN is entered on it" : "Set a PIN first"}>
                        <Icon name="lock" size={15} />Lock the pad now
                      </button>
                    ) : (
                      <button type="button" className="btn primary" onClick={() => void unlockPad()}>
                        <Icon name="unlock" size={15} />Unlock the pad
                      </button>
                    )}
                  </div>
                  <label htmlFor="pad-pin">{info.pin ? "New PIN" : "PIN"}</label>
                  <div className="pin-row">
                    <input id="pad-pin" className="input" type="password" inputMode="numeric" autoComplete="new-password" maxLength={8}
                      value={pinInput} placeholder="4 to 8 digits" onChange={(e) => setPinInput(e.target.value.replace(/[^1-9]/g, "").slice(0, 8))}
                      onKeyDown={(e) => { if (e.key === "Enter" && pinInput.length >= 4) void savePin(pinInput); }} />
                    <button type="button" className="btn primary" disabled={pinInput.length < 4} onClick={() => void savePin(pinInput)}>
                      {info.pin ? "Change PIN" : "Set PIN"}
                    </button>
                    {info.pin && <button type="button" className="btn ghost" onClick={() => void savePin("")}>Remove PIN</button>}
                  </div>
                  <p className="help">
                    Digits 1 to 9 only: on the pad, the nine keys type the digits, turning the knob deletes one and pressing it confirms.
                    Lock the pad from its menu, with a "Lock pad" key or here. After 5 wrong PINs the pad makes you wait. This app can always
                    unlock it.
                  </p>
                  {settings && (
                    <label className="check">
                      <input type="checkbox" checked={settings.lockWithPc !== false} onChange={(e) => updateSettings({ lockWithPc: e.target.checked })} />
                      Lock the pad when this PC locks (Windows + L), and unlock it when the PC unlocks. Works over USB, and over Bluetooth
                      while this app runs.
                    </label>
                  )}
                </>
              )}
            </div>
            <div className="card">
              <h2>Firmware update</h2>
              {!info ? <p className="help">Connect the pad to update its firmware.</p> : !info.ota ? (
                <p className="help">
                  Firmware {legacy ? "this old" : info.firmware} cannot update itself. Install firmware 2.5.0 or later once with the
                  USB cable and the BOOT button (see the firmware's README). After that, updates go through here.
                </p>
              ) : (
                <>
                  {fwOffer && (
                    <div className="offer">
                      <div>
                        <b>Firmware {fwOffer.version} is available</b>
                        <span>
                          The pad runs {info.firmware}.{" "}
                          {fwOffer.release.startsWith("fw-") ? "Published on GitHub as a firmware release." : `Published with CtrlWright Studio ${fwOffer.release.replace(/^v/, "")} on GitHub.`}
                        </span>
                      </div>
                      <button type="button" className="btn primary" disabled={fw.phase !== "idle" || !!bootBusy} onClick={() => void installOfferedFirmware()}>
                        <Icon name="send" size={15} />Download and install
                      </button>
                    </div>
                  )}
                  <p className="help">
                    {fwOffer ? "Or choose" : "Choose"} a <code>firmware.bin</code> yourself (from <code>firmware/.pio/build/ctrlwright</code>). The pad keeps its keys, pictures and
                    settings, installs the new firmware next to the old one and restarts. If anything goes wrong, it keeps or goes back to
                    the firmware it has now.
                  </p>
                  {fwFile && (
                    <dl className="facts">
                      <dt>File</dt><dd>{fwFile.name}</dd>
                      <dt>Size</dt><dd>{(fwFile.bytes.length / 1024).toFixed(0)} KB</dd>
                      <dt>Checksum (MD5)</dt><dd><code>{fwFile.md5}</code></dd>
                    </dl>
                  )}
                  <p className="help">
                    <b>Bootloader:</b>{" "}
                    {bootMhz === 40 ? "reads the flash at 40 MHz. Good."
                      : bootMhz ? `reads the flash at ${bootMhz} MHz. With some firmware this pad then fails to start the new firmware and goes back to the old one.`
                      : "not checked yet (firmware before 2.9.1 cannot report it)."}
                    {bootMhz !== 40 && " Repair rewrites it to 40 MHz over this cable in a few seconds; keys and settings stay. Installing firmware does this first by itself."}
                  </p>
                  {bootBusy && <p className="help"><Icon name="spinner" size={14} className="spin" /> {bootBusy}</p>}
                  <div className="row wrap">
                    {bootMhz !== 40 && (
                      <button type="button" className="btn" disabled={fw.phase !== "idle" || !!bootBusy} onClick={() => void repairBootloader()}>
                        <Icon name="chip" size={15} />{bootMhz ? "Repair bootloader" : "Check bootloader"}
                      </button>
                    )}
                    <button type="button" className="btn" disabled={fw.phase !== "idle"} onClick={() => fwInput.current?.click()}>
                      <Icon name="open" size={15} />{fwFile ? "Choose another file…" : "Choose firmware file…"}
                    </button>
                    <button type="button" className="btn primary" disabled={!fwFile || fw.phase !== "idle" || !!bootBusy} onClick={() => void installFirmware()}>
                      <Icon name="send" size={15} />Install on the pad
                    </button>
                    <input ref={fwInput} type="file" accept=".bin" hidden
                      onChange={(e) => { void chooseFirmware(e.target.files?.[0]); e.target.value = ""; }} />
                  </div>
                </>
              )}
            </div>
            <div className="card">
              <h2>Backup and sharing</h2>
              <p className="help">
                Profiles live on the pad. A file holds keys, pictures, the profile's name and the PC actions its keys use, so it can be
                shared or moved to another pad. Restoring lets you choose which of the pad's profiles each one goes into.
              </p>
              <div className="row wrap">
                <button type="button" className="btn" disabled={!connected || !!backupBusy} onClick={exportFile}><Icon name="save" size={15} />Save this profile…</button>
                <button type="button" className="btn" disabled={!connected || !!backupBusy || padProfiles.length < 2} onClick={() => void exportAll()}><Icon name="save" size={15} />Save all profiles…</button>
                <button type="button" className="btn" disabled={!connected || !!backupBusy} onClick={() => fileInput.current?.click()}><Icon name="open" size={15} />Restore from file…</button>
                <button type="button" className="btn ghost" disabled={!connected}
                  onClick={() => { edit(normalise(defaultProfile())); toast("info", "This profile is back to the default keys. Undo brings the old ones back."); }}>
                  Reset this profile to defaults
                </button>
                <input ref={fileInput} type="file" accept=".json,application/json" hidden
                  onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ""; }} />
              </div>
              {backupBusy && <p className="help"><Icon name="spinner" size={14} className="spin" /> {backupBusy}</p>}
            </div>
            <WifiCard client={connected ? client.current : null} info={info} onError={fail} onDone={(m) => toast("ok", m)} />
            <AutoProfiles settings={settings} profiles={padProfiles} foreground={foreground} onChange={updateSettings} />
            <div className="card">
              <h2>Picture test</h2>
              <p className="help">Draws colour bars on key 1 of the page shown in the Keys view, made by the pad itself. If the bars appear, the screen and storage work.</p>
              <button type="button" className="btn" disabled={!info || legacy} onClick={testPicture}><Icon name="image" size={15} />Draw test picture on key 1</button>
            </div>
            <div className="card">
              <h2>This app</h2>
              {!settings ? <p className="help">These settings are available in the desktop app.</p> : (
                <>
                  <label className="check">
                    <input type="checkbox" checked={settings.closeToTray} onChange={(e) => updateSettings({ closeToTray: e.target.checked })} />
                    Keep running in the tray when the window is closed (needed for PC actions, the clock and "now playing")
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={settings.startWithWindows} onChange={(e) => updateSettings({ startWithWindows: e.target.checked })} />
                    Start with Windows (installed version only)
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={settings.sleepWithPc !== false} onChange={(e) => updateSettings({ sleepWithPc: e.target.checked })} />
                    Turn the pad's screen off when this PC sleeps or turns its screen off, and on again when it wakes (firmware 2.9)
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={settings.checkUpdates} onChange={(e) => updateSettings({ checkUpdates: e.target.checked })} />
                    Look for new versions of the app and the pad's firmware on GitHub (the installed version updates itself)
                  </label>
                </>
              )}
            </div>
          </div>
        )}

        {view === "activity" && (
          <div className="page">
            <div className="row between">
              <h1>Activity</h1>
              <button type="button" className="btn ghost" onClick={() => setLog([])}>Clear</button>
            </div>
            <div className="card log" role="log">
              {log.length === 0 && <span className="muted">Nothing yet. Messages to and from the pad appear here.</span>}
              {log.map((l, i) => (
                <div key={i} className={`log-line ${l.kind}`}>
                  <time>{l.time}</time><span className="dir">{l.kind === "tx" ? "to pad" : l.kind === "rx" ? "from pad" : ""}</span><code>{l.text}</code>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>

      {fw.phase !== "idle" && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Updating the pad's firmware">
          <div className="card dialog fw-dialog">
            <Icon name="spinner" size={26} className="spin" />
            <h2>{fw.phase === "sending" ? "Updating the pad's firmware" : "The pad is restarting"}</h2>
            {fw.phase === "sending" ? (
              <div className="progress">
                <span>{Math.round((fw.done / fw.total) * 100)} % · {(fw.done / 1024).toFixed(0)} of {(fw.total / 1024).toFixed(0)} KB</span>
                <div><i style={{ width: `${(fw.done / fw.total) * 100}%` }} /></div>
              </div>
            ) : (
              <p className="help">It starts the new firmware and the app connects to it again by itself.</p>
            )}
            <p className="help">Keep the pad plugged in.</p>
          </div>
        </div>
      )}

      {importPlan && (
        <ImportDialog plan={importPlan} profiles={padProfiles} onChange={setImportPlan}
          onCancel={() => setImportPlan(null)} onConfirm={() => void runImport(importPlan)} />
      )}

      {ports && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="Choose the pad's port">
          <div className="card dialog">
            <h2>{ports.length ? "Which port is the pad?" : "No serial port found"}</h2>
            {ports.length === 0 && <p className="help">Plug the pad in with a USB data cable, then choose Connect again.</p>}
            {ports.map((p) => (
              <button key={p.portId} type="button" className="port" onClick={() => { portName.current = p.name; void connect(p.portId); }}>
                <b>{p.name}</b><span>{p.label}{p.isPad ? " · looks like the pad" : ""}</span>
              </button>
            ))}
            <div className="row end"><button type="button" className="btn" onClick={() => setPorts(null)}>Cancel</button></div>
          </div>
        </div>
      )}

      <div className="toasts" aria-live="polite">
        {toasts.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
      </div>
    </div>
  );
}
