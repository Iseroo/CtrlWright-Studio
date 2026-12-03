import { useEffect, useRef, useState } from "react";
import {
  codeFromEvent, comboLabel, isMediaKey, keyLabel, MEDIA_KEYS, MODIFIERS, modifierBit, modsFromEvent, modsLabel, PICKABLE_KEYS,
} from "../lib/keys";
import { Icon } from "./Icon";
import {
  emptySlot, fileToButtonImage, LOCK_EVENT, MAX_KEYS, MAX_PAGES, MAX_SEQ_STEPS, sanitizeEvent, sanitizeLabel, slotKind, slotSummary,
  type ActionMap, type PcAction, type SeqStep, type Slot, type SlotKind,
} from "../lib/model";

const KINDS: { kind: Exclude<SlotKind, "empty">; label: string; hint: string }[] = [
  { kind: "shortcut", label: "Shortcut", hint: "Press a key combination, like Ctrl + C." },
  { kind: "media", label: "Media", hint: "Volume, play/pause and track keys." },
  { kind: "sequence", label: "Sequence", hint: "Replay several key presses in order." },
  { kind: "action", label: "PC action", hint: "Start a program, open a file or website. Needs this app running and the USB cable." },
  { kind: "page", label: "Page", hint: "Jump to another page of keys on the pad." },
  { kind: "lock", label: "Lock pad", hint: "Lock the pad until its PIN is entered. Set the PIN under Pad & app." },
];

function padKeys(keys: number[]) {
  return [...keys, 0, 0, 0, 0, 0, 0].slice(0, MAX_KEYS);
}

// ------------------------------------------------------------------ shortcut capture
function KeyCapture({ slot, onChange }: { slot: Slot; onChange: (patch: Partial<Slot>) => void }) {
  const [listening, setListening] = useState(false);
  const held = useRef<number[]>([]);
  const combo = comboLabel(slot.mods, slot.keys);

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
            className={`chip${slot.mods & m.bit ? " on" : ""}`}
            onClick={() => onChange({ mods: slot.mods ^ m.bit })}
          >
            {m.label}
          </button>
        ))}
        <select
          className="select grow"
          value={slot.keys[0] && !isMediaKey(slot.keys[0]) ? slot.keys[0] : 0}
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
  const what = [...modsLabel(st.mods), st.keycode ? keyLabel(st.keycode) : ""].filter(Boolean).join(" + ") || "?";
  return `${st.keyDown ? "Press" : "Release"} ${what}`;
}

function SequenceEditor({ slot, onChange }: { slot: Slot; onChange: (patch: Partial<Slot>) => void }) {
  const [recording, setRecording] = useState(false);
  const [fixed, setFixed] = useState(true);
  const stepsRef = useRef<SeqStep[]>([]);
  const lastTime = useRef(0);
  const fixedRef = useRef(fixed);
  fixedRef.current = fixed;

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
      if (stepsRef.current.length >= MAX_SEQ_STEPS) setRecording(false);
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

  const setDelay = (i: number, value: number) => {
    const steps = slot.steps.map((s, k) => (k === i ? { ...s, delayMs: Math.max(0, Math.min(65535, value || 0)) } : s));
    onChange({ steps });
  };

  return (
    <div className="field">
      <label>Steps <span className="muted">{slot.steps.length} of {MAX_SEQ_STEPS}</span></label>
      <div className="row wrap">
        <button type="button" className={`btn ${recording ? "danger" : "primary"}`} onClick={() => setRecording(!recording)}>
          <Icon name="record" size={14} />
          {recording ? "Stop recording" : slot.steps.length ? "Record again" : "Record"}
        </button>
        <label className="check">
          <input type="checkbox" checked={fixed} onChange={(e) => setFixed(e.target.checked)} disabled={recording} />
          Even timing (ignore how fast I type)
        </label>
        {slot.steps.length > 0 && !recording && (
          <button type="button" className="btn ghost" onClick={() => onChange({ steps: [] })}>Clear</button>
        )}
      </div>
      {recording && <p className="help rec">Recording. Type the keys now; every press and release is one step.</p>}
      {slot.steps.length === 0 && !recording && <p className="help">Press Record, then type the keys you want replayed.</p>}
      {slot.steps.length > 0 && (
        <ol className="steps">
          {slot.steps.map((st, i) => (
            <li key={i} className={st.keyDown ? "down" : "up"}>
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
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ PC action
export function ActionEditor({ action, onChange }: { action: PcAction | undefined; onChange: (a: PcAction) => void }) {
  const a: PcAction = action ?? { kind: "open", target: "", args: "" };
  const [result, setResult] = useState<string>("");
  const set = (patch: Partial<PcAction>) => { setResult(""); onChange({ ...a, ...patch }); };
  const test = async () => {
    if (!window.native) { setResult("Actions only run in the desktop app."); return; }
    const r = await window.native.runAction(a);
    setResult(r.ok ? "Started." : r.error ?? "That did not work.");
  };
  const browse = async () => {
    const file = await window.native?.pickFile();
    if (file) set({ target: file });
  };
  return (
    <div className="action-editor">
      <div className="segmented small">
        {([["open", "Program or file"], ["url", "Website"], ["command", "Command"]] as const).map(([k, label]) => (
          <button key={k} type="button" className={a.kind === k ? "on" : ""} onClick={() => set({ kind: k })}>{label}</button>
        ))}
      </div>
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
      <div className="row">
        <button type="button" className="btn" onClick={test} disabled={!a.target.trim()}>Test</button>
        <span className="muted">{result}</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ image
function ImagePicker({ slot, onChange, onError }: { slot: Slot; onChange: (patch: Partial<Slot>) => void; onError: (m: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const take = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChange({ image: await fileToButtonImage(file), deviceHasImage: false });
    } catch (err) {
      onError(err instanceof Error ? err.message : "That image could not be read.");
    }
  };
  return (
    <div className="field">
      <label>Picture <span className="muted">optional, replaces the label on the screen</span></label>
      <div
        className={`image-drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
      >
        <div className="image-thumb">
          {slot.image ? <img src={slot.image} alt="Button picture" width={152} height={92} /> : (
            <span className="muted">{slot.deviceHasImage ? "On the pad" : "None"}</span>
          )}
        </div>
        <div className="image-actions">
          <button type="button" className="btn" onClick={() => input.current?.click()}><Icon name="image" size={15} />Choose picture…</button>
          {(slot.image || slot.deviceHasImage) && (
            <button type="button" className="btn ghost" onClick={() => onChange({ image: null, deviceHasImage: false })}>Remove</button>
          )}
          <span className="help">Or drop a file here. It is cropped to 76 × 46 pixels.</span>
        </div>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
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
  onChange: (slot: Slot) => void;
  onActionChange: (event: string, action: PcAction) => void;
  onActivate: () => void;
  onError: (message: string) => void;
}

export function SlotEditor({ slot, index, page, active, pageCounts, actions, onChange, onActionChange, onActivate, onError }: Props) {
  const kind = slotKind(slot);
  const shown: Exclude<SlotKind, "empty"> = kind === "empty" ? "shortcut" : kind;
  const patch = (p: Partial<Slot>) => onChange({ ...slot, ...p });

  const setKind = (k: Exclude<SlotKind, "empty">) => {
    if (k === shown) return;
    const base = { label: slot.label, image: slot.image, deviceHasImage: slot.deviceHasImage };
    const fresh = { ...emptySlot(), ...base };
    if (k === "shortcut") onChange({ ...fresh, mods: slot.mods, keys: padKeys(slot.keys.filter((c) => c && !isMediaKey(c))) });
    else if (k === "media") onChange({ ...fresh, keys: padKeys([MEDIA_KEYS[0].code]), label: slot.label || "Play" });
    else if (k === "sequence") onChange({ ...fresh, type: "SEQ", steps: slot.steps });
    else if (k === "action") onChange({ ...fresh, type: "CDC", event: slotKind(slot) === "action" ? slot.event : "" });
    else if (k === "lock") onChange({ ...fresh, type: "CDC", event: LOCK_EVENT, label: slot.label || "Lock" });
    else onChange({ ...fresh, type: "CDC", event: `PAGE:${pageCounts.findIndex((n, p) => n > 0 && p !== page) >= 0 ? pageCounts.findIndex((n, p) => n > 0 && p !== page) : 0}` });
  };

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

  return (
    <section className="card editor">
      <header className="editor-head">
        <span className="key-badge">{index + 1}</span>
        <div className="editor-title">
          <h2>{slot.label || `Key ${index + 1}`}</h2>
          <span className="summary">Page {page + 1} · {slotSummary(slot)}</span>
        </div>
      </header>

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
        <p className="help">{KINDS.find((k) => k.kind === shown)!.hint}</p>
      </div>

      <div className="field">
        <label htmlFor="slot-label">Name on the screen</label>
        <input
          id="slot-label" className="input" value={slot.label} maxLength={31} spellCheck={false}
          onChange={(e) => patch({ label: sanitizeLabel(e.target.value) })}
        />
        {slot.label.length > 9 && <p className="help">The screen shows the first 8 characters of a long name.</p>}
      </div>

      {shown === "shortcut" && <KeyCapture slot={slot} onChange={patch} />}

      {shown === "media" && (
        <div className="field">
          <label htmlFor="slot-media">Media key</label>
          <select id="slot-media" className="select" value={slot.keys[0]} onChange={(e) => patch({ keys: padKeys([Number(e.target.value)]), mods: 0 })}>
            {MEDIA_KEYS.map((m) => <option key={m.code} value={m.code}>{m.label}</option>)}
          </select>
        </div>
      )}

      {shown === "sequence" && <SequenceEditor slot={slot} onChange={patch} />}

      {shown === "action" && (
        <div className="field">
          <label htmlFor="slot-event">Action name</label>
          <input
            id="slot-event" className="input" value={slot.event} spellCheck={false} placeholder="for example open-editor"
            onChange={(e) => patch({ event: sanitizeEvent(e.target.value).replace(/^PAGE:/i, "").replace(/^LOCK$/, "LOCK_") })}
          />
          <p className="help">The pad sends this name to the PC. Keys with the same name share one action.</p>
          {slot.event.trim() && (
            <>
              <label>What the PC does</label>
              <ActionEditor action={actions[slot.event]} onChange={(a) => onActionChange(slot.event, a)} />
            </>
          )}
        </div>
      )}

      {shown === "page" && (
        <div className="field">
          <label>Go to</label>
          <div className="segmented">
            {Array.from({ length: MAX_PAGES }, (_, p) => (
              <button key={p} type="button" className={slot.event === `PAGE:${p}` ? "on" : ""} disabled={pageCounts[p] === 0}
                onClick={() => patch({ event: `PAGE:${p}` })}>
                Page {p + 1}
              </button>
            ))}
          </div>
          <p className="help">Pages without keys cannot be chosen.</p>
        </div>
      )}

      <ImagePicker slot={slot} onChange={patch} onError={onError} />

      <footer className="editor-foot">
        <button type="button" className="btn ghost danger-text" onClick={() => onChange(emptySlot())}><Icon name="trash" size={15} />Clear this key</button>
      </footer>
    </section>
  );
}
