// Cards of the "Pad & app" view: the pad's Wi-Fi, automatic profiles, and the restore dialog.
import { useEffect, useState } from "react";
import { Icon } from "./Icon";
import type { ActionMap, ImportedProfile, PadProfile } from "../lib/model";
import type { DeviceClient, DeviceInfo, WifiState } from "../lib/protocol";
import type { AppSettings, AutoRule, Foreground } from "../native";

// ---------------------------------------------------------------- Wi-Fi
export function WifiCard({ client, info, onError, onDone }: {
  client: DeviceClient | null; info: DeviceInfo | null; onError: (e: unknown) => void; onDone: (m: string) => void;
}) {
  const [state, setState] = useState<WifiState | null>(null);
  const [ssid, setSsid] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const supported = !!info && info.wifi !== null;

  const refresh = async () => {
    if (!client || !supported) return;
    const s = await client.wifiState();
    setState(s);
    if (s && !ssid) setSsid(s.ssid);
  };
  useEffect(() => {
    void refresh();
    if (!client || !supported) return;
    const id = setInterval(() => void refresh(), 4000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, supported]);

  const save = async () => {
    if (!client) return;
    setBusy(true);
    try {
      await client.setWifi(ssid.trim(), password);
      setPassword("");
      onDone(ssid.trim() ? `The pad joins ${ssid.trim()}.` : "The pad forgot its Wi-Fi network.");
      await refresh();
    } catch (err) { onError(err); } finally { setBusy(false); }
  };
  const enable = async (on: boolean) => {
    if (!client) return;
    try { await client.enableWifi(on); await refresh(); } catch (err) { onError(err); }
  };

  return (
    <div className="card">
      <h2><Icon name="wifi" size={18} /> Wi-Fi</h2>
      {!info ? <p className="help">Connect the pad to set up its Wi-Fi.</p> : !supported ? (
        <p className="help">Firmware {info.firmware} has no Wi-Fi. Update the pad to 2.9.0 or later.</p>
      ) : (
        <>
          <p className="help">
            With Wi-Fi the pad sends "Web request" keys by itself, with no PC: smart lights and plugs, Home Assistant, webhooks.
            The network name and password are sent over the USB cable and stay on the pad. 2.4 GHz networks only.
          </p>
          {state && (
            <dl className="facts">
              <dt>State</dt>
              <dd>{!state.ssid ? "No network set" : !state.enabled ? "Off" : state.connected ? `Connected to ${state.ssid}` : `Connecting to ${state.ssid}…`}</dd>
              {state.connected && <><dt>Address</dt><dd>{state.ip}</dd><dt>Signal</dt><dd>{state.rssi} dBm</dd></>}
            </dl>
          )}
          <form className="wifi-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <input className="input" value={ssid} onChange={(e) => setSsid(e.target.value)} placeholder="Network name" aria-label="Network name" maxLength={32} spellCheck={false} />
            <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Password"
              aria-label="Password" maxLength={64} autoComplete="new-password" />
            <button type="submit" className="btn primary" disabled={busy || !ssid.trim()}>Save on the pad</button>
          </form>
          <div className="row wrap">
            {state?.ssid && (
              <button type="button" className="btn" onClick={() => void enable(!state.enabled)}>{state.enabled ? "Turn Wi-Fi off" : "Turn Wi-Fi on"}</button>
            )}
            {state?.ssid && (
              <button type="button" className="btn ghost" onClick={() => { setSsid(""); setPassword(""); void client?.setWifi("", "").then(refresh).catch(onError); }}>
                Forget the network
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- automatic profiles
export function AutoProfiles({ settings, profiles, foreground, onChange }: {
  settings: AppSettings | null; profiles: PadProfile[]; foreground: Foreground | null; onChange: (patch: Partial<AppSettings>) => Promise<void>;
}) {
  if (!settings) return null;
  const rules = settings.autoRules ?? [];
  const setRules = (next: AutoRule[]) => void onChange({ autoRules: next });
  const setRule = (i: number, patch: Partial<AutoRule>) => setRules(rules.map((r, k) => (k === i ? { ...r, ...patch } : r)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= rules.length) return;
    const next = [...rules];
    [next[i], next[j]] = [next[j], next[i]];
    setRules(next);
  };
  const list = profiles.length ? profiles : [0, 1, 2, 3].map((index) => ({ index, name: `Profile ${index + 1}`, active: false }));

  return (
    <div className="card">
      <h2><Icon name="profile" size={18} /> Switch profiles automatically</h2>
      <label className="check">
        <input type="checkbox" checked={!!settings.autoProfile} onChange={(e) => void onChange({ autoProfile: e.target.checked })} />
        Change the pad's profile to match the program in front
      </label>
      <p className="help">
        The first rule that matches wins. Leave a field empty to match anything. Nothing changes while this window is in front.
        Works over USB, and over Bluetooth while this app runs.
      </p>
      {rules.length > 0 && (
        <div className="rules">
          {rules.map((r, i) => (
            <div className="rule" key={i}>
              <input className="input" value={r.program} placeholder="Program, e.g. code.exe" spellCheck={false}
                onChange={(e) => setRule(i, { program: e.target.value })} aria-label={`Rule ${i + 1} program`} />
              <input className="input" value={r.title} placeholder="Window title contains…" spellCheck={false}
                onChange={(e) => setRule(i, { title: e.target.value })} aria-label={`Rule ${i + 1} window title`} />
              <select className="select" value={r.profile} onChange={(e) => setRule(i, { profile: Number(e.target.value) })} aria-label={`Rule ${i + 1} profile`}>
                {list.map((p) => <option key={p.index} value={p.index}>{p.name}</option>)}
              </select>
              <span className="rule-tools">
                <button type="button" className="btn ghost icon-only" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={13} /></button>
                <button type="button" className="btn ghost icon-only" aria-label="Move down" disabled={i === rules.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={13} /></button>
                <button type="button" className="btn ghost icon-only" aria-label="Remove rule" onClick={() => setRules(rules.filter((_, k) => k !== i))}><Icon name="close" size={13} /></button>
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="row wrap">
        <button type="button" className="btn" onClick={() => setRules([...rules, { program: "", title: "", profile: list[0]?.index ?? 0 }])}>
          <Icon name="plus" size={14} />Add a rule
        </button>
        {foreground && (
          <button type="button" className="btn ghost" title="Adds a rule for the program that was in front before this window"
            onClick={() => setRules([...rules, { program: foreground.program, title: "", profile: list[0]?.index ?? 0 }])}>
            <Icon name="plus" size={14} />Add {foreground.program}
          </button>
        )}
        <label className="row">
          <span className="muted">Otherwise</span>
          <select className="select" value={settings.autoFallback ?? -1} onChange={(e) => void onChange({ autoFallback: Number(e.target.value) })} aria-label="Profile when no rule matches">
            <option value={-1}>keep the profile</option>
            {list.map((p) => <option key={p.index} value={p.index}>{p.name}</option>)}
          </select>
        </label>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- restore dialog
export interface ImportPlan {
  fileName: string;
  entries: ImportedProfile[];
  actions: ActionMap | null;
  targets: number[];          // the pad profile each entry goes into, -1 = skip
}

export function ImportDialog({ plan, profiles, onChange, onCancel, onConfirm }: {
  plan: ImportPlan; profiles: PadProfile[]; onChange: (p: ImportPlan) => void; onCancel: () => void; onConfirm: () => void;
}) {
  const used = plan.targets.filter((t) => t >= 0);
  const clash = used.length !== new Set(used).size;
  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Restore profiles">
      <div className="card dialog">
        <h2>Restore {plan.fileName}</h2>
        <p className="help">Choose which of the pad's profiles each one replaces. The open profile can be undone afterwards; the others cannot.</p>
        {plan.entries.map((e, i) => (
          <div className="row between import-row" key={i}>
            <b>{e.name ?? (plan.entries.length === 1 ? "Profile in the file" : `Profile ${i + 1}`)}</b>
            <select className="select" value={plan.targets[i]} aria-label={`Where ${e.name ?? `profile ${i + 1}`} goes`}
              onChange={(ev) => onChange({ ...plan, targets: plan.targets.map((t, k) => (k === i ? Number(ev.target.value) : t)) })}>
              <option value={-1}>Skip</option>
              {profiles.map((p) => <option key={p.index} value={p.index}>into {p.name}{p.active ? " (open)" : ""}</option>)}
            </select>
          </div>
        ))}
        {clash && <p className="help warn">Two profiles go into the same place.</p>}
        {plan.actions && Object.keys(plan.actions).length > 0 && (
          <p className="help">Also adds {Object.keys(plan.actions).length} PC action{Object.keys(plan.actions).length === 1 ? "" : "s"} to this computer.</p>
        )}
        <div className="row end">
          <button type="button" className="btn" onClick={onCancel}>Cancel</button>
          <button type="button" className="btn primary" disabled={clash || used.length === 0} onClick={onConfirm}>Restore</button>
        </div>
      </div>
    </div>
  );
}
