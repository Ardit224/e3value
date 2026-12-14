import type { ModelIndex } from "./modelIndex.js";

/**
 * Szenario als gerichteter Graph.
 *
 * Ausdrückliche Pfadkanten liegen nur innerhalb von Aktivitäten. Zwischen Akteuren läuft der Pfad implizit
 * über Austausche und portLinks weiter (eine Schnittstelle löst alle ihre Ports aus). Deshalb werden alle
 * Schnittstellen, die über Austausche/portLinks zusammenhängen, zu einer "Verbindungskomponente" zusammengezogen.
 * Knoten des Graphen: Szenarioknoten ("n:<id>") und Komponenten ("c:<wurzel>").
 */
export interface PathGraph {
  /** Schnittstelle → Komponentenschlüssel */
  componentOf: Map<string, string>;
  /** Komponentenschlüssel → Schnittstellen */
  members: Map<string, string[]>;
  /** gerichtete Kanten im zusammengezogenen Graphen */
  succ: Map<string, Set<string>>;
  pred: Map<string, Set<string>>;
  /** Graph-Knoten zu einer Szenarioknoten- oder Schnittstellen-ID; Kanten mit unbekannten Enden werden ignoriert (die REF-Regeln melden sie) */
  vertexOf(id: string): string | undefined;
}

export function buildPathGraph(ix: ModelIndex): PathGraph {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let c = x;
    while (parent.get(c) !== r) {
      const n = parent.get(c)!;
      parent.set(c, r);
      c = n;
    }
    return r;
  };
  for (const id of ix.interfaces.keys()) parent.set(id, id);
  for (const id of ix.interfaces.keys()) {
    for (const o of ix.connectedInterfaces(id)) {
      const a = find(id);
      const b = find(o);
      if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
    }
  }
  const componentOf = new Map<string, string>();
  const members = new Map<string, string[]>();
  for (const id of ix.interfaces.keys()) {
    const key = "c:" + find(id);
    componentOf.set(id, key);
    const arr = members.get(key) ?? [];
    arr.push(id);
    members.set(key, arr);
  }

  const vertexOf = (id: string): string | undefined => {
    if (ix.scenarioNodes.has(id)) return "n:" + id;
    return componentOf.get(id);
  };

  const succ = new Map<string, Set<string>>();
  const pred = new Map<string, Set<string>>();
  const add = (m: Map<string, Set<string>>, a: string, b: string) => {
    const s = m.get(a) ?? new Set<string>();
    s.add(b);
    m.set(a, s);
  };
  for (const e of ix.model.scenario?.edges ?? []) {
    const a = vertexOf(e.from);
    const b = vertexOf(e.to);
    if (!a || !b) continue;
    add(succ, a, b);
    add(pred, b, a);
  }
  return { componentOf, members, succ, pred, vertexOf };
}

/** Elemente, die ein Graph-Knoten repräsentiert (Szenarioknoten-ID oder Schnittstellen-IDs). */
export function elementsOf(g: PathGraph, v: string): string[] {
  if (v.startsWith("n:")) return [v.slice(2)];
  return g.members.get(v) ?? [];
}

/** Findet einen Zyklus (inkl. Selbstschleifen). Liefert die beteiligten Graph-Knoten oder null. */
export function findCycle(g: PathGraph): string[] | null {
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  let found: string[] | null = null;
  const visit = (v: string) => {
    if (found) return;
    state.set(v, 1);
    stack.push(v);
    for (const w of g.succ.get(v) ?? []) {
      if (found) return;
      const s = state.get(w) ?? 0;
      if (s === 1) {
        found = stack.slice(stack.indexOf(w));
        return;
      }
      if (s === 0) visit(w);
    }
    stack.pop();
    state.set(v, 2);
  };
  for (const v of new Set([...g.succ.keys(), ...g.pred.keys()])) {
    if ((state.get(v) ?? 0) === 0) visit(v);
    if (found) break;
  }
  return found;
}

/** Alle Graph-Knoten, die von den gegebenen Startknoten aus erreichbar sind (inkl. Start). */
export function reachableFrom(g: PathGraph, starts: string[]): Set<string> {
  const seen = new Set<string>();
  const todo = [...starts];
  while (todo.length) {
    const v = todo.pop()!;
    if (seen.has(v)) continue;
    seen.add(v);
    for (const w of g.succ.get(v) ?? []) todo.push(w);
  }
  return seen;
}
