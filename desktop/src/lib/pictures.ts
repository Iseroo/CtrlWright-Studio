// Key pictures made by the app: a name or emoji drawn as text, an icon from the Lucide set, a program's own icon.
// Every picture is a PNG data URL of IMG_W x IMG_H, like a picture chosen from a file.
import { fileToButtonImage, IMG_H, IMG_W } from "./model";

export interface PictureStyle {
  background: string;
  color: string;
}

export const PICTURE_COLORS: PictureStyle[] = [
  { background: "#000000", color: "#ffffff" },
  { background: "#1f6feb", color: "#ffffff" },
  { background: "#2da44e", color: "#ffffff" },
  { background: "#d29922", color: "#000000" },
  { background: "#cf222e", color: "#ffffff" },
  { background: "#8250df", color: "#ffffff" },
  { background: "#ffffff", color: "#000000" },
];

function canvas(style: PictureStyle) {
  const c = document.createElement("canvas");
  c.width = IMG_W;
  c.height = IMG_H;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = style.background;
  ctx.fillRect(0, 0, IMG_W, IMG_H);
  return { c, ctx };
}

const FONT = '"Segoe UI Emoji", "Segoe UI Symbol", "Segoe UI", "Noto Color Emoji", sans-serif';

/** A name or emoji as a picture: as large as fits, on one or two lines. */
export function textToPicture(text: string, style: PictureStyle = PICTURE_COLORS[0]): string {
  const { c, ctx } = canvas(style);
  ctx.fillStyle = style.color;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const words = text.trim().split(/\s+/);
  const fit = (lines: string[]) => {
    for (let size = 40; size >= 9; size--) {
      ctx.font = `600 ${size}px ${FONT}`;
      const lineH = size * 1.1;
      if (lineH * lines.length > IMG_H - 4) continue;
      if (lines.every((l) => ctx.measureText(l).width <= IMG_W - 6)) return { size, lineH };
    }
    return { size: 9, lineH: 10 };
  };
  let lines = [text.trim()];
  let best = fit(lines);
  if (words.length > 1) {
    // try every split into two lines and keep the one with the largest font
    for (let i = 1; i < words.length; i++) {
      const two = [words.slice(0, i).join(" "), words.slice(i).join(" ")];
      const f = fit(two);
      if (f.size > best.size) { best = f; lines = two; }
    }
  }
  ctx.font = `600 ${best.size}px ${FONT}`;
  const top = IMG_H / 2 - (best.lineH * (lines.length - 1)) / 2;
  lines.forEach((l, i) => ctx.fillText(l, IMG_W / 2, top + i * best.lineH + 1));
  return c.toDataURL("image/png");
}

// ---------------------------------------------------------------- Lucide icons (ISC licence), loaded when first needed

type IconNode = [string, Record<string, string>][];
let iconNodes: Record<string, IconNode> | null = null;
let iconTags: Record<string, string[]> | null = null;

export async function loadIcons() {
  if (!iconNodes) {
    const [nodes, tags] = await Promise.all([import("lucide-static/icon-nodes.json"), import("lucide-static/tags.json")]);
    iconNodes = (nodes.default ?? nodes) as unknown as Record<string, IconNode>;
    iconTags = (tags.default ?? tags) as unknown as Record<string, string[]>;
  }
  return { nodes: iconNodes, tags: iconTags! };
}

/** Icon names matching a search: name first, then tags. */
export function searchIcons(query: string, nodes: Record<string, IconNode>, tags: Record<string, string[]>, limit = 120): string[] {
  const q = query.trim().toLowerCase();
  const names = Object.keys(nodes);
  if (!q) return names.slice(0, limit);
  const byName = names.filter((n) => n.includes(q));
  const byTag = names.filter((n) => !n.includes(q) && (tags[n] ?? []).some((t) => t.includes(q)));
  return [...byName, ...byTag].slice(0, limit);
}

export function iconSvg(node: IconNode, color: string, size = 24): string {
  const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
  const inner = node
    .map(([tag, attrs]) => `<${tag} ${Object.entries(attrs).filter(([k]) => k !== "key").map(([k, v]) => `${k}="${esc(String(v))}"`).join(" ")}/>`)
    .join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="${esc(color)}" ` +
    `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner}</svg>`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("That picture could not be drawn."));
    img.src = src;
  });
}

/** An icon centred on the key, optionally with a caption under it. */
export async function iconToPicture(node: IconNode, style: PictureStyle = PICTURE_COLORS[0], caption = ""): Promise<string> {
  const { c, ctx } = canvas(style);
  const size = caption ? 28 : 38;
  const img = await loadImage(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(iconSvg(node, style.color, size))}`);
  const y = caption ? 3 : (IMG_H - size) / 2;
  ctx.drawImage(img, (IMG_W - size) / 2, y, size, size);
  if (caption) {
    ctx.fillStyle = style.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    let px = 12;
    ctx.font = `600 ${px}px ${FONT}`;
    while (px > 8 && ctx.measureText(caption).width > IMG_W - 4) ctx.font = `600 ${--px}px ${FONT}`;
    ctx.fillText(caption, IMG_W / 2, IMG_H - 3);
  }
  return c.toDataURL("image/png");
}

/** A program's own icon (a PNG data URL from the desktop app), centred on the key. */
export async function programIconToPicture(dataUrl: string, style: PictureStyle = PICTURE_COLORS[0]): Promise<string> {
  const { c, ctx } = canvas(style);
  const img = await loadImage(dataUrl);
  const size = Math.min(40, IMG_H - 6);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, (IMG_W - size) / 2, (IMG_H - size) / 2, size, size);
  return c.toDataURL("image/png");
}

export { fileToButtonImage };
