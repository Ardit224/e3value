/**
 * npm run eval -- [--runs 3] [--only id1,id2] [--effort high] [--model claude-opus-5-5] [--concurrency 3] [--yes]
 *
 * Ohne --yes wird nur die Kostenschätzung ausgegeben (keine API-Aufrufe).
 * Jede Fixture (Musterlösung mit Text, ohne Prompt-Beispiele) wird N-mal extrahiert und mit der Musterlösung verglichen.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compareModels, parseModel, type CompareResult, type E3Model } from "@e3/core";
import {
  buildSystemPrompt,
  extractModel,
  ExtractionError,
  DEFAULT_MODEL,
  EXAMPLE_SIBLINGS,
  PRICES,
  PROMPT_EXAMPLES,
  PROMPT_VERSION,
  userMessage,
  type Effort,
  type Usage,
} from "../apps/server/src/extract.js";

const envFile = "apps/server/.env";
if (existsSync(envFile)) process.loadEnvFile(envFile);

const arg = (name: string, def?: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : def;
};
const runs = Number(arg("runs", "3"));
const effort = arg("effort", "high") as Effort;
const model = arg("model", DEFAULT_MODEL)!;
const concurrency = Number(arg("concurrency", "3"));
const only = arg("only")?.split(",");
const yes = process.argv.includes("--yes");

const FIX = "tests/fixtures";
interface Case {
  id: string;
  text: string;
  variant?: string;
  expected: E3Model;
}
const cases: Case[] = readdirSync(FIX)
  .filter((id) => existsSync(join(FIX, id, "expected.json")) && existsSync(join(FIX, id, "text.txt")))
  .map((id) => ({
    id,
    text: readFileSync(join(FIX, id, "text.txt"), "utf8"),
    expected: parseModel(JSON.parse(readFileSync(join(FIX, id, "expected.json"), "utf8"))),
  }))
  .map((c) => ({ ...c, ...(c.expected.variant ? { variant: c.expected.variant } : {}) }))
  .filter((c) => c.expected.kind === "solution")
  .filter((c) => !PROMPT_EXAMPLES.includes(c.id) && !EXAMPLE_SIBLINGS.includes(c.id))
  .filter((c) => !only || only.includes(c.id))
  .sort((a, b) => a.id.localeCompare(b.id));

// ------------------------------------------------------------------ Kostenschätzung
const price = PRICES[model] ?? PRICES["claude-opus-5-5"]!;
const sysTokens = Math.round(buildSystemPrompt().length / 3);
const userTokens = cases.reduce((s, c) => s + Math.round(userMessage(c.text, c.variant).length / 3), 0) / Math.max(cases.length, 1);
const calls = cases.length * runs;
const repairFactor = 1.3; // Annahme: ~30 % der Läufe brauchen eine Reparaturrunde
const outLow = 4000;
const outHigh = 12000;
const est = (out: number) =>
  (calls * repairFactor * (userTokens * price.in + out * price.out + sysTokens * price.cacheRead) + sysTokens * price.cacheWrite * 2) / 1e6;
console.log(`Prompt ${PROMPT_VERSION}, Modell ${model}, effort ${effort}`);
console.log(`Fixtures: ${cases.length} (ohne Prompt-Beispiele ${[...PROMPT_EXAMPLES, ...EXAMPLE_SIBLINGS].join(", ")}), je ${runs} Läufe = ${calls} Extraktionen`);
console.log(`System-Prompt ≈ ${sysTokens} Tokens (gecacht), Fallbeschreibung ≈ ${Math.round(userTokens)} Tokens`);
console.log(`Geschätzte Kosten: ${est(outLow).toFixed(2)} – ${est(outHigh).toFixed(2)} USD (Ausgabe inkl. Denken ${outLow}–${outHigh} Tokens je Aufruf, ~30 % Reparaturen)`);
if (!yes) {
  console.log("\nKeine API-Aufrufe ausgeführt. Zum Starten: npm run eval -- --yes");
  process.exit(0);
}

// ------------------------------------------------------------------ Läufe
interface RunResult {
  id: string;
  run: number;
  ok: boolean;
  error?: string;
  valid?: boolean;
  repairRounds?: number;
  reviewFlags?: string[];
  compare?: CompareResult;
  usage?: Usage;
  seconds: number;
  model?: E3Model;
}
const jobs = cases.flatMap((c) => Array.from({ length: runs }, (_, r) => ({ c, r })));
const results: RunResult[] = [];
let done = 0;
async function worker() {
  for (;;) {
    const job = jobs.shift();
    if (!job) return;
    const t0 = Date.now();
    try {
      const r = await extractModel(job.c.text, { model, effort, ...(job.c.variant ? { variant: job.c.variant } : {}) });
      results.push({
        id: job.c.id,
        run: job.r,
        ok: true,
        valid: r.validation.valid,
        repairRounds: r.repairRounds,
        reviewFlags: r.model.reviewFlags ?? [],
        compare: compareModels(job.c.expected, r.model),
        usage: r.usage,
        seconds: (Date.now() - t0) / 1000,
        model: r.model,
      });
    } catch (e) {
      results.push({
        id: job.c.id,
        run: job.r,
        ok: false,
        error: e instanceof Error ? e.message : String(e),
        ...(e instanceof ExtractionError ? { usage: e.usage } : {}),
        seconds: (Date.now() - t0) / 1000,
      });
    }
    done++;
    const last = results.at(-1)!;
    console.log(
      `[${done}/${calls}] ${last.id} #${last.run + 1}: ${last.ok ? (last.valid ? "gültig" : "UNGÜLTIG") : "FEHLER " + last.error} ` +
        `${last.compare ? `Kern ${last.compare.coreComplete ? "vollständig" : "unvollständig"}` : ""} ${last.seconds.toFixed(0)} s`,
    );
  }
}
await Promise.all(Array.from({ length: concurrency }, worker));

// ------------------------------------------------------------------ Auswertung
const cats = ["actors", "activities", "valueObjects", "exchanges", "scenarioNodes"] as const;
const pct = (x: number) => `${(x * 100).toFixed(0)} %`;
const mean = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0);
const okRuns = results.filter((r) => r.ok);
const totalCost = results.reduce((s, r) => s + (r.usage?.costUsd ?? 0), 0);

console.log("\nJe Fixture (Anteil der Läufe):");
console.log("Fixture".padEnd(20), "gültig".padStart(7), "Kern ok".padStart(8), "R Akteure".padStart(10), "R Austausch".padStart(12), "P Austausch".padStart(12), "R Szenario".padStart(11), "Rep.".padStart(5));
for (const c of cases) {
  const rs = results.filter((r) => r.id === c.id);
  const ok = rs.filter((r) => r.ok);
  console.log(
    c.id.padEnd(20),
    pct(mean(rs.map((r) => (r.valid ? 1 : 0)))).padStart(7),
    pct(mean(rs.map((r) => (r.compare?.coreComplete ? 1 : 0)))).padStart(8),
    pct(mean(ok.map((r) => r.compare!.categories.actors.recall))).padStart(10),
    pct(mean(ok.map((r) => r.compare!.categories.exchanges.recall))).padStart(12),
    pct(mean(ok.map((r) => r.compare!.categories.exchanges.precision))).padStart(12),
    pct(mean(ok.map((r) => r.compare!.categories.scenarioNodes.recall))).padStart(11),
    mean(ok.map((r) => r.repairRounds ?? 0)).toFixed(1).padStart(5),
  );
}
const summary = {
  runs: results.length,
  apiErrors: results.filter((r) => !r.ok).length,
  validRate: mean(results.map((r) => (r.valid ? 1 : 0))),
  coreCompleteRate: mean(results.map((r) => (r.compare?.coreComplete ? 1 : 0))),
  validAndCoreRate: mean(results.map((r) => (r.valid && r.compare?.coreComplete ? 1 : 0))),
  perCategory: Object.fromEntries(
    cats.map((k) => [
      k,
      {
        precision: mean(okRuns.map((r) => r.compare!.categories[k].precision)),
        recall: mean(okRuns.map((r) => r.compare!.categories[k].recall)),
      },
    ]),
  ),
  meanRepairRounds: mean(okRuns.map((r) => r.repairRounds ?? 0)),
  renamesPerRun: mean(okRuns.map((r) => r.compare!.renames.length)),
  totalCostUsd: totalCost,
  meanSeconds: mean(results.map((r) => r.seconds)),
};
console.log("\nGesamt:");
console.log(`  gültig und Kern (Akteure + Austausche) vollständig: ${pct(summary.validAndCoreRate)} der ${summary.runs} Läufe`);
console.log(`  gültig: ${pct(summary.validRate)}, Kern vollständig: ${pct(summary.coreCompleteRate)}, API-Fehler: ${summary.apiErrors}`);
for (const k of cats) console.log(`  ${k.padEnd(14)} Precision ${pct(summary.perCategory[k]!.precision)}  Recall ${pct(summary.perCategory[k]!.recall)}`);
console.log(`  Reparaturrunden im Mittel: ${summary.meanRepairRounds.toFixed(2)}, Benennungsabweichungen je Lauf: ${summary.renamesPerRun.toFixed(1)}`);
console.log(`  Kosten: ${totalCost.toFixed(2)} USD, Dauer je Extraktion im Mittel ${summary.meanSeconds.toFixed(0)} s`);

mkdirSync("eval-results", { recursive: true });
const file = join("eval-results", `${new Date().toISOString().replace(/[:.]/g, "-")}_${PROMPT_VERSION}.json`);
writeFileSync(file, JSON.stringify({ promptVersion: PROMPT_VERSION, model, effort, runsPerFixture: runs, summary, results }, null, 1));
console.log(`\nDetails: ${file}`);
