import { describe, it, expect } from "vitest";
import { fixtureIds, rawFixture, fixtureText } from "./fixtures.js";
import { safeParseModel } from "../src/schema/model.js";
import { E3Layout } from "../src/schema/layout.js";

describe("Schema E3Model", () => {
  const ids = fixtureIds();
  it("findet alle 29 Fixtures", () => {
    expect(ids).toHaveLength(29);
  });
  it.each(ids)("Fixture %s parst", (id) => {
    const r = safeParseModel(rawFixture(id));
    if (!r.success) throw new Error(JSON.stringify(r.error.issues, null, 2));
    expect(r.data.id).toBe(id);
  });
  it.each(ids)("Fixture %s: Text vorhanden außer bei diagram-only", (id) => {
    const r = safeParseModel(rawFixture(id));
    expect(r.success).toBe(true);
    if (r.success && r.data.kind !== "diagram-only") expect(fixtureText(id)).toBeTruthy();
  });
  it("lehnt unbekannte Felder ab (Tippfehler-Schutz)", () => {
    const raw = structuredClone(rawFixture("baeckerei")) as any;
    raw.actors[0].nmae = "x";
    expect(safeParseModel(raw).success).toBe(false);
  });
  it("lehnt falsche Portrichtung ab", () => {
    const raw = structuredClone(rawFixture("baeckerei")) as any;
    raw.interfaces[0].ports[0].direction = "rein";
    expect(safeParseModel(raw).success).toBe(false);
  });
});

describe("Schema E3Layout", () => {
  it("setzt Defaults", () => {
    const l = E3Layout.parse({ nodes: { a: { x: 1, y: 2, w: 3, h: 4 } } });
    expect(l.nodes.a?.pinned).toBe(false);
    expect(l.edges).toEqual({});
  });
});
