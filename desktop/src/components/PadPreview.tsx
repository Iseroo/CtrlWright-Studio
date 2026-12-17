import { useEffect, useState } from "react";
import { needsPictureLabel, SLOTS_PER_PAGE, slotKind, slotSummary, type Profile } from "../lib/model";
import { Icon } from "./Icon";

const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

interface Props {
  profile: Profile;
  page: number;
  selected: number;
  flash: number | null;         // global slot index that just fired on the pad
  usb: boolean;
  ble: boolean;
  onSelect: (local: number) => void;
}

/**
 * The pad: its 240 x 240 screen, the knob, and the nine keys.
 * The screen copies firmware/src/ui.cpp pixel for pixel (bar 30 px, 80 x 68 cells, 78 x 66 cards):
 * keep geometry and colours of the two in step.
 */
export function PadPreview({ profile, page, selected, flash, usb, ble, onSelect }: Props) {
  const count = profile.pageCounts[page];
  const cells = Array.from({ length: SLOTS_PER_PAGE }, (_, i) => i);
  const viaBle = !usb && ble;

  // the pad's title shows the time, which the app sends it when it connects
  const [clock, setClock] = useState(() => hhmm(new Date()));
  useEffect(() => {
    const id = setInterval(() => setClock(hhmm(new Date())), 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <div className="pad" aria-label="CtrlWright preview">
      <div className="pad-head">
        <div className="screen-bezel">
          <div className="screen">
            <div className="s-bar">
              <span className={`s-chip usb${usb ? " use" : ""}`}>USB</span>
              <span className={`s-chip bt${viaBle ? " use" : ble ? " on" : ""}`}>BT</span>
              <span className="s-title">{clock}</span>
              <span className="s-dots">
                {profile.pageCounts.map((n, p) => (n > 0 ? <i key={p} className={p === page ? "on" : ""} /> : null))}
              </span>
            </div>
            <div className="s-grid">
              {cells.map((i) => {
                const gi = page * SLOTS_PER_PAGE + i;
                const s = profile.slots[gi];
                const active = i < count;
                // a two-state key in its second state shows its second name, picture and action
                const second = s.toggle && s.toggleOn;
                const shown = second && s.alt.second ? s.alt.second : s;
                const kind = slotKind(shown);
                const image = second ? s.image2 : s.image;
                const onPad = second ? s.deviceHasImage2 : s.deviceHasImage;
                const rawLabel = second ? s.label2 : s.label;
                const label = image && needsPictureLabel(rawLabel) ? "" : rawLabel;
                return (
                  <button
                    key={i} type="button" tabIndex={-1}
                    className={`s-cell${i === selected ? " selected" : ""}${flash === gi ? " fired" : ""}`}
                    onClick={() => onSelect(i)}
                  >
                    {active && (
                      <span className={`s-card${image ? (label ? " img" : " img only") : ""}`}>
                        {image ? (
                          <img src={image} alt="" width={76} height={46} />
                        ) : (
                          !s.toggle && <i className={`s-dot k-${kind}`} />
                        )}
                        {s.toggle && <i className={`s-pill${second ? " on" : ""}`} />}
                        {s.alt.double && <span className="s-badges"><i /><i /></span>}
                        {s.alt.hold && <i className="s-hold" />}
                        <span className="s-label">{image ? label : onPad ? "(picture)" : label || "-"}</span>
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
        <div className="knob-wrap">
          <div className="knob"><i /></div>
          <ul>
            <li><b>Turn</b> change page</li>
            <li><b>Press</b> home page</li>
            <li><b>Hold</b> settings</li>
          </ul>
        </div>
      </div>

      <div className="keys">
        {cells.map((i) => {
          const gi = page * SLOTS_PER_PAGE + i;
          const s = profile.slots[gi];
          const active = i < count;
          const kind = slotKind(s);
          return (
            <button
              key={i} type="button"
              className={`keycap${i === selected ? " selected" : ""}${flash === gi ? " fired" : ""}${active ? "" : " off"}`}
              onClick={() => onSelect(i)}
              title={active ? slotSummary(s) : "Not used on this page. Click to add it."}
              aria-label={`Key ${i + 1}${active ? `: ${s.label || "no name"}` : ", not used"}`}
            >
              <span className="keycap-top">
                <span className="keycap-num">{i + 1}</span>
                {active && kind !== "empty" && <Icon name={kind} size={14} />}
              </span>
              {active && s.image ? (
                <img className="keycap-img" src={s.image} alt="" width={76} height={46} />
              ) : (
                <span className="keycap-label">{active ? s.label || "Empty" : "+"}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
