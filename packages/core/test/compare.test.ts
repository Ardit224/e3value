import { describe, it, expect } from "vitest";
import { fixtureIds, loadFixture } from "./fixtures.js";
import { compareModels, nameSimilarity, normalizeName } from "../src/compare/compare.js";
import type { E3Model } from "../src/schema/model.js";

/** Vergibt alle IDs neu (wie ein LLM, das eigene IDs wählt) und kehrt die Reihenfolgen um. */
function reId(m: E3Model): E3Model {
  let s = JSON.stringify(m);
  const ids = new Set<string>();
  for (const x of [...m.actors, ...m.activities, ...m.valueObjects, ...m.interfaces, ...m.exchanges, ...(m.scenario?.nodes ?? [])])
    ids.add(x.id);
  for (const i of m.interfaces) for (const p of i.ports) ids.add(p.id);
  [...ids].sort((a, b) => b.length - a.length).forEach((id, n) => {
    s = s.split(`"${id}"`).join(`"X${n}"`);
  });
  const r = JSON.parse(s) as E3Model;
  r.actors.reverse();
  r.exchanges.reverse();
  r.valueObjects.reverse();
  return r;
}

describe("Namensabgleich", () => {
  it("normalisiert Umlaute, Satzzeichen und Artikel", () => {
    expect(normalizeName("Die Bäckerei-Kunden")).toBe("baeckerei kunden");
  });
  it("Ähnlichkeit", () => {
    expect(nameSimilarity("Effizienzberater", "Effizienz-Berater")).toBe(1);
    expect(nameSimilarity("Daten", "Daten (Fahrzeug)")).toBeGreaterThanOrEqual(0.8);
    expect(nameSimilarity("Geld", "Bezahlung")).toBeLessThan(0.5);
    expect(nameSimilarity("Geld", "Bezahlung", [["Geld", "Bezahlung"]])).toBeGreaterThan(0.9);
  });
});

describe("Modellvergleich", () => {
  it.each(fixtureIds())("%s: Vergleich mit sich selbst (neue IDs) ist perfekt", (id) => {
    const m = loadFixture(id);
    const r = compareModels(m, reId(m));
    for (const [cat, c] of Object.entries(r.categories)) {
      expect({ cat, p: c.precision, r: c.recall }).toEqual({ cat, p: 1, r: 1 });
    }
    expect(r.renames).toEqual([]);
    expect(r.coreComplete).toBe(true);
  });

  it("Umbenennung wird zugeordnet und als Benennung gemeldet", () => {
    const e = loadFixture("logistik");
    const a = structuredClone(e);
    a.actors.find((x) => x.name === "Effizienzberater")!.name = "Effizienz-Berater GmbH";
    const r = compareModels(e, a);
    expect(r.categories.actors.recall).toBe(1);
    expect(r.renames).toEqual([expect.objectContaining({ category: "actors", expected: "Effizienzberater" })]);
  });

  it("fehlender Austausch wird gemeldet, Kern unvollständig", () => {
    const e = loadFixture("logistik");
    const a = structuredClone(e);
    a.exchanges = a.exchanges.filter((x) => x.valueObject !== "vo_beratungshonorar");
    const r = compareModels(e, a);
    expect(r.categories.exchanges.missing).toEqual(["Logistikunternehmen → Effizienzberater: Beratungshonorar"]);
    expect(r.categories.exchanges.precision).toBe(1);
    expect(r.coreComplete).toBe(false);
  });

  it("vertauschte Richtung zählt als fehlend und zusätzlich", () => {
    const e = loadFixture("baeckerei");
    const a = structuredClone(e);
    const x = a.exchanges[0]!;
    [x.from, x.to] = [x.to, x.from];
    const r = compareModels(e, a);
    expect(r.categories.exchanges.missing).toHaveLength(1);
    expect(r.categories.exchanges.extra).toHaveLength(1);
  });

  it("Art-Abweichung (Akteur statt Marktsegment)", () => {
    const e = loadFixture("logistik");
    const a = structuredClone(e);
    a.actors.find((x) => x.kind === "marketSegment")!.kind = "actor";
    const r = compareModels(e, a);
    expect(r.kindMismatches).toEqual([{ expected: "Logistikunternehmen", expectedKind: "marketSegment", actualKind: "actor" }]);
    expect(r.categories.actors.recall).toBe(1);
  });

  it("zusätzlicher Akteur senkt die Precision", () => {
    const e = loadFixture("baeckerei");
    const a = structuredClone(e);
    a.actors.push({ id: "a_neu", name: "Lieferdienst", kind: "actor" });
    const r = compareModels(e, a);
    expect(r.categories.actors.extra).toEqual(["Lieferdienst"]);
    expect(r.categories.actors.precision).toBeLessThan(1);
  });

  it("fehlendes Szenario: Recall der Szenarioknoten 0", () => {
    const e = loadFixture("logistik");
    const a = structuredClone(e);
    a.scenario = null;
    const r = compareModels(e, a);
    expect(r.categories.scenarioNodes.recall).toBe(0);
    expect(r.categories.scenarioNodes.missing).toHaveLength(6);
  });

  it("Varianten derselben Aufgabe unterscheiden sich messbar (Mensa a/b)", () => {
    const r = compareModels(loadFixture("mensa_a"), loadFixture("mensa_b"));
    expect(r.categories.actors.recall).toBe(1);
    const all = Object.values(r.categories);
    expect(all.some((c) => c.recall < 1 || c.precision < 1) || r.renames.length > 0).toBe(true);
  });
});
