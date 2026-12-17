// Small inline icon set (24 x 24, stroke-based) so the app ships no icon font or image files.
const PATHS: Record<string, string[]> = {
  keys: ["M4 4h6v6H4z", "M14 4h6v6h-6z", "M4 14h6v6H4z", "M14 14h6v6h-6z"],
  bolt: ["M13 2 4 14h7l-1 8 9-12h-7l1-8z"],
  chip: ["M7 7h10v10H7z", "M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"],
  pulse: ["M3 12h4l3-8 4 16 3-8h4"],
  shortcut: ["M3 7h18v10H3z", "M7 11h.01M11 11h.01M15 11h.01M8 14h8"],
  media: ["M9 18V5l11-2v13", "M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0z", "M20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"],
  sequence: ["M9 6h12M9 12h12M9 18h12", "M4 6h.01M4 12h.01M4 18h.01"],
  action: ["M14 4h6v6", "M20 4 10 14", "M18 14v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4"],
  page: ["M12 3 3 8l9 5 9-5-9-5z", "M3 13l9 5 9-5", "M3 17.5l9 5 9-5"],
  lock: ["M5 11h14v10H5z", "M8 11V7a4 4 0 0 1 8 0v4", "M12 15v2"],
  unlock: ["M5 11h14v10H5z", "M8 11V7a4 4 0 0 1 7.7-1.5", "M12 15v2"],
  send: ["M12 20V5", "M6 11l6-6 6 6"],
  load: ["M12 4v15", "M18 13l-6 6-6-6"],
  open: ["M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z"],
  save: ["M5 4h11l3 3v13H5z", "M8 4v5h7V4", "M8 20v-6h8v6"],
  image: ["M4 5h16v14H4z", "M4 16l5-5 4 4 3-3 4 4", "M9 9h.01"],
  trash: ["M4 7h16", "M9 7V4h6v3", "M6 7l1 13h10l1-13"],
  plug: ["M9 3v5M15 3v5", "M6 8h12v3a6 6 0 0 1-12 0V8z", "M12 17v4"],
  record: ["M12 12m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0"],
  check: ["M5 12.5l4.5 4.5L19 7.5"],
  alert: ["M12 4 2.5 20h19L12 4z", "M12 10v4M12 17.5h.01"],
  play: ["M7 5v14l11-7-11-7z"],
  undo: ["M9 14 4 9l5-5", "M4 9h10a6 6 0 0 1 0 12h-3"],
  redo: ["M15 14l5-5-5-5", "M20 9H10a6 6 0 0 0 0 12h3"],
  pencil: ["M4 20h4L19 9l-4-4L4 16v4z", "M13.5 6.5l4 4"],
  retry: ["M4 12a8 8 0 1 0 2.6-5.9", "M4 4v5h5"],
  spinner: ["M12 3a9 9 0 1 0 9 9"],
  text: ["M4 7V5h16v2", "M12 5v14", "M9 19h6"],
  web: ["M12 12m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0", "M3 12h18", "M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18"],
  wifi: ["M5 12.5a10 10 0 0 1 14 0", "M8.5 16a5 5 0 0 1 7 0", "M2 9a15 15 0 0 1 20 0", "M12 19.5h.01"],
  toggle: ["M3 12a5 5 0 0 1 5-5h8a5 5 0 0 1 0 10H8a5 5 0 0 1-5-5z", "M16 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0-5 0"],
  plus: ["M12 5v14M5 12h14"],
  up: ["M6 15l6-6 6 6"],
  down: ["M6 9l6 6 6-6"],
  close: ["M6 6l12 12M18 6 6 18"],
  search: ["M11 11m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0", "M20 20l-4-4"],
  profile: ["M4 6h16M4 12h16M4 18h10"],
};

export function Icon({ name, size = 18, className = "" }: { name: keyof typeof PATHS | string; size?: number; className?: string }) {
  const d = PATHS[name] ?? [];
  return (
    <svg
      className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {d.map((p, i) => <path key={i} d={p} />)}
    </svg>
  );
}

export function Logo({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" className="logo">
      <defs>
        <linearGradient id="logo-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8b6cff" />
          <stop offset="1" stopColor="#4f8dff" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="22" height="22" rx="6.5" fill="url(#logo-g)" />
      {[7, 12, 17].map((y) => [7, 12, 17].map((x) => (
        <rect key={`${x}-${y}`} x={x - 1.6} y={y - 1.6} width="3.2" height="3.2" rx="0.9" fill="#fff" opacity={x === 17 && y === 7 ? 0.45 : 0.95} />
      )))}
    </svg>
  );
}
