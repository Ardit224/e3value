import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseModel, modelToExtraction, compareModels } from "@e3/core";
import { buildChatPrompt, checkChatAnswer, extractJsonFromChat } from "../src/extract.js";

const fixture = (id: string) =>
  parseModel(JSON.parse(readFileSync(new URL(`../../../tests/fixtures/${id}/expected.json`, import.meta.url), "utf8")));
const good = modelToExtraction(fixture("logistik"));

describe("Kopier-Modus", () => {
  it("Chat-Prompt enthält Regeln, Schema, Beispiele und den Text", () => {
    const p = buildChatPrompt("Kunden kaufen Brot.", "(b) Teil b");
    expect(p).toContain("# JSON-Schema der Ausgabe");
    expect(p).toContain('"additionalProperties":false');
    expect(p).toContain("## Beispiel 1");
    expect(p).toContain("<fallbeschreibung>\nKunden kaufen Brot.\n</fallbeschreibung>");
    expect(p).toContain("Teilaufgabe: (b) Teil b");
  });

  it("findet JSON im Codeblock mit Text davor und danach", () => {
    const raw = `Hier ist das Modell:\n\n\`\`\`json\n${JSON.stringify(good, null, 2)}\n\`\`\`\n\nViel Erfolg!`;
    expect(extractJsonFromChat(raw)).toEqual(good);
  });

  it("korrekte Antwort ergibt gültiges Modell ohne Reparatur", () => {
    const r = checkChatAnswer("```json\n" + JSON.stringify(good) + "\n```", "Text");
    expect(r.ok).toBe(true);
    expect(r.repairMessage).toBeUndefined();
    expect(compareModels(fixture("logistik"), r.model!).coreComplete).toBe(true);
  });

  it("fehlerhafte Antwort ergibt Reparaturnachricht für denselben Chat", () => {
    const bad = structuredClone(good);
    bad.offers[0]!.flows = bad.offers[0]!.flows.map((f) => ({ ...f, from: "a" as const }));
    const r = checkChatAnswer(JSON.stringify(bad), "Text");
    expect(r.ok).toBe(false);
    expect(r.model).toBeDefined();
    expect(r.repairMessage).toContain("INTERFACE_NOT_RECIPROCAL");
    expect(r.model!.reviewFlags).toContain("unresolved:INTERFACE_NOT_RECIPROCAL");
  });

  it("Schemafehler (z.B. fehlendes Feld) wird verständlich gemeldet", () => {
    const { bundles, ...rest } = good;
    void bundles;
    const r = checkChatAnswer(JSON.stringify(rest), "Text");
    expect(r.ok).toBe(false);
    expect(r.problems.join()).toContain("[SCHEMA] bundles");
    expect(r.repairMessage).toBeDefined();
  });

  it("abgeschnittene Antwort", () => {
    const r = checkChatAnswer("```json\n" + JSON.stringify(good).slice(0, 300), "Text");
    expect(r.ok).toBe(false);
    expect(r.problems[0]).toMatch(/unvollständig|kein JSON/);
  });
});
