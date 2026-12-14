import type { E3Model } from "../schema/model.js";
import { ModelIndex, NODE_LABEL } from "../model/modelIndex.js";
import { buildPathGraph, elementsOf, findCycle, reachableFrom } from "../model/pathGraph.js";

export type Severity = "error" | "warning";

export interface Diagnostic {
  code: DiagnosticCode;
  severity: Severity;
  message: string;
  elementIds: string[];
}

/** Regelkatalog. Schweregrade und Bedeutung siehe docs/ARCHITEKTUR.md §5 und docs/ENTSCHEIDUNGEN.md. */
export const RULES = {
  DUPLICATE_ID: "error",
  REF_UNRESOLVED: "error",
  REF_WRONG_KIND: "error",
  ACTIVITY_OWNER: "error",
  COMPOSITE_MEMBERS: "error",
  INTERFACE_NOT_RECIPROCAL: "error",
  EXCHANGE_DIRECTION: "error",
  EXCHANGE_SAME_OWNER: "error",
  PORT_UNCONNECTED: "error",
  PORT_MULTIPLE_EXCHANGES: "error",
  PORT_NOT_LINKED_INWARD: "warning",
  PORTLINK_MISMATCH: "error",
  SCENARIO_OWNER: "error",
  PATH_NODE_DEGREE: "error",
  PATH_OPERATOR_ARITY: "error",
  PATH_FORK_WITHOUT_OPERATOR: "error",
  PATH_JOIN_WITHOUT_OPERATOR: "warning",
  PATH_CROSSES_ACTIVITY: "error",
  PATH_CYCLE: "error",
  PATH_NO_START: "error",
  PATH_DEAD_END: "error",
  PATH_STOP_UNREACHED: "error",
  PATH_INTERFACE_UNREACHED: "warning",
  NO_SCENARIO: "warning",
  ACTIVITY_WITHOUT_INTERFACE: "warning",
} as const satisfies Record<string, Severity>;

export type DiagnosticCode = keyof typeof RULES;

export interface ValidationResult {
  valid: boolean;
  diagnostics: Diagnostic[];
  errors: Diagnostic[];
  warnings: Diagnostic[];
}

/** Deterministische Prüfung der Metamodellregeln. Erwartet ein schemakonformes Modell. */
export function validateModel(model: E3Model): ValidationResult {
  const ix = new ModelIndex(model);
  const out: Diagnostic[] = [];
  const report = (code: DiagnosticCode, message: string, ...elementIds: string[]) =>
    out.push({ code, severity: RULES[code], message, elementIds });
  const L = (id: string) => `„${ix.label(id)}“`;

  // ---------------------------------------------------------------- IDs und Referenzen
  for (const id of ix.duplicateIds) report("DUPLICATE_ID", `Die ID „${id}“ ist mehrfach vergeben.`, id);

  const expectKind = (ref: string, allowed: string[], ctx: string, owner: string) => {
    const k = ix.kinds.get(ref);
    if (!k) report("REF_UNRESOLVED", `${ctx}: „${ref}“ existiert nicht.`, owner);
    else if (!allowed.includes(k))
      report("REF_WRONG_KIND", `${ctx}: „${ref}“ ist ein Element der Art ${k}, erwartet ${allowed.join("/")}.`, owner, ref);
    return k;
  };

  for (const a of model.actors) {
    if (a.kind === "compositeActor") {
      const ms = a.members ?? [];
      if (ms.length === 0) report("COMPOSITE_MEMBERS", `Composite Actor ${L(a.id)} hat keine Mitglieder.`, a.id);
      for (const m of ms) {
        const k = expectKind(m, ["actor"], `Mitglied von ${L(a.id)}`, a.id);
        if (k === "actor" && m === a.id) report("COMPOSITE_MEMBERS", `${L(a.id)} enthält sich selbst.`, a.id);
      }
    } else if (a.members && a.members.length > 0) {
      report("COMPOSITE_MEMBERS", `${L(a.id)} hat Mitglieder, ist aber kein Composite Actor.`, a.id);
    }
  }
  const memberCount = new Map<string, number>();
  for (const a of model.actors) for (const m of a.members ?? []) memberCount.set(m, (memberCount.get(m) ?? 0) + 1);
  for (const [m, n] of memberCount)
    if (n > 1) report("COMPOSITE_MEMBERS", `${L(m)} gehört zu ${n} Composite Actors.`, m);

  for (const v of model.activities) {
    const k = expectKind(v.owner, ["actor"], `Besitzer der Aktivität ${L(v.id)}`, v.id);
    if (k === "actor" && ix.actors.get(v.owner)?.kind === "compositeActor")
      report("ACTIVITY_OWNER", `Aktivität ${L(v.id)} gehört direkt zu einem Composite Actor; sie muss einem Mitglied gehören.`, v.id);
  }

  for (const i of model.interfaces) {
    expectKind(i.owner, ["actor", "activity"], `Besitzer einer Schnittstelle`, i.id);
    for (const p of i.ports) expectKind(p.valueObject, ["valueObject"], `Wertobjekt eines Ports`, p.id);
  }
  for (const e of model.exchanges) {
    expectKind(e.from, ["port"], `Austausch ${e.id} (from)`, e.id);
    expectKind(e.to, ["port"], `Austausch ${e.id} (to)`, e.id);
    expectKind(e.valueObject, ["valueObject"], `Austausch ${e.id} (Wertobjekt)`, e.id);
  }
  for (const l of model.portLinks) {
    expectKind(l.outer, ["port"], `portLink (outer)`, l.outer);
    expectKind(l.inner, ["port"], `portLink (inner)`, l.inner);
  }

  // ---------------------------------------------------------------- Schnittstellen und Ports
  for (const i of model.interfaces) {
    const dirs = new Set(i.ports.map((p) => p.direction));
    if (!dirs.has("in") || !dirs.has("out"))
      report(
        "INTERFACE_NOT_RECIPROCAL",
        `${L(i.id)} hat nur ${dirs.has("in") ? "In" : "Out"}-Ports. Jede Schnittstelle braucht mindestens einen In- und einen Out-Port (Reziprozität).`,
        i.id,
      );
  }

  for (const e of model.exchanges) {
    const a = ix.ports.get(e.from);
    const b = ix.ports.get(e.to);
    if (!a || !b) continue;
    if (a.port.direction !== "out" || b.port.direction !== "in")
      report("EXCHANGE_DIRECTION", `${L(e.id)} muss von einem Out-Port zu einem In-Port laufen.`, e.id, e.from, e.to);
    if (a.port.valueObject !== e.valueObject || b.port.valueObject !== e.valueObject)
      report("EXCHANGE_DIRECTION", `${L(e.id)}: Wertobjekt stimmt nicht mit den Ports überein.`, e.id, e.from, e.to);
    if (a.iface.id === b.iface.id || a.iface.owner === b.iface.owner)
      report("EXCHANGE_SAME_OWNER", `${L(e.id)} verbindet Ports desselben Elements ${L(a.iface.owner)}.`, e.id);
  }

  for (const [pid, { iface }] of ix.ports) {
    const exs = ix.exchangesByPort.get(pid) ?? [];
    const innerLinks = ix.linksByInner.get(pid) ?? [];
    const outerLinks = ix.linksByOuter.get(pid) ?? [];
    if (exs.length === 0 && innerLinks.length === 0)
      report("PORT_UNCONNECTED", `${L(pid)} ist mit keinem Austausch und keiner äußeren Schnittstelle verbunden.`, pid, iface.id);
    if (exs.length > 1) report("PORT_MULTIPLE_EXCHANGES", `${L(pid)} hat ${exs.length} Austausche.`, pid);
    if (innerLinks.length > 1) report("PORTLINK_MISMATCH", `${L(pid)} ist mehrfach als innerer Port verknüpft.`, pid);
    const owner = ix.actors.get(iface.owner);
    const hasInside =
      owner &&
      ((owner.kind === "compositeActor" && (owner.members ?? []).length > 0) ||
        (owner.kind !== "compositeActor" && (ix.activitiesByOwner.get(owner.id) ?? []).length > 0));
    if (hasInside && outerLinks.length === 0)
      report(
        "PORT_NOT_LINKED_INWARD",
        `${L(pid)} liegt an ${L(owner!.id)}, ist aber mit keiner inneren Schnittstelle (Aktivität/Mitglied) verbunden.`,
        pid,
      );
  }

  for (const l of model.portLinks) {
    const o = ix.ports.get(l.outer);
    const i = ix.ports.get(l.inner);
    if (!o || !i) continue;
    if (o.port.direction !== i.port.direction || o.port.valueObject !== i.port.valueObject)
      report("PORTLINK_MISMATCH", `portLink ${L(l.outer)} → ${L(l.inner)}: Richtung oder Wertobjekt verschieden.`, l.outer, l.inner);
    const outerOwner = o.iface.owner;
    const innerOwner = i.iface.owner;
    const outerActor = ix.actors.get(outerOwner);
    let nested = false;
    if (outerActor?.kind === "compositeActor") {
      const ms = outerActor.members ?? [];
      nested = ms.includes(innerOwner) || ms.includes(ix.activities.get(innerOwner)?.owner ?? "");
    } else if (outerActor) {
      nested = ix.activities.get(innerOwner)?.owner === outerOwner;
    }
    if (!nested)
      report(
        "PORTLINK_MISMATCH",
        `portLink ${L(l.outer)} → ${L(l.inner)}: Die innere Schnittstelle liegt nicht innerhalb von ${L(outerOwner)}.`,
        l.outer,
        l.inner,
      );
  }

  for (const v of model.activities) {
    if ((ix.interfacesByOwner.get(v.id) ?? []).length === 0)
      report("ACTIVITY_WITHOUT_INTERFACE", `Aktivität ${L(v.id)} hat keine Wertschnittstelle.`, v.id);
  }

  // ---------------------------------------------------------------- Szenario
  const sc = model.scenario;
  if (!sc || sc.nodes.length === 0) {
    report("NO_SCENARIO", "Das Modell enthält kein Wertszenario (keine Stimuli, keine Abhängigkeitspfade).");
  } else {
    for (const n of sc.nodes) {
      const k = ix.kinds.get(n.owner);
      if (!k) report("REF_UNRESOLVED", `${NODE_LABEL[n.type]} ${n.id}: Besitzer „${n.owner}“ existiert nicht.`, n.id);
      else if (k !== "activity")
        report("SCENARIO_OWNER", `${NODE_LABEL[n.type]} ${n.id} muss in einer Wertaktivität liegen, nicht in ${L(n.owner)}.`, n.id);
    }
    const outDeg = new Map<string, number>();
    const inDeg = new Map<string, number>();
    for (const e of sc.edges) {
      let ok = true;
      for (const end of [e.from, e.to]) {
        const k = ix.kinds.get(end);
        if (!k) {
          report("REF_UNRESOLVED", `Pfadkante ${e.from} → ${e.to}: „${end}“ existiert nicht.`, end);
          ok = false;
        } else if (k !== "scenarioNode" && k !== "interface") {
          report("REF_WRONG_KIND", `Pfadkante ${e.from} → ${e.to}: „${end}“ ist weder Szenarioknoten noch Schnittstelle.`, end);
          ok = false;
        }
      }
      if (!ok) continue;
      outDeg.set(e.from, (outDeg.get(e.from) ?? 0) + 1);
      inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
      const of = ix.ownerOf(e.from);
      const ot = ix.ownerOf(e.to);
      if (of !== ot)
        report(
          "PATH_CROSSES_ACTIVITY",
          `Pfadkante von ${L(e.from)} nach ${L(e.to)} wechselt von ${L(of ?? "?")} nach ${L(ot ?? "?")} ohne Wertschnittstelle dazwischen.`,
          e.from,
          e.to,
        );
    }
    for (const n of sc.nodes) {
      const i = inDeg.get(n.id) ?? 0;
      const o = outDeg.get(n.id) ?? 0;
      if (n.type === "start") {
        if (i > 0) report("PATH_NODE_DEGREE", `${L(n.id)} hat eingehende Pfadkanten.`, n.id);
        if (o === 0) report("PATH_NODE_DEGREE", `${L(n.id)} hat keine ausgehende Pfadkante.`, n.id);
        if (o > 1) report("PATH_FORK_WITHOUT_OPERATOR", `${L(n.id)} verzweigt ohne AND/OR-Operator (${o} ausgehende Kanten).`, n.id);
      } else if (n.type === "stop") {
        if (o > 0) report("PATH_NODE_DEGREE", `${L(n.id)} hat ausgehende Pfadkanten.`, n.id);
        if (i === 0) report("PATH_NODE_DEGREE", `${L(n.id)} hat keine eingehende Pfadkante.`, n.id);
      } else {
        const fork = i === 1 && o >= 2;
        const join = i >= 2 && o === 1;
        if (!fork && !join)
          report(
            "PATH_OPERATOR_ARITY",
            `${L(n.id)} hat ${i} eingehende und ${o} ausgehende Kanten; erlaubt sind Fork (1 → ≥2) oder Join (≥2 → 1).`,
            n.id,
          );
      }
    }
    for (const [id, o] of outDeg)
      if (ix.interfaces.has(id) && o > 1)
        report("PATH_FORK_WITHOUT_OPERATOR", `Der Pfad verzweigt an ${L(id)} ohne AND/OR-Operator (${o} ausgehende Kanten).`, id);
    for (const [id, i] of inDeg)
      if (ix.interfaces.has(id) && i > 1)
        report("PATH_JOIN_WITHOUT_OPERATOR", `${i} Pfade münden ohne Operator in ${L(id)}.`, id);

    const g = buildPathGraph(ix);
    const cycle = findCycle(g);
    if (cycle)
      report(
        "PATH_CYCLE",
        "Das Szenario enthält einen Zyklus (auch über Austausche zurück). Abhängigkeitspfade müssen azyklisch sein.",
        ...cycle.flatMap((v) => elementsOf(g, v)),
      );

    const starts = sc.nodes.filter((n) => n.type === "start");
    if (starts.length === 0) report("PATH_NO_START", "Das Szenario hat keinen Start-Stimulus.");
    if (!sc.nodes.some((n) => n.type === "stop")) report("PATH_NO_START", "Das Szenario hat keinen Stopp-Stimulus.");
    const reached = reachableFrom(g, starts.map((s) => "n:" + s.id));
    for (const v of reached) {
      if ((g.succ.get(v)?.size ?? 0) > 0) continue;
      if (v.startsWith("n:") && ix.scenarioNodes.get(v.slice(2))?.type === "stop") continue;
      const els = elementsOf(g, v);
      report(
        "PATH_DEAD_END",
        `Ein Abhängigkeitspfad endet bei ${els.map(L).join(", ")} ohne Stopp-Stimulus.`,
        ...els,
      );
    }
    for (const n of sc.nodes)
      if (n.type === "stop" && !reached.has("n:" + n.id))
        report("PATH_STOP_UNREACHED", `${L(n.id)} wird von keinem Start-Stimulus erreicht.`, n.id);
    for (const [key, ifaces] of g.members)
      if (!reached.has(key))
        report(
          "PATH_INTERFACE_UNREACHED",
          `Kein Abhängigkeitspfad läuft durch ${ifaces.map(L).join(", ")}.`,
          ...ifaces,
        );
  }

  const errors = out.filter((d) => d.severity === "error");
  const warnings = out.filter((d) => d.severity === "warning");
  return { valid: errors.length === 0, diagnostics: out, errors, warnings };
}
