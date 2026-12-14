import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parseModel, modelToExtraction, compareModels } from "@e3/core";
import { extractModel, buildSystemPrompt, PROMPT_EXAMPLES, ExtractionError } from "../src/extract.js";

const fixture = (id: string) =>
  parseModel(JSON.parse(readFileSync(new URL(`../../../tests/fixtures/${id}/expected.json`, import.meta.url), "utf8")));

/** Simulierter Anthropic-Client: liefert der Reihe nach die vorgegebenen Antworten. */
function fakeClient(replies: Array<{ json?: unknown; stop?: string }>) {
  const calls: any[] = [];
  const client = {
    beta: {
      messages: {
        stream(params: any) {
          calls.push(params);
          const r = replies[calls.length - 1] ?? replies.at(-1)!;
          return {
            finalMessage: async () => ({
              model: params.model,
              stop_reason: r.stop ?? "end_turn",
              stop_details: null,
              usage: { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
              content: [{ type: "text", text: JSON.stringify(r.json ?? {}) }],
            }),
          };
        },
      },
    },
  };
  return { client: client as any, calls };
}

describe("Extraktion (simulierter Client)", () => {
  const good = modelToExtraction(fixture("logistik"));

  it("erster Versuch fehlerfrei: keine Reparatur, Modell vollständig", async () => {
    const { client, calls } = fakeClient([{ json: good }]);
    const r = await extractModel("Text", { client });
    expect(r.repairRounds).toBe(0);
    expect(r.validation.valid).toBe(true);
    expect(r.model.reviewFlags).toEqual([]);
    expect(compareModels(fixture("logistik"), r.model).coreComplete).toBe(true);
    // Anfrage: Structured Outputs, Fallbacks, Caching, Aufwand
    const p = calls[0];
    expect(p.model).toBe("claude-opus-5-5");
    expect(p.fallbacks).toBe("default");
    expect(p.betas).toContain("server-side-fallback-2026-07-01");
    expect(p.output_config.format.type).toBe("json_schema");
    expect(p.output_config.effort).toBe("high");
    expect(p.system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(r.usage.costUsd).toBeCloseTo((1000 * 4 + 500 * 20) / 1e6);
  });

  it("Reparatur: fehlerhafte erste Antwort wird mit Diagnosen korrigiert", async () => {
    const bad = structuredClone(good);
    bad.offers[0]!.flows = bad.offers[0]!.flows.map((f) => ({ ...f, from: "a" as const }));
    const { client, calls } = fakeClient([{ json: bad }, { json: good }]);
    const r = await extractModel("Text", { client });
    expect(r.repairRounds).toBe(1);
    expect(r.validation.valid).toBe(true);
    expect(calls[1].messages[0].content).toContain("INTERFACE_NOT_RECIPROCAL");
    expect(calls[1].messages[0].content).toContain("<bisherige_ausgabe>");
    expect(r.usage.inputTokens).toBe(2000);
  });

  it("nach maximal 2 Reparaturen: Prüfmarkierungen statt Endlosschleife", async () => {
    const bad = structuredClone(good);
    bad.offers[0]!.flows = bad.offers[0]!.flows.map((f) => ({ ...f, from: "a" as const }));
    const { client, calls } = fakeClient([{ json: bad }]);
    const r = await extractModel("Text", { client });
    expect(calls).toHaveLength(3);
    expect(r.repairRounds).toBe(2);
    expect(r.model.reviewFlags).toContain("unresolved:INTERFACE_NOT_RECIPROCAL");
  });

  it("Schemaverletzung wird als Reparaturfall behandelt", async () => {
    const { client, calls } = fakeClient([{ json: { foo: 1 } }, { json: good }]);
    const r = await extractModel("Text", { client });
    expect(r.repairRounds).toBe(1);
    expect(calls[1].messages[0].content).toContain("[SCHEMA]");
  });

  it("Ablehnung führt zu einer verständlichen Fehlermeldung mit Kosten", async () => {
    const { client } = fakeClient([{ stop: "refusal" }]);
    await expect(extractModel("Text", { client })).rejects.toBeInstanceOf(ExtractionError);
  });
});

describe("System-Prompt", () => {
  const s = buildSystemPrompt();
  it("enthält die Beispiele und keinen Platzhalter", () => {
    expect(s).not.toContain("{{EXAMPLES}}");
    expect(s.match(/## Beispiel \d/g)).toHaveLength(PROMPT_EXAMPLES.length);
    expect(s).toContain("Kunden kaufen Brot");
  });
  it("Größe im Rahmen (Zeichen)", () => {
    expect(s.length).toBeLessThan(60000);
  });
});
