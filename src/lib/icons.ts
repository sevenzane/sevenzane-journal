// Single source of truth for the line-icon set shared by Astro templates and
// client modules. Zero dependencies so both can import it safely.
export const iconPaths = {
  info: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.5",
  tip: "M9 17c0-4-4-4-4-9a7 7 0 0 1 14 0c0 5-4 5-4 9H9ZM10 21h4",
  warning:
    "M10.3 4a2 2 0 0 1 3.4 0l8.1 14a2 2 0 0 1-1.7 3H3.9a2 2 0 0 1-1.7-3ZM12 9v5m0 3v.3",
  concept: "M12 2 2 8l10 6 10-6-10-6ZM2 12l10 6 10-6M2 16l10 6 10-6",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  focus: "M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4M9 12h6",
  tight: "M4 9h16M4 12h16M4 15h16",
  loose: "M4 5h16M4 12h16M4 19h16",
  sidebar: "M3 4h18v16H3zM10 4v16",
  "sidebar-collapse": "M3 4h18v16H3zM10 4v16M17 9l-3 3 3 3",
  "collapse-all": "M7 4l5 5 5-5M7 20l5-5 5 5",
  locate:
    "M12 2v4m0 12v4M2 12h4m12 0h4M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  folder: "M2 6a1 1 0 0 1 1-1h6l2 2h10a1 1 0 0 1 1 1v11H2z",
  "folder-open":
    "M2 6a1 1 0 0 1 1-1h5.5l2 2H20a1 1 0 0 1 1 1v2H6.5a1 1 0 0 0-.96.73L3 19V6Zm3.5 5H22l-2.2 7.3a1 1 0 0 1-.96.7H3l2.5-8Z",
  clock: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
  tag: "M12 2H4a2 2 0 0 0-2 2v8l9.3 9.3a2 2 0 0 0 2.8 0l7.2-7.2a2 2 0 0 0 0-2.8L12 2ZM7.5 7.5h.01",
  "book-open":
    "M12 6c-2-1.5-4.8-2-8-2v14c3.2 0 6 .5 8 2m0-14c2-1.5 4.8-2 8-2v14c-3.2 0-6 .5-8 2m0-14v14",
  archive: "M3 4h18v4H3zM5 8v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8M10 12h4",
  hash: "M5 9h14M5 15h14M10 4 8 20M16 4l-2 16",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  copy: "M9 9h11v12H9zM15 6V3H4v12h2",
  cite: "M4 6h6v7l-4 5H4l3-6H4zM14 6h6v7l-4 5h-2l3-6h-3z",
  print: "M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zM17 11h1",
  doc: "M6 3h8l4 4v14H6zM14 3v4h4",
  files:
    "M15 2H9a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V6l-4-4ZM15 2v4h4M5 7v12a2 2 0 0 0 2 2h9",
  check: "m5 12 4 4L19 6",
  chevron: "m9 6 6 6-6 6",
  close: "m6 6 12 12M18 6 6 18",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0m-2 5 6 6",
  menu: "M3 6h18M3 12h18M3 18h18",
  system: "M3 4h18v13H3zM12 17v4m-5 0h10",
  dark: "M20 14A9 9 0 0 1 10 4a9 9 0 1 0 10 10Z",
  light:
    "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 1v2m0 18v2M1 12h2m18 0h2M4 4l2 2m12 12 2 2M4 20l2-2M18 6l2-2",
  "arrow-up": "M12 20V4m-7 7 7-7 7 7",
  arrow: "M3 12h17m-7-7 7 7-7 7",
  star: "M12 2l2.9 6.6L22 10l-5.2 5 .9 7L12 18.4 6.3 22l.9-7L2 10l7.1-1.4z",
  layers: "M2 7l10-5 10 5-10 5zM2 12l10 5 10-5M2 17l10 5 10-5",
  cube: "M12 2l9 5v10l-9 5-9-5V7zM3 7l9 5 9-5m-9 5v10",
  network:
    "M6 6h12M6 8l5 9m7-9-5 9M7 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M22 6a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M15 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  rss: "M4 4a16 16 0 0 1 16 16M4 11a9 9 0 0 1 9 9M6 19a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
} as const;

export type IconName = keyof typeof iconPaths;

const SVG_NS = "http://www.w3.org/2000/svg";

export function createIconSvg(name: IconName, size = 20): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.7");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", iconPaths[name]);
  svg.append(path);
  return svg;
}
