import type { E3Model } from "../schema/model.js";
import type { E3Layout } from "../schema/layout.js";
import type { LayoutResult } from "./layout.js";
import { topLevelUnit } from "../edit/edit.js";

/**
 * „Angleichen“: verschiebt die obersten Kästen (Akteure/Marktsegmente/Composites) nur senkrecht so, dass
 * möglichst viele Austauschlinien gerade verlaufen. Ausgehend vom Kasten mit den meisten Austauschen wird
 * jeder Partner so ausgerichtet, dass seine Pfeile auf Höhe der Pfeile des schon ausgerichteten Partners liegen.
 * Würde ein Kasten dabei einen anderen überdecken, wird die nächste freie Höhe genommen.
 * Ergebnis: neues Layout, in dem alle obersten Kästen fixiert sind (die Semantik bleibt unberührt).
 */
export function straightenLayout(model: E3Model, current: LayoutResult, gap = 18): E3Layout {
  const { geometry, layout } = current;
  const portY = new Map(geometry.ports.map((p) => [p.id, p.y]));
  const ovalOwner = new Map(geometry.ovals.map((o) => [o.id, o.owner]));
  const portUnit = new Map<string, string>();
  for (const p of geometry.ports) {
    const owner = ovalOwner.get(p.ifaceId);
    const u = owner ? topLevelUnit(model, owner) : undefined;
    if (u) portUnit.set(p.id, u);
  }

  // Einheiten mit ihrer belegten Fläche (inkl. Marktsegment-Stapel)
  const units = geometry.boxes.filter((b) => b.kind !== "activity" && topLevelUnit(model, b.id) === b.id);
  const rect = new Map(
    units.map((b) => {
      const d = b.kind === "marketSegment" ? 16 : 0;
      const right = b.stack === "right";
      return [b.id, { x: b.x - (right ? 0 : d), y: b.y, w: b.w + d, h: b.h + d }];
    }),
  );

  // Paare verbundener Einheiten mit den Höhenunterschieden ihrer Pfeile (y in u minus y in v)
  const pairs = new Map<string, Map<string, number[]>>();
  const add = (u: string, v: string, dy: number) => {
    if (!pairs.has(u)) pairs.set(u, new Map());
    const m = pairs.get(u)!;
    m.set(v, [...(m.get(v) ?? []), dy]);
  };
  for (const e of model.exchanges) {
    const u = portUnit.get(e.from);
    const v = portUnit.get(e.to);
    const yu = portY.get(e.from);
    const yv = portY.get(e.to);
    if (!u || !v || u === v || yu === undefined || yv === undefined) continue;
    add(u, v, yu - yv);
    add(v, u, yv - yu);
  }
  const degree = (u: string) => [...(pairs.get(u)?.values() ?? [])].reduce((s, l) => s + l.length, 0);

  const shift = new Map<string, number>();
  const overlaps = (u: string, dy: number) => {
    const a = rect.get(u)!;
    for (const [v, s] of shift) {
      if (v === u) continue;
      const b = rect.get(v)!;
      const ay = a.y + dy;
      const by = b.y + s;
      if (a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && ay < by + b.h + gap && by < ay + a.h + gap) return true;
    }
    return false;
  };
  const place = (u: string, wanted: number) => {
    // gewünschte Höhe, sonst die ursprüngliche, sonst die nächste freie Höhe unterhalb bzw. oberhalb
    const cands = [wanted, 0];
    for (let k = 1; k <= 80; k++) cands.push(wanted + k * 10, wanted - k * 10);
    shift.set(u, cands.find((dy) => !overlaps(u, dy)) ?? 0);
  };

  const order = [...rect.keys()].sort((a, b) => degree(b) - degree(a));
  for (const root of order) {
    if (shift.has(root)) continue;
    place(root, 0);
    const queue = [root];
    while (queue.length) {
      const u = queue.shift()!;
      const nb = [...(pairs.get(u)?.entries() ?? [])].sort((a, b) => b[1].length - a[1].length);
      for (const [v, dys] of nb) {
        if (shift.has(v)) continue;
        // Median der Unterschiede: bei mehreren Linien zwischen denselben Kästen werden die meisten gerade
        const sorted = [...dys].sort((a, b) => a - b);
        const med = sorted[Math.floor((sorted.length - 1) / 2)]!;
        place(v, shift.get(u)! + med);
        queue.push(v);
      }
    }
  }

  const nodes: E3Layout["nodes"] = { ...layout.nodes };
  for (const b of units) {
    const n = layout.nodes[b.id];
    if (n) nodes[b.id] = { ...n, y: n.y + (shift.get(b.id) ?? 0), pinned: true };
  }
  // manuelle Linienversätze passen nicht mehr zum neuen Verlauf; Beschriftungsversätze bleiben
  const edges: E3Layout["edges"] = Object.fromEntries(Object.entries(layout.edges).map(([k, e]) => [k, { bendPoints: e.bendPoints }]));
  return { ...layout, nodes, edges };
}
