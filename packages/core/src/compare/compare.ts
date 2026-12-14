import type { E3Model } from "../schema/model.js";
import { ModelIndex } from "../model/modelIndex.js";

/**
 * Vergleich eines (extrahierten) Modells mit dem erwarteten Modell (ENTSCHEIDUNGEN.md F10).
 * Namen werden tolerant abgeglichen; Abweichungen in der Benennung werden getrennt gemeldet.
 * Austausche werden als Tripel (Geber-Akteur, Nehmer-Akteur, Wertobjekt) verglichen,
 * Szenarioknoten als (Typ, Aktivität).
 */

export type Category = "actors" | "activities" | "valueObjects" | "exchanges" | "scenarioNodes";

export interface CategoryResult {
  expected: number;
  actual: number;
  matched: number;
  precision: number;
  recall: number;
  /** Beschreibungen der fehlenden erwarteten Elemente */
  missing: string[];
  /** Beschreibungen der zusätzlichen Elemente */
  extra: string[];
}

export interface Rename {
  category: Category;
  expected: string;
  actual: string;
  similarity: number;
}

export interface CompareResult {
  categories: Record<Category, CategoryResult>;
  renames: Rename[];
  /** Akteur gefunden, aber andere Art (Akteur/Marktsegment/Composite) */
  kindMismatches: { expected: string; expectedKind: string; actualKind: string }[];
  /** Akteure und Austausche vollständig gefunden (Recall = 1) */
  coreComplete: boolean;
  /** Zuordnung erwartete ID → tatsächliche ID */
  mapping: Record<string, string>;
}

export interface CompareOptions {
  /** Gruppen gleichbedeutender Begriffe, z.B. [["Geld", "Bezahlung", "Zahlung"]] */
  synonyms?: string[][];
  /** Mindestähnlichkeit für eine Zuordnung (0–1), Standard 0.5 */
  threshold?: number;
}

const UMLAUT: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };
const STOP = new Set(["der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einer", "und", "von", "fuer", "the", "a", "an"]);

export function normalizeName(s: string): string {
  return s
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => UMLAUT[c]!)
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w && !STOP.has(w))
    .join(" ");
}

function bigrams(s: string): Map<string, number> {
  const m = new Map<string, number>();
  const t = s.replace(/ /g, "");
  for (let i = 0; i < t.length - 1; i++) {
    const g = t.slice(i, i + 2);
    m.set(g, (m.get(g) ?? 0) + 1);
  }
  return m;
}

function dice(a: string, b: string): number {
  if (a === b) return 1;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  let n = 0;
  for (const [g, c] of A) {
    inter += Math.min(c, B.get(g) ?? 0);
    n += c;
  }
  for (const c of B.values()) n += c;
  return n === 0 ? 0 : (2 * inter) / n;
}

/** Ähnlichkeit 0–1 zweier Namen nach Normalisierung, Synonymen und Wortenthaltensein. */
export function nameSimilarity(a: string, b: string, synonyms: string[][] = []): number {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (na === nb) return 1;
  for (const group of synonyms) {
    const g = group.map(normalizeName);
    if (g.includes(na) && g.includes(nb)) return 0.95;
  }
  const wa = na.split(" ");
  const wb = nb.split(" ");
  const shorter = wa.length <= wb.length ? wa : wb;
  const longer = wa.length <= wb.length ? wb : wa;
  // „Daten“ vs. „Daten (Fahrzeug)“: vollständig enthalten
  const contained = shorter.every((w) => longer.includes(w)) ? 0.8 : 0;
  return Math.max(dice(na, nb), contained);
}

interface Candidate<T> {
  e: T;
  a: T;
  score: number;
}

/** Gierige Zuordnung nach absteigender Ähnlichkeit (1:1). */
function greedyMatch<T>(expected: T[], actual: T[], score: (e: T, a: T) => number, threshold: number): Map<T, T> {
  const cands: Candidate<T>[] = [];
  for (const e of expected)
    for (const a of actual) {
      const s = score(e, a);
      if (s >= threshold) cands.push({ e, a, score: s });
    }
  cands.sort((x, y) => y.score - x.score);
  const res = new Map<T, T>();
  const used = new Set<T>();
  for (const c of cands) {
    if (res.has(c.e) || used.has(c.a)) continue;
    res.set(c.e, c.a);
    used.add(c.a);
  }
  return res;
}

function result(expected: string[], actual: string[], matchedE: Set<string>, matchedA: Set<string>): CategoryResult {
  const matched = matchedE.size;
  return {
    expected: expected.length,
    actual: actual.length,
    matched,
    precision: actual.length === 0 ? (expected.length === 0 ? 1 : 0) : matched / actual.length,
    recall: expected.length === 0 ? 1 : matched / expected.length,
    missing: expected.filter((x) => !matchedE.has(x)),
    extra: actual.filter((x) => !matchedA.has(x)),
  };
}

export function compareModels(expected: E3Model, actual: E3Model, opts: CompareOptions = {}): CompareResult {
  const syn = opts.synonyms ?? [];
  const th = opts.threshold ?? 0.5;
  const ex = new ModelIndex(expected);
  const ac = new ModelIndex(actual);
  const mapping: Record<string, string> = {};
  const renames: Rename[] = [];
  const sim = (a: string, b: string) => nameSimilarity(a, b, syn);
  const noteRename = (category: Category, e: string, a: string) => {
    if (normalizeName(e) !== normalizeName(a)) renames.push({ category, expected: e, actual: a, similarity: round(sim(e, a)) });
  };

  // ---- Akteure
  const actorMatch = greedyMatch(expected.actors, actual.actors, (e, a) => sim(e.name, a.name) + (e.kind === a.kind ? 0.01 : 0), th);
  const kindMismatches: CompareResult["kindMismatches"] = [];
  for (const [e, a] of actorMatch) {
    mapping[e.id] = a.id;
    noteRename("actors", e.name, a.name);
    if (e.kind !== a.kind) kindMismatches.push({ expected: e.name, expectedKind: e.kind, actualKind: a.kind });
  }
  const actors = result(
    expected.actors.map((x) => x.name),
    actual.actors.map((x) => x.name),
    new Set([...actorMatch.keys()].map((x) => x.name)),
    new Set([...actorMatch.values()].map((x) => x.name)),
  );

  // ---- Wertaktivitäten (Name + passender Besitzer)
  const actMatch = greedyMatch(
    expected.activities,
    actual.activities,
    (e, a) => {
      const s = sim(e.name, a.name);
      return mapping[e.owner] === a.owner ? s + 0.2 : s - 0.2;
    },
    th,
  );
  for (const [e, a] of actMatch) {
    mapping[e.id] = a.id;
    noteRename("activities", e.name, a.name);
  }
  const actLabel = (ix: ModelIndex) => (v: { name: string; owner: string }) => `${v.name} (${ix.label(v.owner)})`;
  const activities = result(
    expected.activities.map(actLabel(ex)),
    actual.activities.map(actLabel(ac)),
    new Set([...actMatch.keys()].map(actLabel(ex))),
    new Set([...actMatch.values()].map(actLabel(ac))),
  );

  // ---- Wertobjekte: Name, unterstützt durch gemeinsame Austauschpartner
  const voPartners = (m: E3Model, ix: ModelIndex, map?: Record<string, string>) => {
    const r = new Map<string, Set<string>>();
    for (const e of m.exchanges) {
      const g = ix.effectiveOwners(e.from)[0]?.actor ?? "?";
      const n = ix.effectiveOwners(e.to)[0]?.actor ?? "?";
      const key = map ? `${map[g] ?? "?"}>${map[n] ?? "?"}` : `${g}>${n}`;
      const s = r.get(e.valueObject) ?? new Set<string>();
      s.add(key);
      r.set(e.valueObject, s);
    }
    return r;
  };
  const exPartners = voPartners(expected, ex, mapping);
  const acPartners = voPartners(actual, ac);
  const voMatch = greedyMatch(
    expected.valueObjects,
    actual.valueObjects,
    (e, a) => {
      const s = sim(e.name, a.name);
      const pe = exPartners.get(e.id) ?? new Set();
      const pa = acPartners.get(a.id) ?? new Set();
      const shared = [...pe].some((k) => pa.has(k));
      return shared ? s + 0.15 : s;
    },
    th,
  );
  for (const [e, a] of voMatch) {
    mapping[e.id] = a.id;
    noteRename("valueObjects", e.name, a.name);
  }
  const valueObjects = result(
    expected.valueObjects.map((x) => x.name),
    actual.valueObjects.map((x) => x.name),
    new Set([...voMatch.keys()].map((x) => x.name)),
    new Set([...voMatch.values()].map((x) => x.name)),
  );

  // ---- Austausche als Tripel (Geber, Nehmer, Objekt) auf Akteursebene, Multimenge
  const triples = (m: E3Model, ix: ModelIndex) =>
    m.exchanges.map((e) => ({
      giver: ix.effectiveOwners(e.from)[0]?.actor ?? "?",
      taker: ix.effectiveOwners(e.to)[0]?.actor ?? "?",
      vo: e.valueObject,
      label: `${ix.label(ix.effectiveOwners(e.from)[0]?.actor ?? "?")} → ${ix.label(ix.effectiveOwners(e.to)[0]?.actor ?? "?")}: ${ix.label(e.valueObject)}`,
    }));
  const exT = triples(expected, ex);
  const acT = triples(actual, ac);
  const usedA = new Set<number>();
  const matchedE = new Set<number>();
  exT.forEach((t, i) => {
    const j = acT.findIndex(
      (u, k) => !usedA.has(k) && mapping[t.giver] === u.giver && mapping[t.taker] === u.taker && mapping[t.vo] === u.vo,
    );
    if (j >= 0) {
      usedA.add(j);
      matchedE.add(i);
    }
  });
  const exchanges: CategoryResult = {
    expected: exT.length,
    actual: acT.length,
    matched: matchedE.size,
    precision: acT.length ? usedA.size / acT.length : exT.length ? 0 : 1,
    recall: exT.length ? matchedE.size / exT.length : 1,
    missing: exT.filter((_, i) => !matchedE.has(i)).map((t) => t.label),
    extra: acT.filter((_, k) => !usedA.has(k)).map((t) => t.label),
  };

  // ---- Szenarioknoten als (Typ, Aktivität), Multimenge
  const nodes = (m: E3Model) => (m.scenario?.nodes ?? []).map((n) => ({ type: n.type, owner: n.owner }));
  const exN = nodes(expected);
  const acN = nodes(actual);
  const usedN = new Set<number>();
  const matchedN = new Set<number>();
  exN.forEach((n, i) => {
    const j = acN.findIndex((u, k) => !usedN.has(k) && u.type === n.type && mapping[n.owner] === u.owner);
    if (j >= 0) {
      usedN.add(j);
      matchedN.add(i);
    }
  });
  const nLabel = (ix: ModelIndex) => (n: { type: string; owner: string }) => `${n.type} in ${ix.label(n.owner)}`;
  const scenarioNodes: CategoryResult = {
    expected: exN.length,
    actual: acN.length,
    matched: matchedN.size,
    precision: acN.length ? usedN.size / acN.length : exN.length ? 0 : 1,
    recall: exN.length ? matchedN.size / exN.length : 1,
    missing: exN.filter((_, i) => !matchedN.has(i)).map(nLabel(ex)),
    extra: acN.filter((_, k) => !usedN.has(k)).map(nLabel(ac)),
  };

  return {
    categories: { actors, activities, valueObjects, exchanges, scenarioNodes },
    renames,
    kindMismatches,
    coreComplete: actors.recall === 1 && exchanges.recall === 1,
    mapping,
  };
}

function round(x: number) {
  return Math.round(x * 100) / 100;
}
