import { useEffect, useRef, useState } from "react";
import {
  codeFromEvent, comboLabel, isMediaKey, keyLabel, MEDIA_KEYS, MODIFIERS, modifierBit, modsFromEvent, modsLabel, PICKABLE_KEYS,
} from "../lib/keys";
import { Icon } from "./Icon";
import { PicturePicker } from "./PicturePicker";
import {
  emptyAction, emptySlot, emptyWeb, LOCK_EVENT, MAX_KEYS, MAX_PAGES, MAX_TEXT_BYTES, MAX_WEB_BYTES, needsPictureLabel,
  sanitizeEvent, sanitizeLabel, slotKind, slotSummary, webSpec, type ActionMap, type KeyAction, type PcAction, type SeqStep,
  type Slot, type SlotKind, type Variant,
} from "../lib/model";
import { textToPicture } from "../lib/pictures";

type Kind = Exclude<SlotKind, "empty">;

const KINDS: { kind: Kind; label: string; hint: string; newFirmware?: boolean }[] = [
  { kind: "shortcut", label: "Shortcut", hint: "Press a key combination, like Ctrl + C." },
  { kind: "media", label: "Media", hint: "Volume, play/pause and track keys." },
  { kind: "text", label: "Text", newFirmware: true,
    hint: "Type a text: words, accents, emoji, any language. Emoji and other characters a keyboard does not have are typed by this app (USB), or by the method chosen on the pad under Other characters." },
  { kind: "sequence", label: "Sequence", hint: "Replay key presses and characters in order, with pauses." },
  { kind: "action", label: "PC action", hint: "Start a program, change the speakers or a program's volume, mute the microphone. Needs this app running and the USB cable." },
  { kind: "web", label: "Web request", newFirmware: true,
    hint: "The pad sends a web request itself over Wi-Fi, with no PC needed: smart lights, Home Assistant, webhooks. Set up Wi-Fi under Pad & app." },
  { kind: "page", label: "Page", hint: "Jump to another page of keys on the pad." },
  { kind: "lock", label: "Lock pad", hint: "Lock the pad until its PIN is entered. Set the PIN under Pad & app." },
];

const TABS: { id: "press" | Variant; label: string; hint: string }[] = [
  { id: "press", label: "Press", hint: "" },
  { id: "double", label: "Double press", hint: "Two quick presses. The single press then waits a moment to make sure no second press follows (set the time on the pad: Settings, Double press)." },
  { id: "hold", label: "Hold", hint: "Keep the key down. The press then happens on release instead (set the time on the pad: Settings, Hold time)." },
  { id: "second", label: "Second state", hint: "A two-state key: presses switch between the first state (Press) and this one, each with its own name and picture. The state is kept when the pad is off." },
];

function padKeys(keys: number[]) {
  return [...keys, 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS);
}

type ActionPatch = (patch: Partial<KeyAction>) => void;

// ------------------------------------------------------------------ shortcut capture
function KeyCapture({ action, onChange }: { action: KeyAction; onChange: ActionPatch }) {
  const [listening, setListening] = useState(false);
  const held = useRef<number[]>([]);
  const combo = comboLabel(action.mods, action.keys);

  const onKeyDown = (e: React.KeyboardEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat) return;
    const mods = modsFromEvent(e);
    if (modifierBit(e.nativeEvent)) {
      if (held.current.length === 0) onChange({ mods, keys: padKeys([]) });
      return;
    }
    const code = codeFromEvent(e.nativeEvent);
    if (!code) return;
    if (!held.current.includes(code)) held.current = [...held.current, code].slice(0, MAX_KEYS);
    onChange({ mods, keys: padKeys(held.current) });
  };
  const onKeyUp = (e: React.KeyboardEvent) => {
    e.preventDefault();
    const code = codeFromEvent(e.nativeEvent);
    held.current = held.current.filter((c) => c !== code);
  };

  return (
    <div className="field">
      <label>Keys</label>
      <div
        className={`capture${listening ? " listening" : ""}`}
        tabIndex={0}
        role="button"
        aria-label="Shortcut. Click, then press the keys."
        onFocus={() => { held.current = []; setListening(true); }}
        onBlur={() => setListening(false)}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
      >
        {combo ? combo.split(" + ").map((part, i) => <kbd key={i}>{part}</kbd>) : <span className="muted">Nothing set</span>}
        <span className="capture-hint">{listening ? "Press the keys now" : "Click here, then press the keys"}</span>
      </div>
      <div className="row mods-row">
        {MODIFIERS.map((m) => (
          <button
            key={m.bit}
            type="button"
            className={`chip${action.mods & m.bit ? " on" : ""}`}
            onClick={() => onChange({ mods: action.mods ^ m.bit })}
          >
            {m.label}
          </button>
        ))}
        <select
          className="select grow"
          value={action.keys[0] && !isMediaKey(action.keys[0]) ? action.keys[0] : 0}
          onChange={(e) => onChange({ keys: padKeys(Number(e.target.value) ? [Number(e.target.value)] : []) })}
          aria-label="Pick a key from a list"
        >
          <option value={0}>Pick a key…</option>
          {PICKABLE_KEYS.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
        </select>
        <button type="button" className="btn ghost icon-only" title="Clear the keys" aria-label="Clear the keys"
          onClick={() => onChange({ mods: 0, keys: padKeys([]) })}><Icon name="trash" size={15} /></button>
      </div>
      <p className="help">Some combinations are taken by Windows (the Win key, Alt + Tab). Build those with the buttons and the list.</p>
    </div>
  );
}

// ------------------------------------------------------------------ sequence
function stepText(st: SeqStep) {
  if (st.char) {
    const ch = String.fromCodePoint(st.keycode);
    return `Type ${st.keycode === 10 ? "a new line" : st.keycode === 9 ? "a tab" : `"${ch}"`}`;
  }
  const what = [...modsLabel(st.mods), st.keycode ? keyLabel(st.keycode) : ""].filter(Boolean).join(" + ") || "?";
  return `${st.keyDown ? "Press" : "Release"} ${what}`;
}

function SequenceEditor({ action, onChange, maxSteps, chars }: { action: KeyAction; onChange: ActionPatch; maxSteps: number; chars: boolean }) {
  const [recording, setRecording] = useState(false);
  const [fixed, setFixed] = useState(true);
  const [addKey, setAddKey] = useState(0);
  const [addMods, setAddMods] = useState(0);
  const [addText, setAddText] = useState("");
  const stepsRef = useRef<SeqStep[]>([]);
  const lastTime = useRef(0);
  const fixedRef = useRef(fixed);
  fixedRef.current = fixed;
  const steps = action.steps;

  useEffect(() => {
    if (!recording) return;
    stepsRef.current = [];
    lastTime.current = 0;
    const push = (e: KeyboardEvent, keyDown: boolean) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      const bit = modifierBit(e);
      const keycode = bit ? 0 : codeFromEvent(e);
      if (!bit && !keycode) return;
      const now = performance.now();
      const gap = lastTime.current ? Math.min(5000, Math.round(now - lastTime.current)) : 0;
      lastTime.current = now;
      const delayMs = fixedRef.current ? (keyDown ? 50 : 20) : gap;
      stepsRef.current = [...stepsRef.current, { keycode, mods: bit, delayMs, keyDown }];
      onChange({ steps: stepsRef.current });
      if (stepsRef.current.length >= maxSteps) setRecording(false);
    };
    const down = (e: KeyboardEvent) => push(e, true);
    const up = (e: KeyboardEvent) => push(e, false);
    window.addEventListener("keydown", down, true);
    window.addEventListener("keyup", up, true);
    return () => {
      window.removeEventListener("keydown", down, true);
      window.removeEventListener("keyup", up, true);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recording]);

  const set = (next: SeqStep[]) => onChange({ steps: next.slice(0, maxSteps) });
  const setDelay = (i: number, value: number) => set(steps.map((s, k) => (k === i ? { ...s, delayMs: Math.max(0, Math.min(65535, value || 0)) } : s)));
  const move = (i: number, by: number) => {
    const j = i + by;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    set(next);
  };
  const remove = (i: number) => set(steps.filter((_, k) => k !== i));
  const pressKey = () => {
    if (!addKey && !addMods) return;
    set([...steps, { keycode: addKey, mods: addMods, delayMs: 30, keyDown: true }, { keycode: addKey, mods: addMods, delayMs: 30, keyDown: false }]);
  };
  const typeText = () => {
    const chars = [...addText.replace(/\r\n/g, "\n")].map((ch): SeqStep => ({ keycode: ch.codePointAt(0)!, mods: 0, delayMs: 10, keyDown: true, char: true }));
    if (!chars.length) return;
    set([...steps, ...chars]);
    setAddText("");
  };
  const full = steps.length >= maxSteps;

  return (
    <div className="field">
      <label>Steps <span className="muted">{steps.length} of {maxSteps}</span></label>
      <div className="row wrap">
        <button type="button" className={`btn ${recording ? "danger" : "primary"}`} onClick={() => setRecording(!recording)}>
          <Icon name="record" size={14} />
          {recording ? "Stop recording" : steps.length ? "Record again" : "Record"}
        </button>
        <label className="check">
          <input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} disabled={recording} />
          Even timing (ignore how fast I type)
        </label>
        {steps.length > 0 && !recording && (
          <button type="button" className="btn ghost" onClick={() => onChange({ steps: [] })}>Clear</button>
        )}
      </div>
      {recording && <p className="help rec">Recording. Type the keys now; every press and release is one step.</p>}

      {!recording && (
        <div className="step-add">
          <div className="row wrap">
            {MODIFIERS.map((m) => (
              <button key={m.bit} type="button" className={`chip${addMods & m.bit ? " on" : ""}`} onClick={() => setAddMods(addMods ^ m.bit)}>{m.label}</button>
            ))}
            <select className="select grow" value={addKey} onChange={(e) => setAddKey(Number(e.target.value))} aria-label="Key to add">
              <option value={0}>Key…</option>
              {PICKABLE_KEYS.map((k) => <option key={k.code} value={k.code}>{k.label}</option>)}
            </select>
            <button type="button" className="btn" onClick={pressKey} disabled={full || steps.length + 2 > maxSteps || (!addKey && !addMods)}>
              <Icon name="plus" size={14} />Add key press
            </button>
          </div>
          {chars && (
            <div className="row">
              <input className="input grow" value={addText} onChange={(e) => setAddText(e.target.value)} placeholder="Text to type, emoji too 🙂"
                aria-label="Text to add as steps" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); typeText(); } }} />
              <button type="button" className="btn" onClick={typeText} disabled={full || !addText}>
                <Icon name="plus" size={14} />Add text
              </button>
            </div>
          )}
        </div>
      )}

      {steps.length > 0 && (
        <ol className="steps">
          {steps.map((st, i) => (
            <li key={i} className={st.char ? "char" : st.keyDown ? "down" : "up"}>
              <span className="step-text">{stepText(st)}</span>
              <span className="step-delay">
                after
                <input
                  type="number" min={0} max={65535} value={st.delayMs} disabled={recording}
                  onChange={(e) => setDelay(i, Number(e.target.value))}
                  aria-label={`Delay before step ${i + 1} in milliseconds`}
                />
                ms
              </span>
              {!recording && (
                <span className="step-tools">
                  <button type="button" className="btn ghost icon-only" title="Move up" aria-label={`Move step ${i + 1} up`} disabled={i === 0} onClick={() => move(i, -1)}><Icon name="up" size={13} /></button>
                  <button type="button" className="btn ghost icon-only" title="Move down" aria-label={`Move step ${i + 1} down`} disabled={i === steps.length - 1} onClick={() => move(i, 1)}><Icon name="down" size={13} /></button>
                  <button type="button" className="btn ghost icon-only" title="Remove" aria-label={`Remove step ${i + 1}`} onClick={() => remove(i)}><Icon name="close" size={13} /></button>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}
      {steps.some((s) => s.keyDown && !s.char) && !steps.some((s) => !s.keyDown && !s.char) && (
        <p className="help warn">Every key pressed here stays down until the end of the sequence. Add its release too if you need it earlier.</p>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ text
function TextEditor({ action, onChange }: { action: KeyAction; onChange: ActionPatch }) {
  const bytes = new TextEncoder().encode(action.text).length;
  const special = [...action.text].some((ch) => ch.codePointAt(0)! > 0x7e);
  return (
    <div className="field">
      <label htmlFor="key-text">Text <span className="muted">{bytes} of {MAX_TEXT_BYTES} bytes</span></label>
      <textarea
        id="key-text" className="input textarea" rows={3} value={action.text} spellCheck={false}
        onChange={(e) => {
          let t = e.target.value.replace(/\r\n/g, "\n");
          while (new TextEncoder().encode(t).length > MAX_TEXT_BYTES) t = [...t].slice(0, -1).join("");
          onChange({ text: t });
        }}
        placeholder="Best regards, Anna 👋"
      />
      {special && (
        <p className="help">
          Accented letters and emoji: typed by this app when the pad is on USB and the app is running. Without the app the pad uses
          the method set on the pad (Settings, Other characters): Windows, Linux or macOS input codes.
        </p>
      )}
      <p className="help">Plain letters are typed as on a US keyboard layout. A new line presses Enter.</p>
    </div>
  );
}

// ------------------------------------------------------------------ web request (sent by the pad over Wi-Fi)
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

function WebEditor({ action, onChange }: { action: KeyAction; onChange: ActionPatch }) {
  const w = action.web ?? emptyWeb();
  const set = (patch: Partial<typeof w>) => onChange({ web: { ...w, ...patch } });
  const bytes = new TextEncoder().encode(webSpec(w)).length;
  const [result, setResult] = useState("");
  const test = async () => {
    if (!window.native) { setResult("Testing works in the desktop app."); return; }
    setResult("Sending…");
    const r = await window.native.runAction({ kind: "web", target: w.url, args: w.method, headers: w.headers, body: w.body });
    setResult(r.ok ? r.message ?? "Sent." : r.error ?? "That did not work.");
  };
  return (
    <div className="field">
      <label>Request <span className={`muted${bytes > MAX_WEB_BYTES ? " bad" : ""}`}>{bytes} of {MAX_WEB_BYTES} bytes</span></label>
      <div className="row">
        <select className="select" value={w.method} onChange={(e) => set({ method: e.target.value })} aria-label="Method">
          {METHODS.map((m) => <option key={m}>{m}</option>)}
        </select>
        <input className="input grow" value={w.url} spellCheck={false} placeholder="http://192.168.1.20/api/lights/toggle"
          onChange={(e) => set({ url: e.target.value.trim() })} aria-label="Address (URL)" />
      </div>
      <textarea className="input textarea mono" rows={2} value={w.headers} spellCheck={false}
        placeholder={"Headers, one per line\nAuthorization: Bearer …"} onChange={(e) => set({ headers: e.target.value })} aria-label="Headers" />
      {w.method !== "GET" && (
        <textarea className="input textarea mono" rows={3} value={w.body} spellCheck={false}
          placeholder={'Body, for example {"entity_id": "light.desk"}'} onChange={(e) => set({ body: e.target.value })} aria-label="Body" />
      )}
      <div className="row">
        <button type="button" className="btn" onClick={test} disabled={!/^https?:\/\//.test(w.url)}>Test from this PC</button>
        <span className="muted">{result}</span>
      </div>
      <p className="help">
        The pad sends this by itself over Wi-Fi when the key is pressed, and shows the answer's status code. HTTPS is encrypted,
        but the pad cannot check the server's certificate. Headers such as tokens are stored on the pad.
      </p>
    </div>
  );
}

// ------------------------------------------------------------------ PC action
const PC_KINDS: [PcAction["kind"], string][] = [
  ["open", "Program or file"], ["url", "Website"], ["command", "Command"], ["audio-output", "Speakers"],
  ["mic-mute", "Microphone"], ["app-volume", "App volume"], ["web", "Web request"],
];

export function ActionEditor({ action, onChange }: { action: PcAction | undefined; onChange: (a: PcAction) => void }) {
  const a: PcAction = action ?? { kind: "open", target: "", args: "" };
  const [result, setResult] = useState<string>("");
  const [outputs, setOutputs] = useState<{ id: string; name: string; isDefault: boolean }[] | null>(null);
  const set = (patch: Partial<PcAction>) => { setResult(""); onChange({ ...a, ...patch }); };
  const test = async () => {
    if (!window.native) { setResult("Actions only run in the desktop app."); return; }
    const r = await window.native.runAction(a);
    setResult(r.ok ? r.message ?? "Done." : r.error ?? "That did not work.");
  };
  const browse = async () => {
    const file = await window.native?.pickFile();
    if (file) set({ target: file });
  };
  useEffect(() => {
    if (a.kind !== "audio-output" || outputs || !window.native?.audioOutputs) return;
    window.native.audioOutputs().then(setOutputs).catch(() => setOutputs([]));
  }, [a.kind, outputs]);

  const testable = a.kind === "mic-mute" || a.kind === "audio-output" || !!a.target.trim();
  return (
    <div className="action-editor">
      <div className="segmented small wrap">
        {PC_KINDS.map(([k, label]) => (
          <button key={k} type="button" className={a.kind === k ? "on" : ""}
            onClick={() => set({ kind: k, ...(k === "mic-mute" ? { target: "toggle" } : k === "web" ? { args: "GET" } : {}) })}>{label}</button>
        ))}
      </div>

      {(a.kind === "open" || a.kind === "url" || a.kind === "command") && (
        <>
          <div className="row">
            <input
              className="input grow" value={a.target} spellCheck={false}
              placeholder={a.kind === "url" ? "https://example.com" : a.kind === "command" ? "notepad.exe C:\\notes.txt" : "C:\\Program Files\\App\\app.exe"}
              onChange={(e) => set({ target: e.target.value })}
              aria-label="Target"
            />
            {a.kind === "open" && window.native && <button type="button" className="btn" onClick={browse}>Browse…</button>}
          </div>
          {a.kind === "open" && (
            <input className="input" value={a.args} placeholder="Arguments (optional)" spellCheck={false}
              onChange={(e) => set({ args: e.target.value })} aria-label="Arguments" />
          )}
        </>
      )}

      {a.kind === "audio-output" && (
        <>
          <select className="select" value={a.target} onChange={(e) => set({ target: e.target.value })} aria-label="Speakers">
            <option value="">Next one each press (cycle through all)</option>
            {(outputs ?? []).map((o) => <option key={o.id} value={o.name}>{o.name}{o.isDefault ? " (now)" : ""}</option>)}
            {a.target && outputs && !outputs.some((o) => o.name === a.target) && <option value={a.target}>{a.target} (not connected)</option>}
          </select>
          <p className="help">Makes these the default speakers or headphones for every program.</p>
        </>
      )}

      {a.kind === "mic-mute" && (
        <div className="segmented small">
          {([["toggle", "Mute / unmute"], ["on", "Mute"], ["off", "Unmute"]] as const).map(([k, label]) => (
            <button key={k} type="button" className={a.target === k ? "on" : ""} onClick={() => set({ target: k })}>{label}</button>
          ))}
        </div>
      )}

      {a.kind === "app-volume" && (
        <>
          <div className="row">
            <input className="input grow" value={a.target} spellCheck={false} placeholder="Program, for example spotify.exe"
              onChange={(e) => set({ target: e.target.value })} aria-label="Program" />
            <select className="select" value={a.args || "+10"} onChange={(e) => set({ args: e.target.value })} aria-label="Change">
              {["+5", "+10", "+20", "-5", "-10", "-20", "0", "25", "50", "75", "100", "mute"].map((v) => (
                <option key={v} value={v}>{v === "mute" ? "Mute / unmute" : /^[+-]/.test(v) ? `${v} %` : `Set to ${v} %`}</option>
              ))}
            </select>
          </div>
          <p className="help">Changes one program's own volume in the Windows volume mixer. The program must be playing sound.</p>
        </>
      )}

      {a.kind === "web" && (
        <>
          <div className="row">
            <select className="select" value={a.args || "GET"} onChange={(e) => set({ args: e.target.value })} aria-label="Method">
              {METHODS.map((m) => <option key={m}>{m}</option>)}
            </select>
            <input className="input grow" value={a.target} spellCheck={false} placeholder="https://example.com/webhook"
              onChange={(e) => set({ target: e.target.value.trim() })} aria-label="Address (URL)" />
          </div>
          <textarea className="input textarea mono" rows={2} value={a.headers ?? ""} spellCheck={false} placeholder="Headers, one per line"
            onChange={(e) => set({ headers: e.target.value })} aria-label="Headers" />
          {(a.args || "GET") !== "GET" && (
            <textarea className="input textarea mono" rows={3} value={a.body ?? ""} spellCheck={false} placeholder="Body"
              onChange={(e) => set({ body: e.target.value })} aria-label="Body" />
          )}
          <p className="help">Sent by this PC. For requests without the PC, use the Web request kind (the pad's own Wi-Fi).</p>
        </>
      )}

      <div className="row">
        <button type="button" className="btn" onClick={test} disabled={!testable}>Test</button>
        <span className="muted">{result}</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ one action: its kind and settings
interface ActionFieldsProps {
  action: KeyAction;
  onChange: (a: KeyAction) => void;
  page: number;
  pageCounts: number[];
  actions: ActionMap;
  onActionChange: (event: string, action: PcAction) => void;
  keys2: boolean;
  maxSteps: number;
}

function ActionFields({ action, onChange, page, pageCounts, actions, onActionChange, keys2, maxSteps }: ActionFieldsProps) {
  const kind = slotKind(action);
  const shown: Kind = kind === "empty" ? "shortcut" : kind;
  const patch: ActionPatch = (p) => onChange({ ...action, ...p });
  const otherPage = pageCounts.findIndex((n, p) => n > 0 && p !== page);

  const setKind = (k: Kind) => {
    if (k === shown) return;
    const fresh = emptyAction();
    if (k === "shortcut") onChange({ ...fresh, mods: action.mods, keys: padKeys(action.keys.filter((c) => c && !isMediaKey(c))) });
    else if (k === "media") onChange({ ...fresh, keys: padKeys([MEDIA_KEYS[0].code]) });
    else if (k === "sequence") onChange({ ...fresh, type: "SEQ", steps: action.steps });
    else if (k === "text") onChange({ ...fresh, type: "TXT", text: action.text });
    else if (k === "web") onChange({ ...fresh, type: "WEB", web: action.web ?? emptyWeb() });
    else if (k === "action") onChange({ ...fresh, type: "CDC", event: slotKind(action) === "action" ? action.event : "" });
    else if (k === "lock") onChange({ ...fresh, type: "CDC", event: LOCK_EVENT });
    else onChange({ ...fresh, type: "CDC", event: `PAGE:${otherPage >= 0 ? otherPage : 0}` });
  };
  const info = KINDS.find((k) => k.kind === shown)!;

  return (
    <>
      <div className="field">
        <label>What it does</label>
        <div className="kinds" role="radiogroup" aria-label="What the key does">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" role="radio" aria-checked={shown === k.kind}
              className={shown === k.kind ? "kind on" : "kind"} onClick={() => setKind(k.kind)}>
              <Icon name={k.kind} size={18} />
              <span>{k.label}</span>
            </button>
          ))}
        </div>
        <p className="help">{info.hint}</p>
        {info.newFirmware && !keys2 && <p className="help warn">Needs pad firmware 2.9 or later. Update it under Pad & app.</p>}
      </div>

      {shown === "shortcut" && <KeyCapture action={action} onChange={patch} />}

      {shown === "media" && (
        <div className="field">
          <label htmlFor="slot-media">Media key</label>
          <select id="slot-media" className="select" value={action.keys[0]} onChange={(e) => patch({ keys: padKeys([Number(e.target.value)]), mods: 0 })}>
            {MEDIA_KEYS.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
          </select>
        </div>
      )}

      {shown === "sequence" && <SequenceEditor action={action} onChange={patch} maxSteps={maxSteps} chars={keys2} />}
      {shown === "text" && <TextEditor action={action} onChange={patch} />}
      {shown === "web" && <WebEditor action={action} onChange={patch} />}

      {shown === "action" && (
        <div className="field">
          <label htmlFor="slot-event">Action name</label>
          <input
            id="slot-event" className="input" value={action.event} spellCheck={false} placeholder="for example open-editor"
            onChange={(e) => patch({ event: sanitizeEvent(e.target.value).replace(/^PAGE:/i, "").replace(/^LOCK$/, "LOCK_") })}
          />
          <p className="help">The pad sends this name to the PC. Keys with the same name share one action.</p>
          {action.event.trim() && (
            <>
              <label>What the PC does</label>
              <ActionEditor action={actions[action.event]} onChange={(a) => onActionChange(action.event, a)} />
            </>
          )}
        </div>
      )}

      {shown === "page" && (
        <div className="field">
          <label>Go to</label>
          <div className="segmented">
            {Array.from({ length: MAX_PAGES }, (_, p) => (
              <button key={p} type="button" className={action.event === `PAGE:${p}` ? "on" : ""} disabled={pageCounts[p] === 0}
                onClick={() => patch({ event: `PAGE:${p}` })}>
                Page {p + 1}
              </button>
            ))}
          </div>
          <p className="help">Pages without keys cannot be chosen.</p>
        </div>
      )}
    </>
  );
}

// ------------------------------------------------------------------ a key's name (emoji become a picture)
function NameField({ id, label, value, image, onChange, onError }: {
  id: string; label: string; value: string; image: string | null;
  onChange: (name: string, image?: string | null) => void; onError: (m: string) => void;
}) {
  // the picture this field made from the name last time: replaced as the name changes, a chosen picture is kept
  const made = useRef<string | null>(null);
  const change = (raw: string) => {
    const name = sanitizeLabel(raw);
    const ownPicture = image && image !== made.current;
    if (needsPictureLabel(name) && !ownPicture) {
      try {
        made.current = textToPicture(name);
        onChange(name, made.current);
      } catch (err) {
        onError(err instanceof Error ? err.message : "The name could not be drawn.");
        onChange(name);
      }
    } else if (!needsPictureLabel(name) && image && image === made.current) {
      made.current = null;
      onChange(name, null);
    } else onChange(name);
  };
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} className="input" value={value} spellCheck={false} onChange={(e) => change(e.target.value)} />
      {needsPictureLabel(value) ? (
        <p className="help">The pad's font has no emoji or other scripts, so this name is drawn into the key's picture.</p>
      ) : value.length > 9 ? <p className="help">The screen shows the first 8 characters of a long name.</p> : null}
    </div>
  );
}

// ------------------------------------------------------------------ editor
interface Props {
  slot: Slot;
  index: number;            // 0..8 on the page
  page: number;
  active: boolean;          // inside the page's key count
  pageCounts: number[];
  actions: ActionMap;
  keys2: boolean;           // the pad's firmware has double press, hold, toggles, text and web requests
  maxSteps: number;
  onChange: (slot: Slot) => void;
  onActionChange: (event: string, action: PcAction) => void;
  onActivate: () => void;
  onError: (message: string) => void;
}

export function SlotEditor({ slot, index, page, active, pageCounts, actions, keys2, maxSteps, onChange, onActionChange, onActivate, onError }: Props) {
  const [tab, setTab] = useState<"press" | Variant>("press");
  const patch = (p: Partial<Slot>) => onChange({ ...slot, ...p });
  useEffect(() => setTab("press"), [index, page]);
  useEffect(() => { if (tab === "second" && !slot.toggle) setTab("press"); }, [tab, slot.toggle]);

  if (!active) {
    return (
      <section className="card editor editor-empty">
        <span className="key-badge big">{index + 1}</span>
        <h2>Key {index + 1} is not in use</h2>
        <p className="help">Page {page + 1} uses fewer keys than this. Add it to give it a job.</p>
        <button type="button" className="btn primary" onClick={onActivate}>Use key {index + 1}</button>
      </section>
    );
  }

  const fieldsProps = { page, pageCounts, actions, onActionChange, keys2, maxSteps };
  const setPress = (a: KeyAction) => onChange({ ...slot, ...a });
  const setAlt = (v: Variant, a: KeyAction | null) => onChange({ ...slot, alt: { ...slot.alt, [v]: a } });
  const tabs = TABS.filter((t) => t.id !== "second" || slot.toggle);
  const extras = [slot.alt.double && "double press", slot.alt.hold && "hold", slot.toggle && "two states"].filter(Boolean);

  return (
    <section className="card editor">
      <header className="editor-head">
        <span className="key-badge">{index + 1}</span>
        <div className="editor-title">
          <h2>{slot.label || `Key ${index + 1}`}</h2>
          <span className="summary">Page {page + 1} · {slotSummary(slot)}{extras.length ? ` · ${extras.join(", ")}` : ""}</span>
        </div>
      </header>

      <NameField id="slot-label" label="Name on the screen" value={slot.label} image={slot.image}
        onChange={(label, image) => patch(image === undefined ? { label } : { label, image, deviceHasImage: false })} onError={onError} />

      <div className="toggle-row">
        <label className="check">
          <input type="checkbox" checked={slot.toggle} disabled={!keys2}
            onChange={(e) => patch({ toggle: e.target.checked, alt: { ...slot.alt, second: e.target.checked ? slot.alt.second ?? emptyAction() : null } })} />
          Two states (on / off): each press switches, with its own name, picture and action
        </label>
        {!keys2 && <p className="help">Double press, hold and two-state keys need pad firmware 2.9 or later.</p>}
      </div>

      <div className="segmented tabs" role="tablist" aria-label="Ways to press this key">
        {tabs.map((t) => {
          const set = t.id === "press" || !!slot.alt[t.id];
          return (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`${tab === t.id ? "on" : ""}${set ? "" : " unset"}`}
              disabled={t.id !== "press" && !keys2} onClick={() => setTab(t.id)}>
              {t.label}{t.id !== "press" && set && t.id !== "second" ? " •" : ""}
            </button>
          );
        })}
      </div>

      {tab === "press" && <ActionFields action={slot} onChange={setPress} {...fieldsProps} />}

      {tab !== "press" && (
        <>
          <p className="help">{TABS.find((t) => t.id === tab)!.hint}</p>
          {tab === "second" && (
            <>
              <NameField id="slot-label2" label="Name in the second state" value={slot.label2} image={slot.image2}
                onChange={(label2, image2) => patch(image2 === undefined ? { label2 } : { label2, image2, deviceHasImage2: false })} onError={onError} />
              <PicturePicker image={slot.image2} onPad={slot.deviceHasImage2} label="Picture in the second state" caption={slot.label2}
                onChange={(image2) => patch({ image2, deviceHasImage2: false })} onError={onError} />
            </>
          )}
          {slot.alt[tab] ? (
            <>
              <ActionFields action={slot.alt[tab]!} onChange={(a) => setAlt(tab, a)} {...fieldsProps} />
              {tab !== "second" && (
                <button type="button" className="btn ghost danger-text" onClick={() => { setAlt(tab, null); }}>
                  <Icon name="trash" size={15} />Remove the {tab === "double" ? "double press" : "hold"} action
                </button>
              )}
            </>
          ) : (
            <button type="button" className="btn primary" onClick={() => setAlt(tab, emptyAction())}>
              <Icon name="plus" size={15} />Add a {tab === "double" ? "double press" : "hold"} action
            </button>
          )}
        </>
      )}

      {tab === "press" && (
        <PicturePicker image={slot.image} onPad={slot.deviceHasImage} label={slot.toggle ? "Picture (first state)" : "Picture"} caption={slot.label}
          onChange={(image) => patch({ image, deviceHasImage: false })} onError={onError} />
      )}

      <footer className="editor-foot">
        <button type="button" className="btn ghost danger-text" onClick={() => onChange(emptySlot())}><Icon name="trash" size={15} />Clear this key</button>
      </footer>
    </section>
  );
}
