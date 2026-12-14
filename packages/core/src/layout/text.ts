/**
 * Textmessung. Im Browser kann ein Canvas-basierter Messer übergeben werden; in Node (Tests, Server)
 * wird eine Tabelle mit Arial-Breiten (Einheiten pro 1000 em) verwendet.
 */
export interface TextMeasurer {
  width(text: string, sizePx: number, bold: boolean): number;
}

const REG: Record<string, number> = {};
const BOLD: Record<string, number> = {};
function def(t: Record<string, number>, chars: string, w: number) {
  for (const c of chars) t[c] = w;
}
// Arial regular
def(REG, " ft.,:;!I[]/ijl'", 278);
def(REG, "ijl", 222);
def(REG, "'", 191);
def(REG, "r-()³", 333);
def(REG, "ckszvxyJ", 500);
def(REG, "abdeghnopqu0123456789äöü?_", 556);
def(REG, "LF", 556);
def(REG, "TZF", 611);
def(REG, "ß", 611);
def(REG, "ABEKPSVXYÄ&", 667);
def(REG, "CDHNRUwÜ", 722);
def(REG, "GOQÖ", 778);
def(REG, "mM", 833);
def(REG, "%", 889);
def(REG, "W", 944);
def(REG, '"', 355);
def(REG, "+", 584);
// Arial bold
def(BOLD, " .,:;!I[]/'", 278);
def(BOLD, "ijl", 278);
def(BOLD, "ft()-³", 333);
def(BOLD, "r", 389);
def(BOLD, "z", 500);
def(BOLD, "acesvxyJäß0123456789?_", 556);
def(BOLD, "bdghnopquöü", 611);
def(BOLD, "LFTZ", 611);
def(BOLD, "EPSVXY&", 667);
def(BOLD, "ABCDHKNRUwÄÜ", 722);
def(BOLD, "GOQÖ", 778);
def(BOLD, "mM", 833);
def(BOLD, "W", 944);

export const arialMeasurer: TextMeasurer = {
  width(text, sizePx, bold) {
    const t = bold ? BOLD : REG;
    let u = 0;
    for (const c of text) u += t[c] ?? (bold ? 611 : 556);
    return (u / 1000) * sizePx;
  },
};

/** Bricht Text an Leerzeichen/Bindestrichen um; ab maxLines wird mit „…“ gekürzt. */
export function wrapText(
  m: TextMeasurer,
  text: string,
  maxWidth: number,
  sizePx: number,
  bold: boolean,
  maxLines = 3,
): { lines: string[]; truncated: boolean } {
  const words = text.split(/(?<=[\s-])/).map((w) => w);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur + w;
    if (cur && m.width(next.trimEnd(), sizePx, bold) > maxWidth) {
      lines.push(cur.trimEnd());
      cur = w.trimStart();
    } else cur = next;
  }
  if (cur.trim()) lines.push(cur.trimEnd());
  if (lines.length <= maxLines) return { lines, truncated: false };
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1]!;
  while (last.length > 1 && m.width(last + "…", sizePx, bold) > maxWidth) last = last.slice(0, -1);
  kept[maxLines - 1] = last.trimEnd() + "…";
  return { lines: kept, truncated: true };
}
