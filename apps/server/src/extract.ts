import Anthropic from "@anthropic-ai/sdk";
import { readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Extraction,
  extractionJsonSchema,
  modelToExtraction,
  normalizeExtraction,
  parseModel,
  validateModel,
  type E3Model,
  type NormalizeIssue,
  type ValidationResult,
} from "@e3/core";

/**
 * Stufe 1 der Pipeline: Fallbeschreibung → Extraktion (LLM, Structured Outputs) → Normalisierer → Validierung.
 * Bei Fehlern: Repair-Loop (zustandslos: Text + bisheriges JSON + Diagnosen), höchstens maxRepairRounds Runden.
 * Der API-Schlüssel wird nur hier im Backend verwendet (Umgebungsvariable oder `ant auth login`).
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
export const PROMPT_VERSION = "extract-v1";
/** Musterlösungen, die im Prompt als Beispiel dienen (werden in der Evaluation ausgelassen). */
export const PROMPT_EXAMPLES = ["baeckerei", "geschenkportal", "office_ki_b"];
/** Fixtures, die denselben Text wie ein Beispiel haben – ebenfalls aus der Evaluation ausschließen. */
export const EXAMPLE_SIBLINGS = ["office_ki_a"];

export const DEFAULT_MODEL = process.env.E3_MODEL ?? "claude-opus-5-5";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** Preise in USD pro Million Tokens (Stand der Doku 2026-11; bei Modellwechsel anpassen). */
export const PRICES: Record<string, { in: number; out: number; cacheRead: number; cacheWrite: number }> = {
  "claude-opus-5-5": { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
};

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export interface ExtractOptions {
  model?: string;
  effort?: Effort;
  maxRepairRounds?: number;
  /** Teilaufgabe/Variante, z.B. „(b) Partnership & Supply-Side Bundling“ */
  variant?: string;
  client?: Anthropic;
  /** Beispiele (Fixture-IDs) für den Prompt */
  examples?: string[];
  log?: (msg: string) => void;
}

export interface Attempt {
  round: number;
  extraction: Extraction | null;
  errors: string[];
  usage: Usage;
}

export interface ExtractResult {
  model: E3Model;
  extraction: Extraction;
  validation: ValidationResult;
  normalizeIssues: NormalizeIssue[];
  /** Anzahl der Reparaturrunden (0 = erster Versuch war fehlerfrei) */
  repairRounds: number;
  attempts: Attempt[];
  usage: Usage;
  servedBy: string;
  promptVersion: string;
}

export class ExtractionError extends Error {
  constructor(
    message: string,
    readonly usage: Usage,
  ) {
    super(message);
  }
}

// ------------------------------------------------------------------ Prompt
const fixtureDir = join(ROOT, "tests/fixtures");
function loadExample(id: string) {
  const model = parseModel(JSON.parse(readFileSync(join(fixtureDir, id, "expected.json"), "utf8")));
  const textPath = join(fixtureDir, id, "text.txt");
  const text = existsSync(textPath) ? readFileSync(textPath, "utf8").trim() : "";
  return { model, text };
}

export function userMessage(text: string, variant?: string): string {
  let s = `<fallbeschreibung>\n${text.trim()}\n</fallbeschreibung>`;
  if (variant) s += `\n\nModelliere ausschließlich diese Teilaufgabe: ${variant}`;
  return s;
}

export function buildSystemPrompt(examples = PROMPT_EXAMPLES): string {
  const tpl = readFileSync(join(ROOT, "prompts", `${PROMPT_VERSION}.md`), "utf8");
  const ex = examples
    .map((id, k) => {
      const { model, text } = loadExample(id);
      const json = JSON.stringify(modelToExtraction(model), null, 1);
      return `## Beispiel ${k + 1}: ${model.title ?? id}\n\n${userMessage(text, model.variant)}\n\nAusgabe:\n\`\`\`json\n${json}\n\`\`\``;
    })
    .join("\n\n");
  const note =
    "(In den Beispielen sind die `quote`-Felder leer und `assumptions` fehlen, weil die Musterlösungen keine Zitate enthalten. In deiner Ausgabe fülle sie.)\n\n";
  return tpl.replace("{{EXAMPLES}}", note + ex);
}

// ------------------------------------------------------------------ API-Aufruf
function usageOf(model: string, u: Anthropic.Beta.BetaUsage | undefined): Usage {
  const p = PRICES[model] ?? PRICES["claude-opus-5-5"]!;
  const inputTokens = u?.input_tokens ?? 0;
  const outputTokens = u?.output_tokens ?? 0;
  const cacheReadTokens = u?.cache_read_input_tokens ?? 0;
  const cacheWriteTokens = u?.cache_creation_input_tokens ?? 0;
  const costUsd =
    (inputTokens * p.in + outputTokens * p.out + cacheReadTokens * p.cacheRead + cacheWriteTokens * p.cacheWrite) / 1e6;
  return { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, costUsd };
}
const addUsage = (a: Usage, b: Usage): Usage => ({
  inputTokens: a.inputTokens + b.inputTokens,
  outputTokens: a.outputTokens + b.outputTokens,
  cacheReadTokens: a.cacheReadTokens + b.cacheReadTokens,
  cacheWriteTokens: a.cacheWriteTokens + b.cacheWriteTokens,
  costUsd: a.costUsd + b.costUsd,
});
const ZERO: Usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, costUsd: 0 };

async function callModel(
  client: Anthropic,
  model: string,
  effort: Effort,
  system: string,
  user: string,
): Promise<{ json: unknown; usage: Usage; servedBy: string }> {
  const stream = client.beta.messages.stream({
    model,
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: user }],
    output_config: { effort, format: { type: "json_schema", schema: extractionJsonSchema() } },
  });
  const msg = await stream.finalMessage();
  const usage = usageOf(model, msg.usage);
  if (msg.stop_reason === "refusal")
    throw new ExtractionError(`Die Anfrage wurde abgelehnt (${msg.stop_details?.category ?? "ohne Kategorie"}).`, usage);
  if (msg.stop_reason === "max_tokens")
    throw new ExtractionError("Die Antwort wurde abgeschnitten (max_tokens erreicht).", usage);
  const text = msg.content
    .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
    .map((b) => b.text)
    .join("");
  try {
    return { json: JSON.parse(text), usage, servedBy: msg.model };
  } catch {
    throw new ExtractionError("Die Antwort war kein gültiges JSON.", usage);
  }
}

// ------------------------------------------------------------------ Diagnosen für die Reparatur
function describeProblems(
  issues: NormalizeIssue[],
  validation: ValidationResult,
  ifaceRefs: Record<string, string[]>,
): string[] {
  const ref = (id: string) => (ifaceRefs[id] ? `${id} (= ${ifaceRefs[id]!.join(", ")})` : id);
  return [
    ...issues.map((i) => `[${i.code}] ${i.message}`),
    ...validation.errors.map((d) => `[${d.code}] ${d.message} Betroffen: ${d.elementIds.map(ref).join(", ") || "–"}`),
  ];
}

function repairMessage(text: string, variant: string | undefined, previous: unknown, problems: string[]): string {
  return [
    userMessage(text, variant),
    "",
    "Eine frühere Ausgabe für diese Fallbeschreibung hat die automatische Prüfung nicht bestanden.",
    "<bisherige_ausgabe>",
    JSON.stringify(previous),
    "</bisherige_ausgabe>",
    "<pruefung>",
    ...problems.map((p) => `- ${p}`),
    "</pruefung>",
    "Liefere das vollständige, korrigierte JSON. Ändere nur, was zur Behebung nötig ist, und halte jede inhaltliche Entscheidung in `assumptions` fest.",
  ].join("\n");
}

// ------------------------------------------------------------------ Hauptfunktion
export async function extractModel(text: string, opts: ExtractOptions = {}): Promise<ExtractResult> {
  const client = opts.client ?? new Anthropic();
  const model = opts.model ?? DEFAULT_MODEL;
  const effort = opts.effort ?? "high";
  const maxRounds = opts.maxRepairRounds ?? 2;
  const system = buildSystemPrompt(opts.examples);
  const log = opts.log ?? (() => {});

  let usage = ZERO;
  const attempts: Attempt[] = [];
  let user = userMessage(text, opts.variant);
  let servedBy = model;
  let last: { extraction: Extraction; model: E3Model; validation: ValidationResult; issues: NormalizeIssue[] } | undefined;

  for (let round = 0; round <= maxRounds; round++) {
    log(round === 0 ? "Extraktion …" : `Reparatur, Runde ${round} …`);
    let res;
    try {
      res = await callModel(client, model, effort, system, user);
    } catch (e) {
      if (e instanceof ExtractionError) throw new ExtractionError(e.message, addUsage(usage, e.usage));
      throw e;
    }
    usage = addUsage(usage, res.usage);
    servedBy = res.servedBy;
    const parsed = Extraction.safeParse(res.json);
    if (!parsed.success) {
      const problems = parsed.error.issues.slice(0, 20).map((i) => `[SCHEMA] ${i.path.join(".")}: ${i.message}`);
      attempts.push({ round, extraction: null, errors: problems, usage: res.usage });
      user = repairMessage(text, opts.variant, res.json, problems);
      continue;
    }
    const { model: e3, issues, ifaceRefs } = normalizeExtraction(parsed.data, { text });
    const validation = validateModel(e3);
    const problems = describeProblems(issues, validation, ifaceRefs);
    attempts.push({ round, extraction: parsed.data, errors: problems, usage: res.usage });
    last = { extraction: parsed.data, model: e3, validation, issues };
    if (problems.length === 0) break;
    user = repairMessage(text, opts.variant, parsed.data, problems);
  }
  if (!last) throw new ExtractionError("Keine schemakonforme Antwort erhalten.", usage);

  const unresolved = [...new Set([...last.issues.map((i) => i.code), ...last.validation.errors.map((d) => d.code)])];
  last.model.reviewFlags = unresolved.map((c) => `unresolved:${c}`);
  return {
    model: last.model,
    extraction: last.extraction,
    validation: last.validation,
    normalizeIssues: last.issues,
    repairRounds: attempts.length - 1,
    attempts,
    usage,
    servedBy,
    promptVersion: PROMPT_VERSION,
  };
}

// ------------------------------------------------------------------ Kopier-Modus (ohne API, über einen Claude.ai-Chat)

/**
 * Ein einziger Text für einen normalen Chat: System-Prompt, JSON-Schema (im Chat gibt es keine Structured Outputs)
 * und die Fallbeschreibung.
 */
export function buildChatPrompt(text: string, variant?: string): string {
  return [
    buildSystemPrompt(),
    "",
    "# JSON-Schema der Ausgabe",
    "",
    "Deine Antwort muss exakt diesem Schema entsprechen (alle Felder angeben, keine zusätzlichen Felder):",
    "```json",
    JSON.stringify(extractionJsonSchema()),
    "```",
    "",
    "# Aufgabe",
    "",
    userMessage(text, variant),
    "",
    "Antworte ausschließlich mit dem JSON-Objekt in einem ```json-Codeblock, ohne weitere Erklärungen.",
  ].join("\n");
}

/** Holt das JSON aus einer eingefügten Chat-Antwort (mit oder ohne Codeblock, mit Text davor/danach). */
export function extractJsonFromChat(raw: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(raw);
  const body = fenced ? fenced[1]! : raw;
  const start = body.indexOf("{");
  const end = body.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("In der eingefügten Antwort wurde kein JSON-Objekt gefunden.");
  try {
    return JSON.parse(body.slice(start, end + 1));
  } catch (e) {
    throw new Error(
      `Das JSON ist unvollständig oder fehlerhaft (${e instanceof Error ? e.message : e}). Wurde die Antwort ganz kopiert? Bei sehr langen Antworten „Weiter“ schreiben und beide Teile einfügen.`,
    );
  }
}

export interface ChatCheckResult {
  ok: boolean;
  model?: E3Model;
  extraction?: Extraction;
  validation?: ValidationResult;
  problems: string[];
  /** Nachricht für denselben Chat, falls Fehler bestehen */
  repairMessage?: string;
}

/** Prüft eine eingefügte Chat-Antwort: JSON → Schema → Normalisierer → Validierung. */
export function checkChatAnswer(raw: string, text: string): ChatCheckResult {
  let json: unknown;
  try {
    json = extractJsonFromChat(raw);
  } catch (e) {
    return { ok: false, problems: [e instanceof Error ? e.message : String(e)] };
  }
  const parsed = Extraction.safeParse(json);
  if (!parsed.success) {
    const problems = parsed.error.issues.slice(0, 20).map((i) => `[SCHEMA] ${i.path.join(".") || "(Wurzel)"}: ${i.message}`);
    return { ok: false, problems, repairMessage: chatRepairMessage(problems) };
  }
  const { model, issues, ifaceRefs } = normalizeExtraction(parsed.data, { text });
  const validation = validateModel(model);
  const problems = describeProblems(issues, validation, ifaceRefs);
  model.kind = "extracted";
  model.reviewFlags = problems.length ? [...new Set([...issues.map((i) => i.code), ...validation.errors.map((d) => d.code)])].map((c) => `unresolved:${c}`) : [];
  return {
    ok: problems.length === 0,
    model,
    extraction: parsed.data,
    validation,
    problems,
    ...(problems.length ? { repairMessage: chatRepairMessage(problems) } : {}),
  };
}

/** Reparaturnachricht für denselben Chat (Kontext und bisherige Antwort sind dort schon vorhanden). */
export function chatRepairMessage(problems: string[]): string {
  return [
    "Deine Ausgabe hat die automatische Prüfung nicht bestanden:",
    ...problems.map((p) => `- ${p}`),
    "",
    "Liefere das vollständige, korrigierte JSON (wieder nur das JSON in einem ```json-Codeblock). Ändere nur, was zur Behebung nötig ist, und halte inhaltliche Entscheidungen in `assumptions` fest.",
  ].join("\n");
}
