import { describe, it, expect } from "vitest";
import { fixtureIds, loadFixture } from "./fixtures.js";
import { removeElement, renameElement, setActorKind, topLevelUnit, safeParseModel, validateModel, layoutModel, type E3Model } from "../src/index.js";

/** Keine verwaisten Verweise im Modell. */
function danglingRefs(m: E3Model): string[] {
  const actors = new Set(m.actors.map((a) => a.id));
  const acts = new Set(m.activities.map((a) => a.id));
  const vos = new Set(m.valueObjects.map((v) => v.id));
  const ports = new Set(m.interfaces.flatMap((i) => i.ports.map((p) => p.id)));
  const ifaces = new Set(m.interfaces.map((i) => i.id));
  const nodes = new Set(m.scenario?.nodes.map((n) => n.id) ?? []);
  const bad: string[] = [];
  for (const a of m.activities) if (!actors.has(a.owner) && !acts.has(a.owner)) bad.push(`activity ${a.id}`);
  for (const a of m.actors) for (const x of a.members ?? []) if (!actors.has(x)) bad.push(`member ${x}`);
  for (const i of m.interfaces) {
    if (!actors.has(i.owner) && !acts.has(i.owner)) bad.push(`iface ${i.id}`);
    for (const p of i.ports) if (!vos.has(p.valueObject)) bad.push(`port vo ${p.id}`);
  }
  for (const e of m.exchanges) if (!ports.has(e.from) || !ports.has(e.to) || !vos.has(e.valueObject)) bad.push(`ex ${e.id}`);
  for (const l of m.portLinks) if (!ports.has(l.outer) || !ports.has(l.inner)) bad.push(`link ${l.outer}`);
  for (const n of m.scenario?.nodes ?? []) if (!acts.has(n.owner) && !actors.has(n.owner)) bad.push(`node ${n.id}`);
  for (const e of m.scenario?.edges ?? [])
    for (const x of [e.from, e.to]) if (!nodes.has(x) && !ifaces.has(x)) bad.push(`edge ${x}`);
  return bad;
}

describe("removeElement über alle Fixtures", () => {
  for (const id of fixtureIds()) {
    it(id, () => {
      const m = loadFixture(id);
      const targets = [...m.actors, ...m.activities, ...m.valueObjects, ...m.exchanges].map((x) => x.id);
      for (const t of targets) {
        const r = removeElement(m, t);
        expect(danglingRefs(r), `${t}`).toEqual([]);
        expect(safeParseModel(r).success, `${t}`).toBe(true);
        expect(() => validateModel(r)).not.toThrow();
        expect(r.kind).toBe("edited");
        expect(JSON.stringify(r)).not.toContain(`"id":"${t}"`);
      }
    });
  }
});

describe("Bearbeiten", () => {
  const m = loadFixture("logistik");
  it("Austausch löschen entfernt beide Ports, Rest bleibt", () => {
    const ex = m.exchanges[0]!;
    const r = removeElement(m, ex.id);
    const ports = new Set(r.interfaces.flatMap((i) => i.ports.map((p) => p.id)));
    expect(ports.has(ex.from) || ports.has(ex.to)).toBe(false);
    expect(r.exchanges).toHaveLength(m.exchanges.length - 1);
    expect(r.actors).toHaveLength(m.actors.length);
  });
  it("Akteur löschen entfernt seine Aktivitäten und Gegen-Ports", () => {
    const a = m.actors.find((x) => x.name === "Effizienzberater")!;
    const r = removeElement(m, a.id);
    expect(r.actors.some((x) => x.id === a.id)).toBe(false);
    expect(r.activities.some((x) => x.owner === a.id)).toBe(false);
    expect(r.exchanges.length).toBeLessThan(m.exchanges.length);
  });
  it("umbenennen und Art ändern ohne Seiteneffekte", () => {
    const a = m.actors[0]!;
    const r = setActorKind(renameElement(m, a.id, "  Spedition "), a.id, "actor");
    expect(r.actors[0]!.name).toBe("Spedition");
    expect(r.actors[0]!.kind).toBe("actor");
    expect(m.actors[0]!.name).not.toBe("Spedition");
    expect(renameElement(m, a.id, "  ")).toBe(m);
  });
  it("topLevelUnit: Aktivität → Akteur → Composite", () => {
    for (const id of fixtureIds()) {
      const f = loadFixture(id);
      const comp = f.actors.find((a) => a.kind === "compositeActor" && a.members?.length);
      if (!comp) continue;
      const member = comp.members![0]!;
      const act = f.activities.find((a) => a.owner === member);
      expect(topLevelUnit(f, member)).toBe(comp.id);
      if (act) expect(topLevelUnit(f, act.id)).toBe(comp.id);
      return;
    }
    throw new Error("keine Fixture mit Composite");
  });
  it("verschobener Akteur bleibt nach Löschen anderswo an seiner Stelle", async () => {
    const { layout } = await layoutModel(m);
    const unit = m.actors[0]!.id;
    const node = layout.nodes[unit]!;
    layout.nodes[unit] = { ...node, x: node.x + 300, y: node.y + 200, pinned: true };
    const r = removeElement(m, m.exchanges.at(-1)!.id);
    const out = await layoutModel(r, { previous: layout });
    const box = out.geometry.boxes.find((b) => b.id === unit)!;
    expect(box.x).toBe(node.x + 300);
    expect(box.y).toBe(node.y + 200);
  });
});
