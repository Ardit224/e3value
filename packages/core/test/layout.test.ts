import { describe, it, expect, beforeAll } from "vitest";
import { fixtureIds, loadFixture } from "./fixtures.js";
import { layoutModel, type LayoutResult } from "../src/layout/layout.js";
import { straightenLayout } from "../src/layout/straighten.js";
import { wrapText, arialMeasurer } from "../src/layout/text.js";
import { renderSvg } from "../src/render/svg.js";
import { E3Layout } from "../src/schema/layout.js";
import type { Point, Rect } from "../src/layout/geometry.js";

const EPS = 0.6;
const inside = (p: Point, r: Rect, tol = EPS) =>
  p.x >= r.x - tol && p.x <= r.x + r.w + tol && p.y >= r.y - tol && p.y <= r.y + r.h + tol;
const contains = (outer: Rect, inner: Rect) =>
  inner.x >= outer.x - EPS && inner.y >= outer.y - EPS && inner.x + inner.w <= outer.x + outer.w + EPS && inner.y + inner.h <= outer.y + outer.h + EPS;
const axisParallel = (pts: Point[]) =>
  pts.every((p, i) => i === 0 || Math.abs(p.x - pts[i - 1]!.x) < EPS || Math.abs(p.y - pts[i - 1]!.y) < EPS);
const same = (a: Point, b: Point) => Math.abs(a.x - b.x) < EPS && Math.abs(a.y - b.y) < EPS;

const results = new Map<string, LayoutResult>();
beforeAll(async () => {
  for (const id of fixtureIds()) results.set(id, await layoutModel(loadFixture(id)));
});

describe("Layout: Invarianten für alle Fixtures", () => {
  it.each(fixtureIds())("%s", (id) => {
    const m = loadFixture(id);
    const { geometry: g, layout } = results.get(id)!;
    const box = new Map(g.boxes.map((b) => [b.id, b]));
    const oval = new Map(g.ovals.map((o) => [o.id, o]));
    const port = new Map(g.ports.map((p) => [p.id, p]));

    // jedes Element hat Geometrie
    expect(g.boxes.length).toBe(m.actors.length + m.activities.length);
    expect(g.ovals.length).toBe(m.interfaces.length);
    expect(g.ports.length).toBe(m.interfaces.reduce((s, i) => s + i.ports.length, 0));
    expect(g.exchanges.length).toBe(m.exchanges.length);
    expect(g.scenarioNodes.length).toBe(m.scenario?.nodes.length ?? 0);

    // Verschachtelung: Aktivität im Akteur, Mitglied im Composite
    for (const a of m.activities) expect(contains(box.get(a.owner)!, box.get(a.id)!), a.id).toBe(true);
    for (const c of m.actors.filter((x) => x.kind === "compositeActor"))
      for (const mem of c.members ?? []) expect(contains(box.get(c.id)!, box.get(mem)!), mem).toBe(true);

    // Ovale sitzen mittig auf dem Rand ihres Besitzers, Ports liegen im Oval
    for (const i of m.interfaces) {
      const o = oval.get(i.id)!;
      const b = box.get(i.owner)!;
      const cx = o.x + o.w / 2;
      const cy = o.y + o.h / 2;
      const onBorder = { E: Math.abs(cx - (b.x + b.w)), W: Math.abs(cx - b.x), N: Math.abs(cy - b.y), S: Math.abs(cy - (b.y + b.h)) }[o.side];
      expect(onBorder, `${i.id} auf ${o.side}-Rand`).toBeLessThan(EPS);
      for (const p of i.ports) expect(inside(port.get(p.id)!, o), `${p.id} in ${i.id}`).toBe(true);
    }

    // oberste Kästen überlappen nicht
    const tops = m.actors.filter((a) => !m.actors.some((c) => c.members?.includes(a.id))).map((a) => box.get(a.id)!);
    for (let i = 0; i < tops.length; i++)
      for (let j = i + 1; j < tops.length; j++) {
        const a = tops[i]!;
        const b = tops[j]!;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
        expect(overlap, `${a.id} / ${b.id}`).toBe(false);
      }

    // Austauschlinien: orthogonal, von Port zu Port
    for (const e of m.exchanges) {
      const ex = g.exchanges.find((x) => x.id === e.id)!;
      expect(same(ex.points[0]!, port.get(e.from)!), `${e.id} Start`).toBe(true);
      expect(same(ex.points.at(-1)!, port.get(e.to)!), `${e.id} Ende`).toBe(true);
      expect(axisParallel(ex.points), `${e.id} orthogonal`).toBe(true);
      expect(ex.label.lines[0]).toBeTruthy();
    }
    for (const l of g.portLinks) expect(axisParallel(l.points), l.id).toBe(true);

    // Szenarioknoten liegen in ihrer Aktivität
    for (const n of m.scenario?.nodes ?? []) {
      const sn = g.scenarioNodes.find((x) => x.id === n.id)!;
      expect(inside(sn, box.get(n.owner)!, 2), `${n.id} in ${n.owner}`).toBe(true);
    }

    // zweite Datenebene ist schemakonform und vollständig
    expect(() => E3Layout.parse(layout)).not.toThrow();
    for (const i of m.interfaces) expect(layout.interfaces[i.id]).toBeDefined();
  });
});

describe("Layout: Verhalten", () => {
  it("ist deterministisch", async () => {
    const a = await layoutModel(loadFixture("geschenkportal"));
    const b = await layoutModel(loadFixture("geschenkportal"));
    expect(renderSvg(a.geometry)).toBe(renderSvg(b.geometry));
  });

  it("Logistik: Anbieter rechts vom Logistikunternehmen, Ovale zeigen zueinander", () => {
    const { geometry: g, layout } = results.get("logistik")!;
    const x = (id: string) => g.boxes.find((b) => b.id === id)!.x;
    expect(x("a_effizienzberater")).toBeGreaterThan(x("a_logistikunternehmen"));
    expect(x("a_datenbankdienstleister")).toBeGreaterThan(x("a_logistikunternehmen"));
    const m = loadFixture("logistik");
    for (const i of m.interfaces) {
      const owner = i.owner.startsWith("va_") ? m.activities.find((a) => a.id === i.owner)!.owner : i.owner;
      expect(layout.interfaces[i.id]!.side).toBe(owner === "a_logistikunternehmen" ? "E" : "W");
    }
  });

  it("interne Austausche laufen senkrecht zwischen N- und S-Ovalen (UrbanStyle b)", () => {
    const { geometry: g } = results.get("urbanstyle_b")!;
    const sides = new Set(g.ovals.map((o) => o.side));
    expect(sides.has("N") && sides.has("S")).toBe(true);
  });

  it("Ports einer Kette liegen auf einer Linie (portLinks gerade)", () => {
    for (const id of ["logistik", "office_ki_b", "auto_beidseitig", "mcflurry"]) {
      const { geometry: g } = results.get(id)!;
      for (const l of g.portLinks) expect(l.points, `${id} ${l.id}`).toHaveLength(2);
    }
  });

  it("verschobene (pinned) Kästen behalten ihre Position beim Neu-Layout", async () => {
    const m = loadFixture("logistik");
    const first = results.get("logistik")!;
    const prev = structuredClone(first.layout);
    const n = prev.nodes["a_effizienzberater"]!;
    prev.nodes["a_effizienzberater"] = { ...n, x: n.x + 250, y: n.y + 400, pinned: true };
    const again = await layoutModel(m, { previous: prev });
    const b = again.geometry.boxes.find((x) => x.id === "a_effizienzberater")!;
    expect([b.x, b.y]).toEqual([n.x + 250, n.y + 400]);
    expect(again.layout.nodes["a_effizienzberater"]!.pinned).toBe(true);
    // Aktivität wandert mit, Linien enden weiter an den Ports
    const act = again.geometry.boxes.find((x) => x.id === "va_prozesse_optimieren")!;
    expect(act.x).toBeGreaterThan(b.x);
    const port = new Map(again.geometry.ports.map((p) => [p.id, p]));
    for (const e of m.exchanges) {
      const ex = again.geometry.exchanges.find((x) => x.id === e.id)!;
      expect(same(ex.points[0]!, port.get(e.from)!)).toBe(true);
      expect(same(ex.points.at(-1)!, port.get(e.to)!)).toBe(true);
      expect(axisParallel(ex.points)).toBe(true);
    }
    // nicht fixierte Kästen bleiben, wo elk sie hinlegt
    expect(again.geometry.boxes.find((x) => x.id === "a_logistikunternehmen")!.x).toBe(
      first.geometry.boxes.find((x) => x.id === "a_logistikunternehmen")!.x,
    );
  });
});

describe("SVG", () => {
  it("hat getrennte Ebenen und alle Elemente", () => {
    const { geometry: g } = results.get("logistik")!;
    const svg = renderSvg(g, { title: "Logistik" });
    for (const layer of ["actors", "exchanges", "interfaces", "scenario", "labels"]) expect(svg).toContain(`<g id="${layer}"`);
    expect(svg.match(/class="port"/g)).toHaveLength(g.ports.length);
    expect(svg.match(/class="exchange"/g)).toHaveLength(6);
    expect(svg.match(/class="start"/g)).toHaveLength(1);
    expect(svg.match(/class="stop"/g)).toHaveLength(2);
    expect(svg.match(/class="and"/g)).toHaveLength(1);
    expect(svg.match(/class="or"/g)).toHaveLength(2);
    expect(svg).toContain(">Beratungshonorar<");
    expect(svg).toContain('font-weight="bold"');
    // Marktsegment: zwei zusätzliche Rechtecke dahinter
    expect(svg.match(/<rect x=/g)!.length).toBeGreaterThanOrEqual(3);
  });
  it("maskiert Sonderzeichen", async () => {
    const m = loadFixture("baeckerei");
    m.actors[0]!.name = 'A & B <"x">';
    const svg = renderSvg((await layoutModel(m)).geometry);
    expect(svg).toContain("A &amp; B &lt;&quot;x&quot;&gt;");
  });
});

describe("Text", () => {
  it("bricht um und kürzt ab der vierten Zeile", () => {
    const r = wrapText(arialMeasurer, "eins zwei drei vier fünf sechs sieben acht neun zehn", 60, 13, false, 3);
    expect(r.lines).toHaveLength(3);
    expect(r.truncated).toBe(true);
    expect(r.lines[2]!.endsWith("…")).toBe(true);
  });
  it("misst fett breiter als normal", () => {
    expect(arialMeasurer.width("Logistik", 14, true)).toBeGreaterThan(arialMeasurer.width("Logistik", 14, false));
  });
});

describe("Verbindungspunkte (Ü05 S. 16)", () => {
  it("jedes Oval hat genau einen Punkt, auf dem inneren Rand, mittig", async () => {
    for (const id of fixtureIds()) {
      const { geometry } = await layoutModel(loadFixture(id));
      for (const o of geometry.ovals) {
        const d = o.dot!;
        expect(d, `${id}/${o.id}`).toBeDefined();
        const inner = { E: d.x === o.x, W: d.x === o.x + o.w, N: d.y === o.y + o.h, S: d.y === o.y }[o.side];
        expect(inner, `${id}/${o.id} Seite ${o.side}`).toBe(true);
        const mid = o.side === "E" || o.side === "W" ? d.y === o.y + o.h / 2 : d.x === o.x + o.w / 2;
        expect(mid, `${id}/${o.id}`).toBe(true);
      }
      const svg = renderSvg(geometry);
      expect((svg.match(/class="connect"/g) ?? []).length, id).toBe(geometry.ovals.length);
    }
  });
});

describe("Marktsegment-Stapel (Ü05 S. 20)", () => {
  it("liegt auf der von den Austauschen abgewandten Seite", async () => {
    const m = loadFixture("geschenkportal");
    const { geometry } = await layoutModel(m);
    const stack = (name: string) => geometry.boxes.find((b) => b.id === m.actors.find((a) => a.name === name)!.id)!.stack;
    expect(stack("Käufer/Kunden")).toBe("left");
    expect(stack("Spielwarenhändler")).toBe("right");
    expect(stack("Buchhändler")).toBe("right");
    const svg = renderSvg(geometry);
    const bh = geometry.boxes.find((b) => b.stack === "right")!;
    expect(svg).toContain(`x="${Math.round((bh.x + 16) * 10) / 10}"`);
  });
});

describe("verschobene Beschriftungen", () => {
  it("Versatz wird angewendet, bleibt beim Neu-Layout und beim Verschieben des Kastens erhalten", async () => {
    const m = loadFixture("logistik");
    const first = await layoutModel(m);
    const ex = first.geometry.exchanges[0]!;
    const actor = first.geometry.boxes.find((b) => b.kind !== "activity")!;
    const prev = { ...first.layout, labels: { [ex.id]: { dx: 30, dy: -20 }, [actor.id]: { dx: 5, dy: 40 } } };
    const second = await layoutModel(m, { previous: prev });
    const ex2 = second.geometry.exchanges.find((e) => e.id === ex.id)!;
    expect(ex2.label.x).toBe(ex.label.x + 30);
    expect(ex2.label.y).toBe(ex.label.y - 20);
    expect(second.layout.labels).toEqual(prev.labels);
    // Kasten zusätzlich verschieben: Name wandert mit, Versatz bleibt relativ
    const node = second.layout.nodes[actor.id]!;
    const moved = { ...second.layout, nodes: { ...second.layout.nodes, [actor.id]: { ...node, x: node.x + 100, pinned: true } } };
    const third = await layoutModel(m, { previous: moved });
    const a3 = third.geometry.boxes.find((b) => b.id === actor.id)!;
    expect(a3.label.x).toBe(actor.label.x + 100 + 5);
    expect(a3.label.y).toBe(actor.label.y + 40);
    const svg = renderSvg(third.geometry);
    expect(svg).toContain(`data-label="${ex.id}"`);
    expect(E3Layout.safeParse(third.layout).success).toBe(true);
  });
});

describe("verschobene Linienabschnitte", () => {
  it("innerer Abschnitt wird quer versetzt, Enden bleiben an den Pfeilen, Versatz bleibt beim Neu-Layout", async () => {
    for (const id of fixtureIds()) {
      const m = loadFixture(id);
      const first = await layoutModel(m);
      const ex = first.geometry.exchanges.find((e) => e.points.length >= 4);
      if (!ex) continue;
      const seg = 1;
      const a = ex.points[seg]!;
      const b = ex.points[seg + 1]!;
      const vertical = Math.abs(a.x - b.x) < 0.5;
      const prev = { ...first.layout, edges: { ...first.layout.edges, [ex.id]: { bendPoints: [], offsets: [{ seg, d: 25 }], n: ex.points.length } } };
      const second = await layoutModel(m, { previous: prev });
      const ex2 = second.geometry.exchanges.find((e) => e.id === ex.id)!;
      expect(ex2.points[0], id).toEqual(ex.points[0]);
      expect(ex2.points.at(-1), id).toEqual(ex.points.at(-1));
      if (vertical) expect(ex2.points[seg]!.x, id).toBe(a.x + 25);
      else expect(ex2.points[seg]!.y, id).toBe(a.y + 25);
      expect(axisParallel(ex2.points), id).toBe(true);
      expect(second.layout.edges[ex.id]!.offsets, id).toEqual([{ seg, d: 25 }]);
      expect(E3Layout.safeParse(second.layout).success, id).toBe(true);
      // andere Punktzahl (Linie hat sich grundlegend geändert): Versatz wird verworfen
      const stale = { ...first.layout, edges: { ...first.layout.edges, [ex.id]: { bendPoints: [], offsets: [{ seg, d: 25 }], n: 99 } } };
      const third = await layoutModel(m, { previous: stale });
      expect(third.geometry.exchanges.find((e) => e.id === ex.id)!.points, id).toEqual(ex.points);
      return;
    }
    throw new Error("keine Linie mit innerem Abschnitt gefunden");
  });

  it("SVG: Linien von Pfeil zu Pfeil über dem Oval, Pfeile darüber", async () => {
    const { geometry } = await layoutModel(loadFixture("logistik"));
    const svg = renderSvg(geometry);
    const iOval = svg.indexOf('<g id="interfaces">');
    const iLines = svg.indexOf('<g id="exchanges"');
    const iPorts = svg.indexOf('<g id="ports">');
    expect(iOval).toBeLessThan(iLines);
    expect(iLines).toBeLessThan(iPorts);
  });
});

describe("Angleichen", () => {
  const straight = (pts: Point[]) => pts.length <= 4 && new Set(pts.map((p) => Math.round(p.y))).size === 1;
  it("macht Linien gerade, ohne dass sich Kästen überdecken; Kästen bewegen sich nur senkrecht", async () => {
    let before = 0;
    let after = 0;
    for (const id of fixtureIds()) {
      const m = loadFixture(id);
      const r = await layoutModel(m);
      const l = straightenLayout(m, r);
      const r2 = await layoutModel(m, { previous: l });
      before += r.geometry.exchanges.filter((e) => straight(e.points)).length;
      after += r2.geometry.exchanges.filter((e) => straight(e.points)).length;
      const top = r2.geometry.boxes.filter((b) => b.kind !== "activity" && l.nodes[b.id]?.pinned);
      for (const b of top) expect(b.x, `${id}/${b.id}`).toBe(r.geometry.boxes.find((x) => x.id === b.id)!.x);
      for (let i = 0; i < top.length; i++)
        for (let j = i + 1; j < top.length; j++) {
          const a = top[i]!;
          const c = top[j]!;
          const ov = a.x < c.x + c.w && c.x < a.x + a.w && a.y < c.y + c.h && c.y < a.y + a.h;
          expect(ov, `${id}: ${a.id} / ${c.id}`).toBe(false);
        }
      for (const e of r2.geometry.exchanges) expect(axisParallel(e.points), `${id}/${e.id}`).toBe(true);
    }
    expect(after).toBeGreaterThan(before * 3);
  });
});

describe("Szenario an Ovalen oben/unten", () => {
  it("Start-/Endpunkt sitzt senkrecht im Inneren, Pfad gerade, nicht auf dem Oval", async () => {
    let checked = 0;
    for (const id of fixtureIds()) {
      const m = loadFixture(id);
      const { geometry: g } = await layoutModel(m);
      const oval = new Map(g.ovals.map((o) => [o.id, o]));
      const node = new Map(g.scenarioNodes.map((n) => [n.id, n]));
      for (const e of g.scenarioEdges) {
        for (const [oid, nid] of [[e.from ?? "", e.to ?? ""], [e.to ?? "", e.from ?? ""]] as const) {
          const o = oval.get(oid);
          const n = node.get(nid);
          if (!o || !n || (o.side !== "N" && o.side !== "S") || (n.type !== "start" && n.type !== "stop")) continue;
          checked++;
          expect(e.points, `${id}: ${e.id}`).toHaveLength(2);
          expect(e.points[0]!.x, `${id}: ${e.id}`).toBe(e.points[1]!.x);
          for (const ov of g.ovals) {
            const inside = n.x >= ov.x - 8 && n.x <= ov.x + ov.w + 8 && n.y >= ov.y - 8 && n.y <= ov.y + ov.h + 8;
            expect(inside, `${id}: ${n.id} auf ${ov.id}`).toBe(false);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
