import type { E3Model, PortLink, ValueExchange, ValueInterface, ValuePort } from "../schema/model.js";
import type { Extraction, XOffer } from "./schema.js";

export interface NormalizeIssue {
  code: "EXTRACTION_REF" | "EXTRACTION_DUPLICATE" | "EXTRACTION_OFFER";
  message: string;
  elementIds: string[];
}

export interface NormalizeResult {
  model: E3Model;
  issues: NormalizeIssue[];
  /** Schnittstellen-ID → Angebotsseiten (<offerId>:a|b), für verständliche Rückmeldungen an das LLM */
  ifaceRefs: Record<string, string[]>;
}

type SideKey = "a" | "b";

/**
 * Deterministischer Normalisierer: Extraktion (Angebote, Bündel) → kanonisches E3Model
 * (Schnittstellen, Ports, portLinks, Austausche). Ebenen je Angebotsseite, von innen nach außen:
 *   Aktivität → Akteur (außer bei Austausch innerhalb desselben Akteurs) → Composite (nur über ein Bündel des Composite).
 * Bündel führen die Schnittstellen der betroffenen Angebote auf der Seite des bündelnden Akteurs zusammen.
 */
export function normalizeExtraction(ex: Extraction, opts: { id?: string; text?: string } = {}): NormalizeResult {
  const issues: NormalizeIssue[] = [];
  const issue = (code: NormalizeIssue["code"], message: string, ...elementIds: string[]) =>
    issues.push({ code, message, elementIds });

  const seen = new Set<string>();
  const uniq = <T extends { id: string }>(list: T[], what: string) =>
    list.filter((x) => {
      if (seen.has(x.id)) {
        issue("EXTRACTION_DUPLICATE", `${what} „${x.id}“ ist doppelt vergeben; das zweite Vorkommen wurde ignoriert.`, x.id);
        return false;
      }
      seen.add(x.id);
      return true;
    });
  const actors = uniq(ex.actors, "ID");
  const activities = uniq(ex.activities, "ID");
  const valueObjects = uniq(ex.valueObjects, "ID");
  const offers = uniq(ex.offers, "Angebots-ID");

  const actorById = new Map(actors.map((a) => [a.id, a]));
  const actById = new Map(activities.map((a) => [a.id, a]));
  const voIds = new Set(valueObjects.map((v) => v.id));
  const compositeOf = new Map<string, string>();
  for (const a of actors) if (a.kind === "compositeActor") for (const m of a.members) compositeOf.set(m, a.id);

  const span = (quote: string) => {
    if (!opts.text || !quote.trim()) return undefined;
    const q = quote.trim();
    const i = opts.text.indexOf(q);
    return i >= 0 ? { start: i, end: i + q.length, text: q } : undefined;
  };
  const conf = (c: number) => Math.max(0, Math.min(1, c));

  // ------------------------------------------------ Angebote prüfen
  const validOffers: XOffer[] = [];
  for (const o of offers) {
    let ok = true;
    for (const s of ["a", "b"] as SideKey[]) {
      const side = o[s];
      if (!actorById.has(side.actor)) {
        issue("EXTRACTION_REF", `Angebot ${o.id}, Seite ${s}: Akteur „${side.actor}“ existiert nicht.`, o.id);
        ok = false;
      } else if (actorById.get(side.actor)!.kind === "compositeActor") {
        issue(
          "EXTRACTION_REF",
          `Angebot ${o.id}, Seite ${s}: „${side.actor}“ ist ein Composite Actor; als Seite ist das Mitglied anzugeben, der Composite bündelt über „bundles“.`,
          o.id,
        );
        ok = false;
      }
      if (side.activity !== null) {
        const act = actById.get(side.activity);
        if (!act) {
          issue("EXTRACTION_REF", `Angebot ${o.id}, Seite ${s}: Aktivität „${side.activity}“ existiert nicht.`, o.id);
          ok = false;
        } else if (act.actor !== side.actor) {
          issue("EXTRACTION_REF", `Angebot ${o.id}, Seite ${s}: Aktivität „${side.activity}“ gehört nicht zu „${side.actor}“.`, o.id);
          ok = false;
        }
      }
    }
    if (o.a.actor === o.b.actor && o.a.activity === o.b.activity) {
      issue("EXTRACTION_OFFER", `Angebot ${o.id}: beide Seiten sind dasselbe Element.`, o.id);
      ok = false;
    }
    for (const f of o.flows)
      if (!voIds.has(f.valueObject)) {
        issue("EXTRACTION_REF", `Angebot ${o.id}: Wertobjekt „${f.valueObject}“ existiert nicht.`, o.id);
        ok = false;
      }
    const froms = new Set(o.flows.map((f) => f.from));
    if (!froms.has("a") || !froms.has("b")) {
      issue("EXTRACTION_OFFER", `Angebot ${o.id}: Jede Seite muss mindestens ein Wertobjekt abgeben (Reziprozität).`, o.id);
      // trotzdem übernehmen – die Validierung meldet INTERFACE_NOT_RECIPROCAL
    }
    if (ok) validOffers.push(o);
  }
  const offerById = new Map(validOffers.map((o) => [o.id, o]));

  // ------------------------------------------------ Bündel: Angebot+Seite → Bündel
  /** Seite eines Angebots, die zu Akteur A gehört (direkt oder als Mitglied des Composite A). */
  const sideOn = (o: XOffer, a: string): SideKey | undefined => {
    const hit = (s: SideKey) => o[s].actor === a || compositeOf.get(o[s].actor) === a;
    const ha = hit("a");
    const hb = hit("b");
    if (ha && hb) return undefined; // intern – keine Bündelung nach außen
    return ha ? "a" : hb ? "b" : undefined;
  };
  interface BundleInfo {
    idx: number;
    actor: string;
    kind: "supply" | "customer";
    offers: string[];
    composite: boolean;
    /** alle gebündelten Seiten in derselben Aktivität → auch innen eine gemeinsame Schnittstelle */
    sameActivity: boolean;
  }
  const bundleOf = new Map<string, BundleInfo>(); // `${offer}:${side}:${level}` → Bündel
  ex.bundles.forEach((b, idx) => {
    const a = actorById.get(b.actor);
    if (!a) return issue("EXTRACTION_REF", `Bündel ${idx + 1}: Akteur „${b.actor}“ existiert nicht.`, b.actor);
    const os = b.offers.filter((id) => {
      if (offerById.has(id)) return true;
      issue("EXTRACTION_REF", `Bündel ${idx + 1}: Angebot „${id}“ existiert nicht.`, b.actor);
      return false;
    });
    const sides = os.map((id) => ({ id, s: sideOn(offerById.get(id)!, b.actor) }));
    const bad = sides.filter((x) => !x.s);
    for (const x of bad) issue("EXTRACTION_REF", `Bündel ${idx + 1}: Angebot „${x.id}“ hat keine Seite bei „${b.actor}“.`, b.actor);
    const good = sides.filter((x) => x.s) as { id: string; s: SideKey }[];
    if (good.length < 2) return;
    const composite = a.kind === "compositeActor";
    const acts = new Set(good.map((x) => offerById.get(x.id)![x.s].activity));
    const info: BundleInfo = { idx, actor: b.actor, kind: b.kind, offers: good.map((x) => x.id), composite, sameActivity: !composite && acts.size === 1 };
    for (const x of good) bundleOf.set(`${x.id}:${x.s}:${composite ? "comp" : "actor"}`, info);
  });

  // ------------------------------------------------ Schnittstellen und Ports aufbauen
  const interfaces: ValueInterface[] = [];
  const ifaceByKey = new Map<string, ValueInterface>();
  const portLinks: PortLink[] = [];
  const exchanges: ValueExchange[] = [];
  let pn = 0;
  const getIface = (key: string, owner: string): ValueInterface => {
    let i = ifaceByKey.get(key);
    if (!i) {
      i = { id: `vi${interfaces.length + 1}`, owner, ports: [] };
      interfaces.push(i);
      ifaceByKey.set(key, i);
    }
    return i;
  };
  /** innerste Schnittstelle je Angebotsseite (für Pfadkanten) */
  const innermostIface = new Map<string, string>();
  const ifaceRefs: Record<string, string[]> = {};

  const offerExchanges = new Map<string, string[]>();
  for (const o of validOffers) {
    const outer: Record<SideKey, Map<number, string>> = { a: new Map(), b: new Map() };
    for (const s of ["a", "b"] as SideKey[]) {
      const side = o[s];
      const other = o[s === "a" ? "b" : "a"];
      const internal = side.actor === other.actor;
      const comp = compositeOf.get(side.actor);
      const sameComp = comp !== undefined && comp === compositeOf.get(other.actor);
      const levels: { key: string; owner: string; bundle?: BundleInfo }[] = [];
      const actorBundle = bundleOf.get(`${o.id}:${s}:actor`);
      if (side.activity !== null) {
        const key =
          actorBundle?.sameActivity ? `act:${side.activity}:b${actorBundle.idx}` : `act:${o.id}:${s}`;
        levels.push({ key, owner: side.activity });
      }
      if (!internal || side.activity === null) {
        const key = actorBundle ? `actor:${side.actor}:b${actorBundle.idx}` : `actor:${o.id}:${s}`;
        levels.push({ key, owner: side.actor, ...(actorBundle ? { bundle: actorBundle } : {}) });
      }
      const compBundle = comp ? bundleOf.get(`${o.id}:${s}:comp`) : undefined;
      if (comp && compBundle && !sameComp) levels.push({ key: `comp:${comp}:b${compBundle.idx}`, owner: comp, bundle: compBundle });

      const ifs = levels.map((l) => {
        const i = getIface(l.key, l.owner);
        ifaceRefs[i.id] = [...new Set([...(ifaceRefs[i.id] ?? []), `${o.id}:${s}`])];
        if (l.bundle && l === levels.at(-1)) i.bundling = l.bundle.kind;
        return i;
      });
      innermostIface.set(`${o.id}:${s}`, ifs[0]!.id);
      o.flows.forEach((f, k) => {
        if (!voIds.has(f.valueObject)) return;
        const dir: ValuePort["direction"] = f.from === s ? "out" : "in";
        let prev: string | undefined;
        for (const i of ifs) {
          const p: ValuePort = { id: `vp${++pn}`, direction: dir, valueObject: f.valueObject };
          i.ports.push(p);
          if (prev) portLinks.push({ outer: p.id, inner: prev });
          prev = p.id;
        }
        outer[s].set(k, prev!);
      });
    }
    o.flows.forEach((f, k) => {
      if (!voIds.has(f.valueObject)) return;
      const from = outer[f.from].get(k)!;
      const to = outer[f.from === "a" ? "b" : "a"].get(k)!;
      offerExchanges.set(o.id, [...(offerExchanges.get(o.id) ?? []), `ve${exchanges.length + 1}`]);
      exchanges.push({ id: `ve${exchanges.length + 1}`, from, to, valueObject: f.valueObject, ...(span(o.quote) ? { sourceSpan: span(o.quote)! } : {}), confidence: conf(o.confidence) });
    });
  }

  // ------------------------------------------------ Szenario
  let scenario: E3Model["scenario"] = null;
  if (ex.scenario) {
    const nodeIds = new Set(ex.scenario.nodes.map((n) => n.id));
    const resolve = (ref: string): string | undefined => {
      if (nodeIds.has(ref)) return ref;
      const m = /^(.+):([ab])$/.exec(ref);
      if (m) {
        const id = innermostIface.get(`${m[1]}:${m[2]}`);
        if (id) return id;
      }
      issue("EXTRACTION_REF", `Pfadkante: „${ref}“ ist weder ein Szenarioknoten noch eine Angebotsseite (<offerId>:a|b).`, ref);
      return undefined;
    };
    scenario = {
      nodes: ex.scenario.nodes.map((n) => ({ id: n.id, type: n.type, owner: n.activity })),
      edges: ex.scenario.edges.flatMap((e) => {
        const from = resolve(e.from);
        const to = resolve(e.to);
        return from && to ? [{ from, to }] : [];
      }),
    };
  }

  const model: E3Model = {
    id: opts.id ?? "extracted",
    formatVersion: "fixture-v0",
    kind: "extracted",
    actors: actors.map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      ...(a.kind === "compositeActor" ? { members: a.members } : {}),
      ...(span(a.quote) ? { sourceSpan: span(a.quote)! } : {}),
      confidence: conf(a.confidence),
    })),
    activities: activities.map((v) => ({
      id: v.id,
      name: v.name,
      owner: v.actor,
      ...(span(v.quote) ? { sourceSpan: span(v.quote)! } : {}),
      confidence: conf(v.confidence),
    })),
    valueObjects: valueObjects.map((v) => ({ id: v.id, name: v.name, ...(v.category ? { category: v.category } : {}) })),
    interfaces,
    portLinks,
    exchanges,
    scenario,
    assumptions: ex.assumptions,
    openQuestions: ex.openQuestions,
  };
  // Hervorhebung: Elemente aus Anmerkungen, die etwas als „neu“ bzw. „durch Änderung …“ kennzeichnen
  const NEW = /\bneu\b|\bneue[nmrs]?\b|durch änderung|änderung\s*\d/i;
  const known = new Set<string>([
    ...model.actors.map((a) => a.id),
    ...model.activities.map((a) => a.id),
    ...model.valueObjects.map((v) => v.id),
    ...(model.scenario?.nodes ?? []).map((n) => n.id),
  ]);
  const hl = new Set<string>();
  for (const r of [...ex.assumptions, ...ex.openQuestions]) {
    if (!NEW.test(r.text)) continue;
    for (const id of r.elementIds) {
      if (known.has(id)) hl.add(id);
      for (const x of offerExchanges.get(id) ?? []) hl.add(x);
    }
  }
  if (hl.size) model.highlights = [...hl];
  return { model, issues, ifaceRefs };
}
