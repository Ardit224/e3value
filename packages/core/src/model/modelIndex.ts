import type {
  Actor,
  E3Model,
  PortLink,
  ScenarioNode,
  ValueActivity,
  ValueExchange,
  ValueInterface,
  ValueObject,
  ValuePort,
} from "../schema/model.js";

export type ElementKind = "actor" | "activity" | "valueObject" | "interface" | "port" | "exchange" | "scenarioNode";

export interface PortRef {
  port: ValuePort;
  iface: ValueInterface;
}

/** Nachschlagestrukturen über einem Modell. Wirft nicht bei kaputten Referenzen (das prüft die Validierung). */
export class ModelIndex {
  readonly actors = new Map<string, Actor>();
  readonly activities = new Map<string, ValueActivity>();
  readonly valueObjects = new Map<string, ValueObject>();
  readonly interfaces = new Map<string, ValueInterface>();
  readonly ports = new Map<string, PortRef>();
  readonly exchanges = new Map<string, ValueExchange>();
  readonly scenarioNodes = new Map<string, ScenarioNode>();
  /** alle IDs mit ihrer Art; doppelte IDs stehen in duplicateIds */
  readonly kinds = new Map<string, ElementKind>();
  readonly duplicateIds = new Set<string>();

  readonly exchangesByPort = new Map<string, ValueExchange[]>();
  readonly linksByOuter = new Map<string, PortLink[]>();
  readonly linksByInner = new Map<string, PortLink[]>();
  readonly interfacesByOwner = new Map<string, ValueInterface[]>();
  readonly activitiesByOwner = new Map<string, ValueActivity[]>();
  /** Mitglied → Composite Actor */
  readonly compositeOf = new Map<string, string>();

  constructor(readonly model: E3Model) {
    const reg = (id: string, kind: ElementKind) => {
      if (this.kinds.has(id)) this.duplicateIds.add(id);
      else this.kinds.set(id, kind);
    };
    for (const a of model.actors) {
      reg(a.id, "actor");
      this.actors.set(a.id, a);
    }
    for (const a of model.actors) {
      if (a.kind === "compositeActor") for (const m of a.members ?? []) this.compositeOf.set(m, a.id);
    }
    for (const v of model.activities) {
      reg(v.id, "activity");
      this.activities.set(v.id, v);
      push(this.activitiesByOwner, v.owner, v);
    }
    for (const o of model.valueObjects) {
      reg(o.id, "valueObject");
      this.valueObjects.set(o.id, o);
    }
    for (const i of model.interfaces) {
      reg(i.id, "interface");
      this.interfaces.set(i.id, i);
      push(this.interfacesByOwner, i.owner, i);
      for (const p of i.ports) {
        reg(p.id, "port");
        this.ports.set(p.id, { port: p, iface: i });
      }
    }
    for (const e of model.exchanges) {
      reg(e.id, "exchange");
      this.exchanges.set(e.id, e);
      push(this.exchangesByPort, e.from, e);
      if (e.to !== e.from) push(this.exchangesByPort, e.to, e);
    }
    for (const l of model.portLinks) {
      push(this.linksByOuter, l.outer, l);
      push(this.linksByInner, l.inner, l);
    }
    for (const n of model.scenario?.nodes ?? []) {
      reg(n.id, "scenarioNode");
      this.scenarioNodes.set(n.id, n);
    }
  }

  /** Name eines Elements für Meldungen und Tabellen. */
  label(id: string): string {
    const a = this.actors.get(id) ?? this.activities.get(id) ?? this.valueObjects.get(id);
    if (a) return a.name;
    const i = this.interfaces.get(id);
    if (i) return `Schnittstelle von ${this.label(i.owner)}`;
    const p = this.ports.get(id);
    if (p) return `${p.port.direction === "in" ? "In" : "Out"}-Port „${this.label(p.port.valueObject)}“ (${this.label(p.iface.owner)})`;
    const n = this.scenarioNodes.get(id);
    if (n) return `${NODE_LABEL[n.type]} in „${this.label(n.owner)}“`;
    const e = this.exchanges.get(id);
    if (e) return `Austausch „${this.label(e.valueObject)}“`;
    return id;
  }

  /** Akteur, dem ein Element gehört (Aktivität → Besitzer, Akteur → sich selbst). */
  actorOf(ownerId: string): string | undefined {
    if (this.actors.has(ownerId)) return ownerId;
    return this.activities.get(ownerId)?.owner;
  }

  /** Besitzer einer Schnittstelle bzw. eines Szenarioknotens (Aktivität oder Akteur). */
  ownerOf(vertexId: string): string | undefined {
    return this.interfaces.get(vertexId)?.owner ?? this.scenarioNodes.get(vertexId)?.owner;
  }

  /** Interfaces, die über Austausche oder portLinks direkt mit i verbunden sind. */
  connectedInterfaces(ifaceId: string): Set<string> {
    const out = new Set<string>();
    const i = this.interfaces.get(ifaceId);
    if (!i) return out;
    for (const p of i.ports) {
      for (const e of this.exchangesByPort.get(p.id) ?? []) {
        const other = e.from === p.id ? e.to : e.from;
        const o = this.ports.get(other);
        if (o && o.iface.id !== ifaceId) out.add(o.iface.id);
      }
      for (const l of this.linksByOuter.get(p.id) ?? []) {
        const o = this.ports.get(l.inner);
        if (o && o.iface.id !== ifaceId) out.add(o.iface.id);
      }
      for (const l of this.linksByInner.get(p.id) ?? []) {
        const o = this.ports.get(l.outer);
        if (o && o.iface.id !== ifaceId) out.add(o.iface.id);
      }
    }
    return out;
  }

  /**
   * Folgt einem Port über portLinks nach innen bis zum innersten Port
   * (Composite → Mitglied → Aktivität). Liefert die Kette inkl. Startport.
   */
  innermostPorts(portId: string): string[] {
    const res: string[] = [];
    const walk = (pid: string, depth: number) => {
      const links = this.linksByOuter.get(pid) ?? [];
      if (links.length === 0 || depth > 10) {
        res.push(pid);
        return;
      }
      for (const l of links) walk(l.inner, depth + 1);
    };
    walk(portId, 0);
    return res;
  }

  /** Effektiver Besitzer am innersten Ende eines Ports: {actor, activity?}. */
  effectiveOwners(portId: string): { actor: string | undefined; activity: string | undefined }[] {
    return this.innermostPorts(portId).map((pid) => {
      const ref = this.ports.get(pid);
      const owner = ref?.iface.owner;
      if (!owner) return { actor: undefined, activity: undefined };
      if (this.activities.has(owner)) return { actor: this.activities.get(owner)!.owner, activity: owner };
      return { actor: owner, activity: undefined };
    });
  }
}

export const NODE_LABEL: Record<ScenarioNode["type"], string> = {
  start: "Start-Stimulus",
  stop: "Stopp-Stimulus",
  and: "AND-Operator",
  or: "OR-Operator",
};

export const ACTOR_KIND_LABEL: Record<Actor["kind"], string> = {
  actor: "Akteur",
  marketSegment: "Marktsegment",
  compositeActor: "Composite Actor",
};

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const arr = m.get(k);
  if (arr) arr.push(v);
  else m.set(k, [v]);
}
