import type { Geometry, Point, PortGeom, ScenarioNodeGeom, TextBlock } from "../layout/geometry.js";

/** Farben laut NOTATION.md §7 und ENTSCHEIDUNGEN.md F8. */
export const COLORS = {
  actor: "#f2f2f2",
  activity: "#ffffff",
  composite: "#eaf2fb",
  iface: "#f4a6b4",
  stimulus: "#c0203c",
  line: "#000000",
};
const FONT = "Arial, Helvetica, sans-serif";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (x: number) => (Math.round(x * 10) / 10).toString();
const pts = (ps: Point[]) => ps.map((p) => `${n(p.x)},${n(p.y)}`).join(" ");

function text(t: TextBlock, cls: string, labelId?: string): string {
  const tspans = t.lines
    .map((l, i) => `<tspan x="${n(t.x)}" y="${n(t.y + i * t.lineHeight)}">${esc(l)}</tspan>`)
    .join("");
  const title = t.full ? `<title>${esc(t.full)}</title>` : "";
  const lid = labelId ? ` data-label="${esc(labelId)}"` : "";
  return `<text class="${cls}"${lid} font-family="${FONT}" font-size="${t.size}"${t.bold ? ' font-weight="bold"' : ""}${
    t.anchor === "middle" ? ' text-anchor="middle"' : ""
  }>${title}${tspans}</text>`;
}

function triangle(p: PortGeom): string {
  const s = 4.5;
  const { x, y } = p;
  const v: Record<string, Point[]> = {
    E: [{ x: x - s, y: y - s }, { x: x - s, y: y + s }, { x: x + s, y }],
    W: [{ x: x + s, y: y - s }, { x: x + s, y: y + s }, { x: x - s, y }],
    S: [{ x: x - s, y: y - s }, { x: x + s, y: y - s }, { x, y: y + s }],
    N: [{ x: x - s, y: y + s }, { x: x + s, y: y + s }, { x, y: y - s }],
  };
  return `<polygon class="port" data-id="${esc(p.id)}" points="${pts(v[p.pointing]!)}" fill="${COLORS.line}"/>`;
}

function scenarioNode(s: ScenarioNodeGeom): string {
  const id = `data-id="${esc(s.id)}"`;
  if (s.type === "start")
    return `<circle class="start" ${id} cx="${n(s.x)}" cy="${n(s.y)}" r="9" fill="${COLORS.stimulus}" stroke="#000" stroke-width="1.2"/>`;
  if (s.type === "stop")
    return `<g class="stop" ${id}><circle cx="${n(s.x)}" cy="${n(s.y)}" r="12.5" fill="#fff" stroke="#000" stroke-width="1.2"/><circle cx="${n(
      s.x,
    )}" cy="${n(s.y)}" r="8.5" fill="${COLORS.stimulus}" stroke="#000" stroke-width="1"/></g>`;
  const dot = (p: Point, r = 3) => `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="${r}" fill="#000"/>`;
  const line = (a: Point, b: Point, w = 1.2) =>
    `<line x1="${n(a.x)}" y1="${n(a.y)}" x2="${n(b.x)}" y2="${n(b.y)}" stroke="#000" stroke-width="${w}"/>`;
  const parts: string[] = [];
  if (s.type === "and") {
    const ys = s.leaves.map((l) => l.y);
    const top = Math.min(...ys, s.y) - 7;
    const bot = Math.max(...ys, s.y) + 7;
    parts.push(line({ x: s.x, y: top }, { x: s.x, y: bot }, 2));
    for (const l of s.leaves) parts.push(dot(l));
    parts.push(dot(s.root));
  } else {
    // OR: kleiner Baum – Wurzelpunkt, Verzweigungspunkt, Blätter
    const c = { x: s.x, y: s.y };
    parts.push(line(s.root, c));
    for (const l of s.leaves) parts.push(line(c, l), dot(l));
    parts.push(dot(s.root), dot(c, 1.8));
  }
  return `<g class="${s.type}" ${id}>${parts.join("")}</g>`;
}

/** Erzeugt ein eigenständiges SVG (Ebenen getrennt). */
/** Farbe für hervorgehobene („neue“) Elemente */
export const HIGHLIGHT = "#1d4ed8";

/** färbt Kontur und Beschriftung eines Elements in der Hervorhebungsfarbe */
function mark(el: string, on: boolean, width = 2.5): string {
  if (!on) return el;
  return el.replace(/stroke="#000"/g, `stroke="${HIGHLIGHT}"`).replace(/stroke-width="[\d.]+"/, `stroke-width="${width}"`);
}
function markText(el: string, on: boolean): string {
  if (!on) return el;
  return el.replace("<text ", `<text fill="${HIGHLIGHT}" `).replace(' font-weight="bold"', "").replace("<text ", '<text font-weight="bold" ');
}

/**
 * Hervorgehobene IDs eines Modells für die Zeichnung: die Elemente selbst und alle Austausche,
 * deren Wertobjekt hervorgehoben ist.
 */
export function highlightIds(model: { highlights?: string[]; exchanges: { id: string; valueObject: string }[] }): Set<string> {
  const hl = new Set(model.highlights ?? []);
  for (const e of model.exchanges) if (hl.has(e.valueObject)) hl.add(e.id);
  return hl;
}

export function renderSvg(g: Geometry, opts: { title?: string; highlight?: Set<string> } = {}): string {
  const hl = opts.highlight ?? new Set<string>();
  const b = g.bounds;
  const out: string[] = [];
  out.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(b.x)} ${n(b.y)} ${n(b.w)} ${n(b.h)}" width="${n(b.w)}" height="${n(b.h)}">`,
  );
  if (opts.title) out.push(`<title>${esc(opts.title)}</title>`);
  out.push(`<rect x="${n(b.x)}" y="${n(b.y)}" width="${n(b.w)}" height="${n(b.h)}" fill="#fff"/>`);

  // Akteure, Marktsegmente, Composite Actors, Aktivitäten (Composite zuerst = hinten)
  const order = { compositeActor: 0, marketSegment: 1, actor: 1, activity: 2 } as const;
  const boxes = [...g.boxes].sort((a, c) => order[a.kind] - order[c.kind]);
  out.push(`<g id="actors">`);
  for (const x of boxes) {
    const id = `data-id="${esc(x.id)}"`;
    if (x.kind === "activity") {
      out.push(mark(`<rect class="activity" ${id} x="${n(x.x)}" y="${n(x.y)}" width="${n(x.w)}" height="${n(x.h)}" rx="18" fill="${COLORS.activity}" stroke="#000" stroke-width="1"/>`, hl.has(x.id)));
      continue;
    }
    const fill = x.kind === "compositeActor" ? COLORS.composite : COLORS.actor;
    if (x.kind === "marketSegment")
      for (const d of [16, 8])
        out.push(mark(`<rect x="${n(x.stack === "right" ? x.x + d : x.x - d)}" y="${n(x.y + d)}" width="${n(x.w)}" height="${n(x.h)}" fill="${fill}" stroke="#000" stroke-width="1"/>`, hl.has(x.id)));
    out.push(mark(`<rect class="${x.kind}" ${id} x="${n(x.x)}" y="${n(x.y)}" width="${n(x.w)}" height="${n(x.h)}" fill="${fill}" stroke="#000" stroke-width="1"/>`, hl.has(x.id)));
  }
  out.push(`</g>`);

  // Reihenfolge wie auf den Folien (Ü05 S. 16): Oval – durchgezogene Linie bis zum Pfeil – Pfeil darüber
  out.push(`<g id="interfaces">`);
  for (const o of g.ovals) {
    const r = Math.min(o.w, o.h) / 2;
    out.push(`<rect class="interface" data-id="${esc(o.id)}" x="${n(o.x)}" y="${n(o.y)}" width="${n(o.w)}" height="${n(o.h)}" rx="${n(r)}" fill="${COLORS.iface}" stroke="#000" stroke-width="1.2"/>`);
  }
  out.push(`</g>`);

  out.push(`<g id="exchanges" fill="none" stroke="#000" stroke-width="1">`);
  for (const l of g.portLinks) out.push(`<polyline class="portlink" points="${pts(l.points)}"/>`);
  for (const e of g.exchanges)
    out.push(
      hl.has(e.id)
        ? `<polyline class="exchange" data-route="${esc(e.id)}" points="${pts(e.points)}" stroke="${HIGHLIGHT}" stroke-width="2"/>`
        : `<polyline class="exchange" data-route="${esc(e.id)}" points="${pts(e.points)}"/>`,
    );
  // unsichtbare, breitere Greiffläche zum Verschieben der Linien in der Oberfläche (beim PDF-Export entfernt)
  for (const e of g.exchanges)
    out.push(`<polyline class="exchange-hit" data-route="${esc(e.id)}" points="${pts(e.points)}" stroke-opacity="0" stroke-width="9"/>`);
  out.push(`</g>`);

  out.push(`<g id="ports">`);
  for (const p of g.ports) out.push(triangle(p));
  out.push(`</g>`);

  // Szenario: Pfade (gepunktet), Verbindungspunkte, Stimuli, Operatoren
  out.push(`<g id="scenario">`);
  for (const e of g.scenarioEdges)
    out.push(`<polyline class="path" points="${pts(e.points)}" fill="none" stroke="#000" stroke-width="2" stroke-dasharray="2 3"/>`);
  for (const o of g.ovals)
    // jedes Oval hat seinen Verbindungspunkt, auch ohne angeschlossenen Pfad (Ü05 S. 16)
    if (o.dot) out.push(`<circle class="connect" cx="${n(o.dot.x)}" cy="${n(o.dot.y)}" r="3" fill="#000"/>`);
  for (const s of g.scenarioNodes) out.push(mark(scenarioNode(s), hl.has(s.id), 2));
  out.push(`</g>`);

  // Beschriftungen
  out.push(`<g id="labels">`);
  for (const x of boxes) out.push(markText(text(x.label, x.kind === "activity" ? "label-activity" : "label-actor", x.id), hl.has(x.id)));
  for (const e of g.exchanges) {
    // weißer Hof als eigenes Element darunter (paint-order wird von PDF-Konvertern nicht unterstützt)
    out.push(text(e.label, "label-halo", e.id).replace("<text ", `<text fill="#fff" stroke="#fff" stroke-width="3" stroke-linejoin="round" `));
    out.push(markText(text(e.label, "label-exchange", e.id), hl.has(e.id)));
  }
  out.push(`</g>`);
  out.push(`</svg>`);
  return out.join("\n");
}
