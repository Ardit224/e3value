import type { E3Model } from "../schema/model.js";
import { ModelIndex } from "../model/modelIndex.js";
import { bundlingOf } from "../tables/tables.js";
import type { Extraction, XOffer, XSide } from "./schema.js";

/**
 * Umkehrung des Normalisierers: kanonisches Modell → Extraktionsformat.
 * Verwendung: Beispiele für den Prompt (aus Musterlösungen) und Round-Trip-Tests des Normalisierers.
 */
export function modelToExtraction(model: E3Model, text?: string): Extraction {
  const ix = new ModelIndex(model);
  const quote = (sp?: { text: string }) => sp?.text ?? "";
  void text;

  const innermostIface = (pid: string) => ix.ports.get(ix.innermostPorts(pid)[0]!)?.iface;
  const sideOf = (ifaceOwner: string): XSide => {
    const act = ix.activities.get(ifaceOwner);
    return act ? { actor: act.owner, activity: act.id } : { actor: ifaceOwner, activity: null };
  };

  // Angebote = Paare innerster Schnittstellen
  const offers: XOffer[] = [];
  const offerByPair = new Map<string, { o: XOffer; a: string; b: string }>();
  /** innerste Schnittstelle → [Angebot, Seite] */
  const sideRef = new Map<string, string>();
  /** Port (beliebige Ebene) → Angebot */
  const offerOfPort = new Map<string, string>();
  for (const e of model.exchanges) {
    const fi = innermostIface(e.from);
    const ti = innermostIface(e.to);
    if (!fi || !ti) continue;
    const key = [fi.id, ti.id].sort().join("|");
    let entry = offerByPair.get(key);
    if (!entry) {
      const o: XOffer = {
        id: `o${offers.length + 1}`,
        a: sideOf(fi.owner),
        b: sideOf(ti.owner),
        flows: [],
        quote: quote(e.sourceSpan),
        confidence: e.confidence ?? 1,
      };
      offers.push(o);
      entry = { o, a: fi.id, b: ti.id };
      offerByPair.set(key, entry);
      sideRef.set(fi.id, `${o.id}:a`);
      sideRef.set(ti.id, `${o.id}:b`);
    }
    entry.o.flows.push({ valueObject: e.valueObject, from: fi.id === entry.a ? "a" : "b" });
    for (const end of [e.from, e.to]) {
      const chain: string[] = [end];
      for (let k = 0, f = [end]; k < 10 && f.length; k++) {
        f = f.flatMap((p) => (ix.linksByOuter.get(p) ?? []).map((l) => l.inner));
        chain.push(...f);
      }
      for (const p of chain) offerOfPort.set(p, entry.o.id);
    }
  }

  // Bündel: Schnittstellen mit Ports aus ≥ 2 Angeboten
  const bundles: Extraction["bundles"] = [];
  const seenBundle = new Set<string>();
  for (const i of model.interfaces) {
    const os = [...new Set(i.ports.map((p) => offerOfPort.get(p.id)).filter((x): x is string => !!x))];
    if (os.length < 2) continue;
    const actor = ix.activities.get(i.owner)?.owner ?? i.owner;
    const key = `${actor}|${[...os].sort().join(",")}`;
    if (seenBundle.has(key)) continue;
    seenBundle.add(key);
    const kind = i.bundling ?? bundlingOf(ix, i).find((b) => b.sources.includes("struktur"))?.kind ?? "supply";
    bundles.push({ actor, offers: os, kind });
  }

  const ref = (id: string) => {
    if (ix.scenarioNodes.has(id)) return id;
    const i = ix.interfaces.get(id);
    if (!i) return id;
    const inner = innermostIface(i.ports[0]!.id);
    return (inner && sideRef.get(inner.id)) ?? sideRef.get(id) ?? id;
  };

  return {
    actors: model.actors.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      members: a.members ?? [],
      quote: quote(a.sourceSpan),
      confidence: a.confidence ?? 1,
    })),
    activities: model.activities.map((v) => ({
      id: v.id,
      name: v.name,
      actor: v.owner,
      quote: quote(v.sourceSpan),
      confidence: v.confidence ?? 1,
    })),
    valueObjects: model.valueObjects.map((v) => ({ id: v.id, name: v.name, category: v.category ?? null })),
    offers,
    bundles,
    scenario: model.scenario
      ? {
          nodes: model.scenario.nodes.map((n) => ({ id: n.id, type: n.type, activity: n.owner })),
          edges: model.scenario.edges.map((e) => ({ from: ref(e.from), to: ref(e.to) })),
        }
      : null,
    assumptions: (model.assumptions ?? []).map((r) => ({ text: r.text, elementIds: r.elementIds })),
    openQuestions: (model.openQuestions ?? []).map((r) => ({ text: r.text, elementIds: r.elementIds })),
  };
}
