import { useEffect, useRef, useState } from "react";
import { Icon } from "./Icon";
import {
  fileToButtonImage, iconSvg, iconToPicture, loadIcons, PICTURE_COLORS, programIconToPicture, searchIcons, textToPicture,
  type PictureStyle,
} from "../lib/pictures";

type Source = "icons" | "text" | "program" | null;

interface Props {
  image: string | null;
  onPad: boolean;            // the pad has a picture the app has not loaded
  label: string;
  caption: string;           // the key's name, offered as the icon's caption
  onChange: (image: string | null) => void;
  onError: (message: string) => void;
}

function Swatches({ value, onChange }: { value: PictureStyle; onChange: (s: PictureStyle) => void }) {
  return (
    <div className="swatches" role="radiogroup" aria-label="Colours">
      {PICTURE_COLORS.map((c) => (
        <button key={c.background} type="button" role="radio" aria-checked={c.background === value.background}
          className={`swatch${c.background === value.background ? " on" : ""}`} style={{ background: c.background, color: c.color }}
          onClick={() => onChange(c)} aria-label={`Background ${c.background}`}>A</button>
      ))}
    </div>
  );
}

function IconLibrary({ caption, onPick, onError }: { caption: string; onPick: (image: string) => void; onError: (m: string) => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadIcons>> | null>(null);
  const [query, setQuery] = useState("");
  const [style, setStyle] = useState(PICTURE_COLORS[0]);
  const [withCaption, setWithCaption] = useState(false);
  useEffect(() => { loadIcons().then(setData).catch(() => onError("The icons could not be loaded.")); }, [onError]);
  if (!data) return <p className="muted">Loading icons…</p>;
  const names = searchIcons(query, data.nodes, data.tags);
  const pick = async (name: string) => {
    try {
      onPick(await iconToPicture(data.nodes[name], style, withCaption ? caption : ""));
    } catch (err) {
      onError(err instanceof Error ? err.message : "That icon could not be drawn.");
    }
  };
  return (
    <div className="library">
      <div className="row wrap">
        <span className="input-icon grow">
          <Icon name="search" size={14} />
          <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search: volume, mic, light, git…"
            aria-label="Search icons" autoFocus />
        </span>
        <Swatches value={style} onChange={setStyle} />
        <label className="check"><input type="checkbox" checked={withCaption} disabled={!caption} onChange={(e) => setWithCaption(e.target.checked)} />Name under it</label>
      </div>
      <div className="icon-grid" role="listbox" aria-label="Icons">
        {names.map((n) => (
          <button key={n} type="button" role="option" aria-selected={false} title={n} aria-label={n} className="icon-cell"
            style={{ background: style.background }} onClick={() => void pick(n)}
            dangerouslySetInnerHTML={{ __html: iconSvg(data.nodes[n], style.color, 22) }} />
        ))}
        {names.length === 0 && <p className="muted">No icon matches.</p>}
      </div>
      <p className="help">Icons from Lucide (ISC licence). Showing {names.length} of {Object.keys(data.nodes).length}.</p>
    </div>
  );
}

function TextPicture({ initial, onPick }: { initial: string; onPick: (image: string) => void }) {
  const [text, setText] = useState(initial);
  const [style, setStyle] = useState(PICTURE_COLORS[0]);
  const preview = text.trim() ? textToPicture(text, style) : null;
  return (
    <div className="library">
      <div className="row wrap">
        <input className="input grow" value={text} onChange={(e) => setText(e.target.value)} placeholder="Text or emoji: 🎮 Game, ✅, 🔇" aria-label="Text for the picture" autoFocus />
        <Swatches value={style} onChange={setStyle} />
      </div>
      <div className="row">
        <div className="image-thumb">{preview ? <img src={preview} alt="Preview" width={152} height={92} /> : <span className="muted">Preview</span>}</div>
        <button type="button" className="btn primary" disabled={!preview} onClick={() => preview && onPick(preview)}>Use this</button>
      </div>
      <p className="help">Win + . opens the Windows emoji panel.</p>
    </div>
  );
}

function ProgramPicture({ onPick, onError }: { onPick: (image: string) => void; onError: (m: string) => void }) {
  const [style, setStyle] = useState(PICTURE_COLORS[0]);
  const choose = async () => {
    const file = await window.native?.pickFile();
    if (!file) return;
    const icon = await window.native?.programIcon(file);
    if (!icon) { onError("That file has no icon."); return; }
    try { onPick(await programIconToPicture(icon, style)); } catch (err) { onError(err instanceof Error ? err.message : "The icon could not be drawn."); }
  };
  return (
    <div className="library">
      <div className="row wrap">
        <button type="button" className="btn" onClick={choose}>Choose a program or file…</button>
        <Swatches value={style} onChange={setStyle} />
      </div>
      <p className="help">Uses the icon Windows shows for it.</p>
    </div>
  );
}

export function PicturePicker({ image, onPad, label, caption, onChange, onError }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [source, setSource] = useState<Source>(null);
  const take = async (file: File | undefined) => {
    if (!file) return;
    try {
      onChange(await fileToButtonImage(file));
    } catch (err) {
      onError(err instanceof Error ? err.message : "That image could not be read.");
    }
  };
  const pick = (img: string) => { onChange(img); setSource(null); };
  const toggle = (s: Source) => setSource(source === s ? null : s);
  return (
    <div className="field">
      <label>{label} <span className="muted">optional, shown above the name</span></label>
      <div
        className={`image-drop${over ? " over" : ""}`}
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files[0]); }}
      >
        <div className="image-thumb">
          {image ? <img src={image} alt="Button picture" width={152} height={92} /> : (
            <span className="muted">{onPad ? "On the pad" : "None"}</span>
          )}
        </div>
        <div className="image-actions">
          <div className="row wrap">
            <button type="button" className="btn" onClick={() => input.current?.click()}><Icon name="image" size={15} />File…</button>
            <button type="button" className={`btn${source === "icons" ? " on" : ""}`} onClick={() => toggle("icons")}><Icon name="keys" size={15} />Icons</button>
            <button type="button" className={`btn${source === "text" ? " on" : ""}`} onClick={() => toggle("text")}><Icon name="text" size={15} />Text or emoji</button>
            {window.native?.programIcon && (
              <button type="button" className={`btn${source === "program" ? " on" : ""}`} onClick={() => toggle("program")}><Icon name="action" size={15} />Program icon</button>
            )}
            {(image || onPad) && <button type="button" className="btn ghost" onClick={() => onChange(null)}>Remove</button>}
          </div>
          <span className="help">Or drop a file here. Pictures are 76 × 46 pixels.</span>
        </div>
        <input ref={input} type="file" accept="image/*" hidden onChange={(e) => { void take(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {source === "icons" && <IconLibrary caption={caption} onPick={pick} onError={onError} />}
      {source === "text" && <TextPicture initial={caption} onPick={pick} />}
      {source === "program" && <ProgramPicture onPick={pick} onError={onError} />}
    </div>
  );
}
