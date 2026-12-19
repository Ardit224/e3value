import { describe, it, expect } from "vitest";
import { loadFixture } from "./fixtures.js";
import { modelToExtraction } from "../src/extract/fromModel.js";
import { normalizeExtraction } from "../src/extract/normalize.js";
import { layoutModel } from "../src/layout/layout.js";
import { renderSvg, highlightIds, HIGHLIGHT } from "../src/render/svg.js";
import { removeElement, toggleHighlight } from "../src/edit/edit.js";
import { E3Model } from "../src/schema/model.js";

describe("Hervorhebung „neu“", () => {
  const base = loadFixture("geschenkportal");

  it("übernimmt Elemente aus Annahmen, die etwas als neu kennzeichnen", () => {
    const ex = modelToExtraction(base);
    const actor = base.actors[0]!.id;
    const vo = base.valueObjects[0]!.id;
    const offer = ex.offers[0]!.id;
    ex.assumptions = [
      { text: "NEU durch Änderung 1", elementIds: [actor, offer] },
      { text: "Wertobjekt neu durch Änderung 2", elementIds: [vo] },
      { text: "Interpretation ohne Bezug zu Änderungen", elementIds: [base.actors[1]!.id] },
    ];
    const { model } = normalizeExtraction(ex);
    expect(E3Model.safeParse(model).success).toBe(true);
    expect(model.highlights).toContain(actor);
    expect(model.highlights).toContain(vo);
    expect(model.highlights).not.toContain(base.actors[1]!.id);
    // das Angebot wird zu seinen Austauschen
    expect(model.highlights!.some((x) => model.exchanges.some((e) => e.id === x))).toBe(true);
  });

  it("zeichnet markierte Elemente farbig, Wertobjekt färbt seine Austausche", async () => {
    const vo = base.valueObjects[0]!.id;
    const m = toggleHighlight(toggleHighlight(base, base.actors[0]!.id), vo);
    const ids = highlightIds(m);
    for (const e of m.exchanges.filter((x) => x.valueObject === vo)) expect(ids.has(e.id)).toBe(true);
    const { geometry } = await layoutModel(m);
    const svg = renderSvg(geometry, { highlight: ids });
    expect(svg).toContain(`stroke="${HIGHLIGHT}"`);
    expect(svg).toContain(`fill="${HIGHLIGHT}"`);
    expect(renderSvg(geometry)).not.toContain(HIGHLIGHT);
    // ausschalten und Löschen räumen auf
    expect(toggleHighlight(m, vo).highlights).not.toContain(vo);
    expect(removeElement(m, base.actors[0]!.id).highlights).not.toContain(base.actors[0]!.id);
  });
});
