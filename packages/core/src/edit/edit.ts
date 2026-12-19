import type { E3Model } from "../schema/model.js";

/**
 * Manuelle Bearbeitung des semantischen Modells (unveränderlich: jede Funktion liefert ein neues Modell).
 * Nach jeder Änderung ist `kind` = "edited"; die Validierung läuft in der Oberfläche erneut.
 */

const touch = (m: E3Model): E3Model => ({ ...m, kind: "edited" });

export function renameElement(model: E3Model, id: string, name: string): E3Model {
  const n = name.trim();
  if (!n) return model;
  const m = structuredClone(model);
  for (const list of [m.actors, m.activities, m.valueObjects] as { id: string; name: string }[][])
    for (const x of list) if (x.id === id) x.name = n;
  return touch(m);
}

export function setActorKind(model: E3Model, id: string, kind: "actor" | "marketSegment"): E3Model {
  const m = structuredClone(model);
  const a = m.actors.find((x) => x.id === id);
  if (!a || a.kind === "compositeActor") return model;
  a.kind = kind;
  return touch(m);
}

/** Oberster Kasten (Akteur/Marktsegment/Composite), in dem ein Element liegt – für das Verschieben. */
export function topLevelUnit(model: E3Model, id: string): string | undefined {
  let cur = model.activities.find((a) => a.id === id)?.owner ?? id;
  if (!model.actors.some((a) => a.id === cur)) return undefined;
  for (let guard = 0; guard < 20; guard++) {
    const parent = model.actors.find((c) => c.kind === "compositeActor" && c.members?.includes(cur));
    if (!parent) return cur;
    cur = parent.id;
  }
  return cur;
}

/**
 * Löscht einen Akteur, eine Aktivität, ein Wertobjekt oder einen Wertaustausch samt allem, was davon abhängt:
 * Aktivitäten eines Akteurs, deren Schnittstellen und Ports, Austausche an diesen Ports (mit dem Gegenport),
 * Port-Ketten, leer gewordene Schnittstellen, Szenarioknoten und -kanten. Ein gelöschter Composite gibt seine
 * Mitglieder frei.
 */
export function removeElement(model: E3Model, id: string): E3Model {
  const m = structuredClone(model);
  const entities = new Set<string>(); // Akteure und Aktivitäten
  const ports = new Set<string>();

  const actor = m.actors.find((a) => a.id === id);
  if (actor) {
    entities.add(id);
    // Aktivitäten (auch verschachtelt über Aktivitäten-Besitzer) – Composite-Mitglieder bleiben erhalten
    let grew = true;
    while (grew) {
      grew = false;
      for (const a of m.activities)
        if (entities.has(a.owner) && !entities.has(a.id)) {
          entities.add(a.id);
          grew = true;
        }
    }
  } else if (m.activities.some((a) => a.id === id)) entities.add(id);
  else if (m.valueObjects.some((v) => v.id === id)) {
    for (const i of m.interfaces) for (const p of i.ports) if (p.valueObject === id) ports.add(p.id);
    m.valueObjects = m.valueObjects.filter((v) => v.id !== id);
  } else {
    const ex = m.exchanges.find((e) => e.id === id);
    if (!ex) return model;
    ports.add(ex.from);
    ports.add(ex.to);
  }

  for (const i of m.interfaces) if (entities.has(i.owner)) for (const p of i.ports) ports.add(p.id);

  // Kaskade über Austausche und Port-Ketten bis zum Fixpunkt
  const deadEx = new Set<string>();
  if (!actor && !entities.size && m.exchanges.some((e) => e.id === id)) deadEx.add(id);
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of m.exchanges) {
      if (deadEx.has(e.id) || !(ports.has(e.from) || ports.has(e.to))) continue;
      deadEx.add(e.id);
      ports.add(e.from);
      ports.add(e.to);
      changed = true;
    }
    for (const l of m.portLinks) {
      if (ports.has(l.outer) !== ports.has(l.inner)) {
        ports.add(l.outer);
        ports.add(l.inner);
        changed = true;
      }
    }
  }

  m.exchanges = m.exchanges.filter((e) => !deadEx.has(e.id));
  m.portLinks = m.portLinks.filter((l) => !ports.has(l.outer) && !ports.has(l.inner));
  const removedIfaces = new Set<string>();
  m.interfaces = m.interfaces
    .map((i) => ({ ...i, ports: i.ports.filter((p) => !ports.has(p.id)) }))
    .filter((i) => {
      const keep = i.ports.length > 0 && !entities.has(i.owner);
      if (!keep) removedIfaces.add(i.id);
      return keep;
    });
  m.actors = m.actors
    .filter((a) => !entities.has(a.id))
    .map((a) => (a.members ? { ...a, members: a.members.filter((x) => !entities.has(x)) } : a));
  m.activities = m.activities.filter((a) => !entities.has(a.id));

  if (m.scenario) {
    const deadNodes = new Set(m.scenario.nodes.filter((n) => entities.has(n.owner)).map((n) => n.id));
    const gone = (x: string) => deadNodes.has(x) || removedIfaces.has(x);
    m.scenario = {
      nodes: m.scenario.nodes.filter((n) => !deadNodes.has(n.id)),
      edges: m.scenario.edges.filter((e) => !gone(e.from) && !gone(e.to)),
    };
  }
  const removed = new Set([...entities, ...removedIfaces, ...deadEx, id]);
  const clean = <T extends { elementIds: string[] }>(rs?: T[]) => rs?.map((r) => ({ ...r, elementIds: r.elementIds.filter((x) => !removed.has(x)) }));
  if (m.assumptions) m.assumptions = clean(m.assumptions)!;
  if (m.openQuestions) m.openQuestions = clean(m.openQuestions)!;
  if (m.highlights) m.highlights = m.highlights.filter((x) => !removed.has(x));
  return touch(m);
}

/** Hervorhebung („neu“) eines Elements ein- oder ausschalten. */
export function toggleHighlight(model: E3Model, id: string): E3Model {
  const hl = new Set(model.highlights ?? []);
  if (hl.has(id)) hl.delete(id);
  else hl.add(id);
  return { ...model, highlights: [...hl] };
}
