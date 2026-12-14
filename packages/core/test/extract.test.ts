import { describe, it, expect } from "vitest";
import { fixtureIds, loadFixture, fixtureText } from "./fixtures.js";
import { modelToExtraction } from "../src/extract/fromModel.js";
import { normalizeExtraction } from "../src/extract/normalize.js";
import { Extraction, extractionJsonSchema } from "../src/extract/schema.js";
import { validateModel } from "../src/validate/validate.js";
import { compareModels } from "../src/compare/compare.js";
import { bundlingOf } from "../src/tables/tables.js";
import { ModelIndex } from "../src/model/modelIndex.js";
import { E3Model } from "../src/schema/model.js";

const codes = (m: E3Model) => validateModel(m).diagnostics.map((d) => d.code).sort();
const bundles = (m: E3Model) => {
  const ix = new ModelIndex(m);
  return m.interfaces
    .flatMap((i) => bundlingOf(ix, i).filter((b) => b.sources.includes("struktur")).map((b) => `${ix.actorOf(i.owner)}:${b.kind}`))
    .sort();
};

describe("Normalisierer: Round-Trip über alle Musterlösungen", () => {
  it.each(fixtureIds())("%s", (id) => {
    const m = loadFixture(id);
    const ex = Extraction.parse(modelToExtraction(m));
    const { model: back, issues } = normalizeExtraction(ex, { id, text: fixtureText(id) ?? undefined });
    expect(issues).toEqual([]);
    expect(() => E3Model.parse(back)).not.toThrow();
    const c = compareModels(m, back);
    for (const [cat, r] of Object.entries(c.categories)) expect({ cat, p: r.precision, r: r.recall }).toEqual({ cat, p: 1, r: 1 });
    expect(codes(back)).toEqual(codes(m));
    expect(bundles(back)).toEqual(bundles(m));
    expect(back.interfaces.length).toBe(m.interfaces.length);
    expect(back.portLinks.length).toBe(m.portLinks.length);
  });
});

describe("Normalisierer: Fehlerfälle", () => {
  const base = () => modelToExtraction(loadFixture("baeckerei"));
  it("unbekannter Akteur im Angebot", () => {
    const ex = base();
    ex.offers[0]!.a.actor = "a_niemand";
    const r = normalizeExtraction(ex);
    expect(r.issues.map((i) => i.code)).toContain("EXTRACTION_REF");
    expect(r.model.exchanges.length).toBeLessThan(loadFixture("baeckerei").exchanges.length);
  });
  it("Aktivität gehört nicht zum Akteur", () => {
    const ex = base();
    ex.offers[0]!.a.activity = ex.offers[0]!.b.activity;
    expect(normalizeExtraction(ex).issues[0]!.message).toMatch(/gehört nicht zu/);
  });
  it("einseitiges Angebot wird gemeldet und von der Validierung als nicht reziprok erkannt", () => {
    const ex = base();
    ex.offers[0]!.flows = ex.offers[0]!.flows.map((f) => ({ ...f, from: "a" as const }));
    const r = normalizeExtraction(ex);
    expect(r.issues.map((i) => i.code)).toContain("EXTRACTION_OFFER");
    expect(validateModel(r.model).errors.map((d) => d.code)).toContain("INTERFACE_NOT_RECIPROCAL");
  });
  it("unbekannte Pfad-Referenz", () => {
    const ex = base();
    ex.scenario!.edges.push({ from: "o99:a", to: "s1" });
    expect(normalizeExtraction(ex).issues.map((i) => i.message).join()).toMatch(/o99:a/);
  });
  it("doppelte IDs", () => {
    const ex = base();
    ex.valueObjects.push({ ...ex.valueObjects[0]! });
    expect(normalizeExtraction(ex).issues.map((i) => i.code)).toContain("EXTRACTION_DUPLICATE");
  });
  it("Zitat wird zur Textstelle", () => {
    const ex = base();
    const text = "Die Bäckerei backt Brot.";
    ex.actors[0]!.quote = "Bäckerei";
    const r = normalizeExtraction(ex, { text });
    expect(r.model.actors[0]!.sourceSpan).toEqual({ start: 4, end: 12, text: "Bäckerei" });
  });
});

describe("JSON-Schema für Structured Outputs", () => {
  const s = JSON.stringify(extractionJsonSchema());
  it("alle Objekte mit additionalProperties:false", () => {
    const walk = (n: any): void => {
      if (n && typeof n === "object") {
        if (n.type === "object") expect(n.additionalProperties).toBe(false);
        Object.values(n).forEach(walk);
      }
    };
    walk(extractionJsonSchema());
  });
  it("keine nicht unterstützten Einschränkungen", () => {
    expect(s).not.toMatch(/"minimum"|"maximum"|"minLength"|"maxLength"|"minItems"|"pattern"/);
  });
});
