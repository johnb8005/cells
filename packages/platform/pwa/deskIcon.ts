// The Desk icon: a glossy blue desk (a top on two legs) over pale blueprint
// paper. One drawing, laid out for each place it is used: web favicon and
// install icons (scripts/generate-pwa-icons.ts), the Android app icon
// (mobile/scripts/generate-icons.ts) and the logo on the Desk home page.
//
// Everything is drawn on a 1024 canvas; the outer <svg> sets the output size.

export type DeskIconKind =
  // Rounded tile with a margin, for favicons, "any" PWA icons and the home page logo
  | "any"
  // Full bleed square: maskable PWA icons, Apple touch icon, Android legacy icon
  | "full"
  // Android adaptive icon layers
  | "foreground"
  | "background"
  | "monochrome";

export const DESK_ICON_COLORS = {
  paper: "#E6F4FE",
  grid: "#B9DDF8",
  guide: "#8EC5F0",
  top: "#0A6CDF",
  bottom: "#9CCBF8",
  shadow: "#0B4A8F",
} as const;

const C = DESK_ICON_COLORS;

// How much of the canvas the desk may use, so it stays inside each
// platform's safe zone (maskable: 80% circle, adaptive foreground: 66dp of 108dp).
const MARK_SCALE: Record<DeskIconKind, number> = {
  any: 0.84,
  full: 0.82,
  foreground: 0.62,
  background: 0,
  monochrome: 0.62,
};

function defs(prefix: string): string {
  return `<defs>
<linearGradient id="${prefix}desk" gradientUnits="userSpaceOnUse" x1="0" y1="250" x2="0" y2="820">
<stop offset="0" stop-color="${C.top}"/><stop offset="1" stop-color="${C.bottom}"/>
</linearGradient>
<linearGradient id="${prefix}shine" gradientUnits="userSpaceOnUse" x1="0" y1="250" x2="0" y2="520">
<stop offset="0" stop-color="#fff" stop-opacity="0.45"/><stop offset="1" stop-color="#fff" stop-opacity="0"/>
</linearGradient>
<filter id="${prefix}shadow" x="-20%" y="-20%" width="140%" height="150%">
<feDropShadow dx="0" dy="22" stdDeviation="26" flood-color="${C.shadow}" flood-opacity="0.28"/>
</filter>
</defs>`;
}

// Blueprint paper: a fine square grid, one circle and a dashed centre line
function paper(): string {
  const lines: string[] = [];
  for (let i = 64; i < 1024; i += 64) {
    lines.push(`M${i} 0V1024`, `M0 ${i}H1024`);
  }
  return `<rect width="1024" height="1024" fill="${C.paper}"/>
<path d="${lines.join("")}" stroke="${C.grid}" stroke-width="2" opacity="0.6"/>
<circle cx="512" cy="512" r="400" fill="none" stroke="${C.guide}" stroke-width="4" opacity="0.7"/>
<path d="M512 40V984" stroke="${C.guide}" stroke-width="4" stroke-dasharray="18 14" opacity="0.7"/>`;
}

// The desk: one thick rounded stroke, top bar on two legs
const DESK_PATH = "M262 750V330H762V750";

function desk(prefix: string, scale: number, mono: boolean): string {
  const transform = `translate(512 540) scale(${scale}) translate(-512 -540)`;
  if (mono) {
    return `<g transform="${transform}"><path d="${DESK_PATH}" fill="none" stroke="#000" stroke-width="128" stroke-linecap="round" stroke-linejoin="round"/></g>`;
  }
  return `<g transform="${transform}">
<path d="${DESK_PATH}" fill="none" stroke="url(#${prefix}desk)" stroke-width="128" stroke-linecap="round" stroke-linejoin="round" filter="url(#${prefix}shadow)"/>
<path d="M262 330H762" fill="none" stroke="url(#${prefix}shine)" stroke-width="56" stroke-linecap="round" transform="translate(0 -22)"/>
</g>`;
}

// The icon's SVG markup. `size` is the output size in pixels; `idPrefix`
// keeps gradient ids unique when several icons are inlined on one page.
export function deskIconSvg(
  kind: DeskIconKind,
  size = 512,
  idPrefix = "deskicon-",
): string {
  const scale = MARK_SCALE[kind];
  let body: string;
  if (kind === "background") {
    body = paper();
  } else if (kind === "foreground") {
    body = desk(idPrefix, scale, false);
  } else if (kind === "monochrome") {
    body = desk(idPrefix, scale, true);
  } else if (kind === "full") {
    body = `${paper()}${desk(idPrefix, scale, false)}`;
  } else {
    body = `<clipPath id="${idPrefix}tile"><rect x="32" y="32" width="960" height="960" rx="224"/></clipPath>
<g clip-path="url(#${idPrefix}tile)">${paper()}</g>
${desk(idPrefix, scale, false)}`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 1024 1024">
${defs(idPrefix)}
${body}
</svg>
`;
}
