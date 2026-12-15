import ELK from "elkjs/lib/elk.bundled.js";
import type { ElkExtendedEdge, ElkNode, ElkPort } from "elkjs/lib/elk-api.js";
import type { Actor, E3Model, ScenarioNode, ValueInterface, ValuePort } from "../schema/model.js";
import type { E3Layout } from "../schema/layout.js";
import { ModelIndex } from "../model/modelIndex.js";
import { arialMeasurer, wrapText, type TextMeasurer } from "./text.js";
import type {
  BoxGeom,
  ExchangeGeom,
  Geometry,
  LineGeom,
  OvalGeom,
  Point,
  PortGeom,
  Rect,
  ScenarioNodeGeom,
  Side,
  TextBlock,
} from "./geometry.js";

/**
 * Layout in zwei Ebenen:
 * 1. Innen (eigener deterministischer Code): Aktivitäten in Akteuren, Akteure in Composite Actors,
 *    Schnittstellen-Ovale auf den Rändern, Ports, Szenario innerhalb der Aktivitäten.
 *    Ports einer Kette (Composite → Akteur → Aktivität) liegen auf einer Höhe, die Verbindungen sind waagerecht.
 * 2. Außen (elkjs, layered/orthogonal): Anordnung der obersten Kästen und Führung der Austauschlinien.
 * Das LLM liefert nie Koordinaten; alles hier ist aus dem Modell abgeleitet.
 */

export const LAYOUT = {
  PP: 28, // Port-Abstand in senkrechten Ovalen
  OW: 14, // Ovalbreite
  OG: 12, // Abstand zwischen Ovalen auf derselben Seite
  RING: 44, // Abstand Akteur-Rand ↔ Aktivitäts-Rand auf Seiten mit Ovalen
  PAD: 14,
  GAP: 22, // Abstand gestapelter Kästen
  GAP_INT: 84, // Abstand, wenn zwischen den Kästen interne Austausche laufen
  COLW: 34, // Spaltenbreite im Szenario
  ROWV: 34, // Zeilenabstand im Szenario bei Ovalen oben/unten
  SEG: 8, // Versatz der hinteren Rechtecke beim Marktsegment
  ACT_FONT: 13,
  ACT_LH: 16,
  ACTOR_FONT: 14,
  ACTOR_LH: 18,
  EX_FONT: 12,
  STIM_R: 9,
  MIN_ACT_W: 130,
  MIN_ACTOR_W: 150,
};
const L = LAYOUT;

export interface LayoutOptions {
  measurer?: TextMeasurer;
  /** vorheriges Layout: fixierte (pinned) oberste Kästen behalten ihre Position */
  previous?: E3Layout;
}

export interface LayoutResult {
  geometry: Geometry;
  layout: E3Layout;
}

interface Frag {
  boxes: BoxGeom[];
  ovals: OvalGeom[];
  ports: PortGeom[];
  scenarioNodes: ScenarioNodeGeom[];
}

const elk = new ELK();

export async function layoutModel(model: E3Model, opts: LayoutOptions = {}): Promise<LayoutResult> {
  const m = opts.measurer ?? arialMeasurer;
  const ix = new ModelIndex(model);

  // ------------------------------------------------------------------ Struktur
  const parentOf = (ownerId: string): string | undefined => {
    const act = ix.activities.get(ownerId);
    if (act) return act.owner;
    return ix.compositeOf.get(ownerId);
  };
  const ancestry = (ownerId: string): string[] => {
    const r = [ownerId];
    let c: string | undefined = ownerId;
    while ((c = parentOf(c)) && r.length < 10) r.push(c);
    return r;
  };
  const unitOf = (ownerId: string) => ancestry(ownerId).at(-1)!;
  const children = (id: string): string[] => {
    const a = ix.actors.get(id);
    if (!a) return [];
    if (a.kind === "compositeActor") return (a.members ?? []).filter((x) => ix.actors.has(x));
    return (ix.activitiesByOwner.get(id) ?? []).map((v) => v.id);
  };
  const units = model.actors.filter((a) => !ix.compositeOf.has(a.id)).map((a) => a.id);

  const chainTop = (pid: string): string => {
    let c = pid;
    for (let k = 0; k < 10; k++) {
      const up = ix.linksByInner.get(c)?.[0];
      if (!up) break;
      c = up.outer;
    }
    return c;
  };
  const chainDown = (pid: string): string[] => {
    const r: string[] = [pid];
    let frontier = [pid];
    for (let k = 0; k < 10 && frontier.length; k++) {
      frontier = frontier.flatMap((p) => (ix.linksByOuter.get(p) ?? []).map((l) => l.inner));
      r.push(...frontier);
    }
    return r;
  };
  const exchangeOfChain = (pid: string) => ix.exchangesByPort.get(chainTop(pid))?.[0];
  const exIndex = new Map(model.exchanges.map((e, i) => [e.id, i]));
  const portKey = (p: ValuePort) => {
    const e = exchangeOfChain(p.id);
    return e ? exIndex.get(e.id)! : 1e6;
  };
  const voLabel = (voId: string) => {
    const o = ix.valueObjects.get(voId);
    return o ? (o.category ? `${o.name} [${o.category}]` : o.name) : voId;
  };
  const ownerOfPort = (pid: string) => ix.ports.get(pid)?.iface.owner ?? "";

  // ------------------------------------------------------------------ Reihenfolge der obersten Kästen
  // Richtung: wer den Pfad in eine Verbindung hineinträgt (Nachfrager), steht links vom Anbieter.
  const unitEdges = new Map<string, Set<string>>();
  const addUE = (a: string, b: string) => {
    if (a === b) return;
    const s = unitEdges.get(a) ?? new Set();
    s.add(b);
    unitEdges.set(a, s);
  };
  const ifaceComp = new Map<string, string>();
  {
    // Verbindungskomponenten über Austausche + portLinks
    const parent = new Map<string, string>();
    const find = (x: string): string => (parent.get(x) === x ? x : find(parent.get(x)!));
    for (const id of ix.interfaces.keys()) parent.set(id, id);
    for (const id of ix.interfaces.keys())
      for (const o of ix.connectedInterfaces(id)) {
        const a = find(id);
        const b = find(o);
        if (a !== b) parent.set(b, a);
      }
    for (const id of ix.interfaces.keys()) ifaceComp.set(id, find(id));
  }
  const compMembers = new Map<string, string[]>();
  for (const [i, c] of ifaceComp) compMembers.set(c, [...(compMembers.get(c) ?? []), i]);
  const compHasRequester = new Set<string>();
  for (const e of model.scenario?.edges ?? []) {
    const iface = ix.interfaces.get(e.to);
    if (!iface) continue;
    const c = ifaceComp.get(iface.id)!;
    const u = unitOf(iface.owner);
    for (const j of compMembers.get(c) ?? []) addUE(u, unitOf(ix.interfaces.get(j)!.owner));
    compHasRequester.add(c);
  }
  const actorOrder = new Map(model.actors.map((a, i) => [a.id, i]));
  for (const e of model.exchanges) {
    const a = ix.ports.get(e.from);
    const b = ix.ports.get(e.to);
    if (!a || !b) continue;
    if (compHasRequester.has(ifaceComp.get(a.iface.id)!)) continue;
    const ua = unitOf(a.iface.owner);
    const ub = unitOf(b.iface.owner);
    if (ua === ub) continue;
    (actorOrder.get(ua)! <= actorOrder.get(ub)! ? addUE : (x: string, y: string) => addUE(y, x))(ua, ub);
  }
  // Zyklen brechen (DFS in Modellreihenfolge), dann längster Pfad
  const dag = new Map<string, string[]>();
  {
    const state = new Map<string, number>();
    const visit = (u: string) => {
      state.set(u, 1);
      for (const v of unitEdges.get(u) ?? []) {
        const s = state.get(v) ?? 0;
        if (s === 1) continue; // Rückwärtskante weglassen
        dag.set(u, [...(dag.get(u) ?? []), v]);
        if (s === 0) visit(v);
      }
      state.set(u, 2);
    };
    for (const u of units) if (!state.get(u)) visit(u);
  }
  const layer = new Map<string, number>();
  {
    const indeg = new Map(units.map((u) => [u, 0]));
    for (const vs of dag.values()) for (const v of vs) indeg.set(v, (indeg.get(v) ?? 0) + 1);
    const q = units.filter((u) => indeg.get(u) === 0);
    for (const u of q) layer.set(u, 0);
    while (q.length) {
      const u = q.shift()!;
      for (const v of dag.get(u) ?? []) {
        layer.set(v, Math.max(layer.get(v) ?? 0, layer.get(u)! + 1));
        indeg.set(v, indeg.get(v)! - 1);
        if (indeg.get(v) === 0) q.push(v);
      }
    }
    for (const u of units) if (!layer.has(u)) layer.set(u, 0);
  }

  // ------------------------------------------------------------------ Seiten der Schnittstellen
  const childIndex = (parent: string, child: string) => children(parent).indexOf(child);
  /** Seite einer Port-Kette: E/W nach außen, N/S bei internen Austauschen (oberes Kind → S). */
  const chainSide = (pid: string): Side | undefined => {
    const top = chainTop(pid);
    const ex = ix.exchangesByPort.get(top)?.[0];
    if (!ex) return undefined;
    const other = ex.from === top ? ex.to : ex.from;
    const oa = ownerOfPort(top);
    const ob = ownerOfPort(other);
    const ua = unitOf(oa);
    const ub = unitOf(ob);
    if (ua !== ub) {
      const la = layer.get(ua)!;
      const lb = layer.get(ub)!;
      if (la !== lb) return lb > la ? "E" : "W";
      return actorOrder.get(ub)! > actorOrder.get(ua)! ? "E" : "W";
    }
    const A = ancestry(oa);
    const B = ancestry(ob);
    const lca = A.find((x) => B.includes(x));
    if (!lca) return "E";
    const ca = A[A.indexOf(lca) - 1];
    const cb = B[B.indexOf(lca) - 1];
    if (!ca || !cb || ca === cb) return "E";
    return childIndex(lca, ca) < childIndex(lca, cb) ? "S" : "N";
  };
  const ifaceSide = new Map<string, Side>();
  for (const i of model.interfaces) {
    const votes = new Map<Side, number>();
    for (const p of i.ports) {
      const s = chainSide(p.id);
      if (s) votes.set(s, (votes.get(s) ?? 0) + 1);
    }
    let best: Side = "E";
    let n = -1;
    for (const s of ["E", "W", "S", "N"] as Side[])
      if ((votes.get(s) ?? 0) > n) {
        n = votes.get(s) ?? 0;
        best = s;
      }
    ifaceSide.set(i.id, best);
  }
  const ifacesOn = (owner: string, side: Side) =>
    (ix.interfacesByOwner.get(owner) ?? []).filter((i) => ifaceSide.get(i.id) === side);
  const sortedPorts = (i: ValueInterface) => [...i.ports].sort((a, b) => portKey(a) - portKey(b));

  /** Kinder, zwischen denen interne Austausche laufen → größerer Abstand. */
  const internalGaps = (parent: string): Set<number> => {
    const res = new Set<number>();
    const ch = children(parent);
    for (const e of model.exchanges) {
      const A = ancestry(ownerOfPort(e.from));
      const B = ancestry(ownerOfPort(e.to));
      const ia = A.indexOf(parent);
      const ib = B.indexOf(parent);
      if (ia < 1 || ib < 1) continue;
      const a = ch.indexOf(A[ia - 1]!);
      const b = ch.indexOf(B[ib - 1]!);
      if (a < 0 || b < 0 || a === b) continue;
      for (let k = Math.min(a, b); k < Math.max(a, b); k++) res.add(k);
    }
    return res;
  };

  /** Breite eines Port-Platzes in waagerechten Ovalen: Linie links, Beschriftung rechts daneben. */
  const pitchX = (p: ValuePort) => {
    const e = exchangeOfChain(p.id);
    const w = e ? m.width(voLabel(e.valueObject), L.EX_FONT, false) : 0;
    return Math.max(34, Math.ceil(w) + 24);
  };
  const stackH = (list: ValueInterface[]) =>
    list.reduce((s, i) => s + i.ports.length * L.PP, 0) + L.OG * Math.max(0, list.length - 1);
  const rowW = (list: ValueInterface[]) =>
    list.reduce((s, i) => s + i.ports.reduce((t, p) => t + pitchX(p), 0), 0) + L.OG * Math.max(0, list.length - 1);

  // ------------------------------------------------------------------ Geometrie-Sammlung
  const portPos = new Map<string, Point>();
  const ovalById = new Map<string, OvalGeom>();
  const boxById = new Map<string, BoxGeom>();
  const unitFrag = new Map<string, Frag>();
  let frag: Frag = { boxes: [], ovals: [], ports: [], scenarioNodes: [] };

  const pointing = (side: Side, dir: "in" | "out"): Side => {
    const out = dir === "out";
    switch (side) {
      case "E":
        return out ? "E" : "W";
      case "W":
        return out ? "W" : "E";
      case "N":
        return out ? "N" : "S";
      case "S":
        return out ? "S" : "N";
    }
  };
  const addPort = (i: ValueInterface, p: ValuePort, x: number, y: number) => {
    portPos.set(p.id, { x, y });
    frag.ports.push({ id: p.id, ifaceId: i.id, x, y, pointing: pointing(ifaceSide.get(i.id)!, p.direction) });
  };
  const addOval = (i: ValueInterface, r: Rect) => {
    // Verbindungspunkt auf dem Rand des Ovals, der ins Innere des Besitzers zeigt, mittig (Ü05 S. 16)
    const side = ifaceSide.get(i.id)!;
    const cx = r.x + r.w / 2;
    const cy = r.y + r.h / 2;
    const dot =
      side === "E" ? { x: r.x, y: cy } : side === "W" ? { x: r.x + r.w, y: cy } : side === "N" ? { x: cx, y: r.y + r.h } : { x: cx, y: r.y };
    const o: OvalGeom = { id: i.id, owner: i.owner, side, ...r, dot };
    frag.ovals.push(o);
    ovalById.set(i.id, o);
  };
  /** x eines bereits platzierten Ports der Gegenseite bzw. der eigenen Kette (für senkrechte Ausrichtung). */
  const partnerX = (pid: string): number | undefined => {
    for (const q of chainDown(pid)) if (portPos.has(q) && q !== pid) return portPos.get(q)!.x;
    const top = chainTop(pid);
    const ex = ix.exchangesByPort.get(top)?.[0];
    if (!ex) return undefined;
    const other = ex.from === top ? ex.to : ex.from;
    for (const q of chainDown(other)) if (portPos.has(q)) return portPos.get(q)!.x;
    return undefined;
  };

  /** Ovale auf einer senkrechten Seite (E/W) stapeln, beginnend bei y0. */
  const placeVerticalStack = (list: ValueInterface[], cx: number, y0: number) => {
    let y = y0;
    for (const i of list) {
      const ps = sortedPorts(i);
      addOval(i, { x: cx - L.OW / 2, y, w: L.OW, h: ps.length * L.PP });
      ps.forEach((p, k) => addPort(i, p, cx, y + L.PP / 2 + k * L.PP));
      y += ps.length * L.PP + L.OG;
    }
  };
  /** Ovale auf einer waagerechten Seite (N/S), ausgerichtet an bereits platzierten Partnern. */
  const placeHorizontalRow = (list: ValueInterface[], cy: number, x0: number) => {
    let cursor = x0;
    for (const i of list) {
      const ps = sortedPorts(i);
      const xs: number[] = [];
      for (const p of ps) {
        const want = partnerX(p.id);
        const x = Math.max(cursor + 10, want ?? cursor + 10);
        xs.push(x);
        cursor = x + pitchX(p) - 10;
      }
      const left = xs[0]! - 10;
      const right = xs.at(-1)! + 10;
      addOval(i, { x: left, y: cy - L.OW / 2, w: right - left, h: L.OW });
      ps.forEach((p, k) => addPort(i, p, xs[k]!, cy));
      cursor += L.OG;
    }
    return cursor;
  };
  /** Ovale auf dem Rand eines Akteurs/Composite, ausgerichtet an den inneren Ports der Kette. */
  const placeLinkedVertical = (list: ValueInterface[], cx: number, yFree: number) => {
    let free = yFree;
    for (const i of list) {
      const ps = sortedPorts(i);
      const ys: (number | undefined)[] = ps.map((p) => {
        for (const q of chainDown(p.id)) if (q !== p.id && portPos.has(q)) return portPos.get(q)!.y;
        return undefined;
      });
      const known = ys.filter((y): y is number => y !== undefined);
      let next = known.length ? Math.max(...known) + L.PP : free + L.PP / 2;
      const final = ys.map((y) => {
        if (y !== undefined) return y;
        const v = next;
        next += L.PP;
        return v;
      });
      const top = Math.min(...final) - L.PP / 2;
      const bot = Math.max(...final) + L.PP / 2;
      addOval(i, { x: cx - L.OW / 2, y: top, w: L.OW, h: bot - top });
      ps.forEach((p, k) => addPort(i, p, cx, final[k]!));
      free = Math.max(free, bot + L.OG);
    }
    return free;
  };

  // ------------------------------------------------------------------ Szenario in einer Aktivität
  const scen = model.scenario;
  const sNodesByAct = new Map<string, ScenarioNode[]>();
  for (const n of scen?.nodes ?? []) sNodesByAct.set(n.owner, [...(sNodesByAct.get(n.owner) ?? []), n]);
  const sSucc = new Map<string, string[]>();
  const sPred = new Map<string, string[]>();
  for (const e of scen?.edges ?? []) {
    sSucc.set(e.from, [...(sSucc.get(e.from) ?? []), e.to]);
    sPred.set(e.to, [...(sPred.get(e.to) ?? []), e.from]);
  }
  const opSize = (id: string) => {
    const n = Math.max((sSucc.get(id) ?? []).length, (sPred.get(id) ?? []).length, 2);
    return { w: 24, h: (n - 1) * 16 + 12 };
  };
  const nodeH = (id: string) => {
    const t = ix.scenarioNodes.get(id)!.type;
    return t === "start" || t === "stop" ? 26 : opSize(id).h;
  };

  /**
   * Legt die Szenarioknoten einer Aktivität. anchors: Verbindungspunkte der eigenen Schnittstellen.
   * Liefert Knotengeometrie und die benötigte Unterkante.
   */
  const layoutScenario = (actId: string, box: Rect, headerH: number, anchors: Map<string, { p: Point; side: Side }>) => {
    const nodes = sNodesByAct.get(actId) ?? [];
    const res: ScenarioNodeGeom[] = [];
    if (!nodes.length) return { nodes: res, bottom: box.y };
    const local = new Set([...nodes.map((n) => n.id), ...anchors.keys()]);
    const succ = (id: string) => (sSucc.get(id) ?? []).filter((x) => local.has(x));
    const pred = (id: string) => (sPred.get(id) ?? []).filter((x) => local.has(x));
    const memoUp = new Map<string, { d: number; a: string } | null>();
    const up = (id: string, depth = 0): { d: number; a: string } | null => {
      if (anchors.has(id)) return { d: 0, a: id };
      if (memoUp.has(id)) return memoUp.get(id)!;
      if (depth > 50) return null;
      let best: { d: number; a: string } | null = null;
      for (const s of succ(id)) {
        const r = up(s, depth + 1);
        if (r && (!best || r.d + 1 > best.d)) best = { d: r.d + 1, a: r.a };
      }
      memoUp.set(id, best);
      return best;
    };
    const memoDown = new Map<string, { d: number; a: string } | null>();
    const down = (id: string, depth = 0): { d: number; a: string } | null => {
      if (anchors.has(id)) return { d: 0, a: id };
      if (memoDown.has(id)) return memoDown.get(id)!;
      if (depth > 50) return null;
      let best: { d: number; a: string } | null = null;
      for (const s of pred(id)) {
        const r = down(s, depth + 1);
        if (r && (!best || r.d + 1 > best.d)) best = { d: r.d + 1, a: r.a };
      }
      memoDown.set(id, best);
      return best;
    };
    const inward = (side: Side): Point =>
      side === "E" ? { x: -1, y: 0 } : side === "W" ? { x: 1, y: 0 } : side === "N" ? { x: 0, y: 1 } : { x: 0, y: -1 };
    const pos = new Map<string, Point>();
    const flowOf = new Map<string, "E" | "W">();
    for (const [id, a] of anchors) pos.set(id, a.p);
    const upNodes = nodes.filter((n) => up(n.id)).sort((a, b) => up(a.id)!.d - up(b.id)!.d);
    const downNodes = nodes.filter((n) => !up(n.id) && down(n.id)).sort((a, b) => down(a.id)!.d - down(b.id)!.d);
    const freeNodes = nodes.filter((n) => !up(n.id) && !down(n.id));
    const cx = box.x + box.w / 2;
    const placeRel = (id: string, r: { d: number; a: string }, sign: 1 | -1, neigh: string[]) => {
      const a = anchors.get(r.a)!;
      const v = inward(a.side);
      let x: number;
      let y: number;
      if (v.x !== 0) {
        x = a.p.x + v.x * r.d * L.COLW + v.x * 10;
        const ys = neigh.map((n) => pos.get(n)?.y).filter((y): y is number => y !== undefined);
        y = ys.length ? ys.reduce((s, t) => s + t, 0) / ys.length : a.p.y;
      } else {
        // Oval oben/unten: Knoten senkrecht ins Innere, damit der Pfad gerade vom Verbindungspunkt
        // weggeht und nicht am Rand des Ovals entlangläuft
        x = a.p.x;
        y = a.p.y + v.y * r.d * L.ROWV;
      }
      pos.set(id, { x, y });
      const toward = v.x !== 0 ? (v.x < 0 ? "E" : "W") : a.p.x > cx ? "E" : "W";
      flowOf.set(id, sign === 1 ? toward : toward === "E" ? "W" : "E");
    };
    for (const n of upNodes) placeRel(n.id, up(n.id)!, 1, succ(n.id));
    for (const n of downNodes) placeRel(n.id, down(n.id)!, -1, pred(n.id));
    freeNodes.forEach((n, k) => {
      pos.set(n.id, { x: box.x + 24 + k * L.COLW, y: box.y + headerH + 20 });
      flowOf.set(n.id, "E");
    });
    // Überlappungen in einer Spalte auflösen, Mindestabstand von der Beschriftung
    const ids = nodes.map((n) => n.id);
    const minY = box.y + headerH + 4;
    ids.sort((a, b) => pos.get(a)!.y - pos.get(b)!.y);
    for (let i = 0; i < ids.length; i++) {
      const a = ids[i]!;
      const pa = pos.get(a)!;
      pa.y = Math.max(pa.y, minY + nodeH(a) / 2);
      for (let j = 0; j < i; j++) {
        const b = ids[j]!;
        const pb = pos.get(b)!;
        if (Math.abs(pa.x - pb.x) < L.COLW * 0.8) {
          const need = (nodeH(a) + nodeH(b)) / 2 + 8;
          if (pa.y - pb.y < need) pa.y = pb.y + need;
        }
      }
    }
    let bottom = box.y;
    for (const n of nodes) {
      const p = pos.get(n.id)!;
      const flow = flowOf.get(n.id)!;
      const f = flow === "E" ? 1 : -1;
      bottom = Math.max(bottom, p.y + nodeH(n.id) / 2);
      if (n.type === "start" || n.type === "stop") {
        res.push({ id: n.id, type: n.type, x: p.x, y: p.y, root: { ...p }, leaves: [], join: false, flow });
        continue;
      }
      const ins = sPred.get(n.id) ?? [];
      const outs = sSucc.get(n.id) ?? [];
      const join = ins.length >= 2;
      const k = Math.max(join ? ins.length : outs.length, 1);
      const leaves: Point[] = [];
      // UND: Punkte direkt neben dem Balken (ohne Verbindungsstriche); ODER: kleiner Baum
      const d = n.type === "and" ? 5 : 10;
      for (let i = 0; i < k; i++) leaves.push({ x: p.x + (join ? -d : d) * f, y: p.y - ((k - 1) * 16) / 2 + i * 16 });
      res.push({ id: n.id, type: n.type, x: p.x, y: p.y, root: { x: p.x + (join ? d : -d) * f, y: p.y }, leaves, join, flow });
    }
    return { nodes: res, bottom };
  };

  // ------------------------------------------------------------------ Messen
  interface Measure {
    w: number;
    h: number;
    /** zusätzlicher Platz links/unten (Marktsegment) */
    decor: number;
    header: TextBlock;
    headerH: number;
  }
  const measured = new Map<string, Measure>();
  const textBlock = (text: string, maxW: number, size: number, lh: number, bold: boolean): TextBlock => {
    const w = wrapText(m, text, maxW, size, bold, 3);
    return { lines: w.lines, x: 0, y: 0, size, lineHeight: lh, bold, anchor: "start", ...(w.truncated ? { full: text } : {}) };
  };
  const blockW = (t: TextBlock) => Math.max(0, ...t.lines.map((l) => m.width(l, t.size, t.bold)));

  /** vorläufige Anker einer Aktivität in lokalen Koordinaten (für die Höhenschätzung) */
  const measureActivity = (actId: string, name: string): Measure => {
    const header = textBlock(name, 150, L.ACT_FONT, L.ACT_LH, false);
    const headerH = 10 + header.lines.length * L.ACT_LH + 8 + (ifacesOn(actId, "N").length ? 6 : 0);
    const E = ifacesOn(actId, "E");
    const W = ifacesOn(actId, "W");
    const N = ifacesOn(actId, "N");
    const S = ifacesOn(actId, "S");
    let w = Math.max(blockW(header) + 28, rowW(N) + 40, rowW(S) + 40, L.MIN_ACT_W);
    // Szenariobreite: längste Kette
    const nodes = sNodesByAct.get(actId) ?? [];
    w = Math.max(w, (nodes.length ? Math.min(nodes.length, 6) + 1 : 0) * L.COLW + 40);
    let h = Math.max(headerH + Math.max(stackH(E), stackH(W)) + 14, headerH + 40 + (S.length ? 10 : 0));
    // Höhe mit vorläufigen Ankern prüfen
    const anchors = new Map<string, { p: Point; side: Side }>();
    const stackAnchors = (list: ValueInterface[], side: Side, x: number) => {
      let y = headerH;
      for (const i of list) {
        anchors.set(i.id, { p: { x, y: y + (i.ports.length * L.PP) / 2 }, side });
        y += i.ports.length * L.PP + L.OG;
      }
    };
    stackAnchors(E, "E", w);
    stackAnchors(W, "W", 0);
    N.forEach((i, k) => anchors.set(i.id, { p: { x: 40 + k * 60, y: 0 }, side: "N" }));
    S.forEach((i, k) => anchors.set(i.id, { p: { x: 40 + k * 60, y: h }, side: "S" }));
    const sc = layoutScenario(actId, { x: 0, y: 0, w, h }, headerH, anchors);
    h = Math.max(h, sc.bottom + 16);
    return { w, h, decor: 0, header, headerH };
  };

  const measureActor = (a: Actor): Measure => {
    const header = textBlock(a.name, 230, L.ACTOR_FONT, L.ACTOR_LH, true);
    const headerH = 8 + header.lines.length * L.ACTOR_LH + 10 + (ifacesOn(a.id, "N").length ? 6 : 0);
    const decor = a.kind === "marketSegment" ? 2 * L.SEG : 0;
    const ch = children(a.id);
    let w: number;
    let h: number;
    if (ch.length) {
      const ms = ch.map((c) => {
        const r = a.kind === "compositeActor" ? measureActor(ix.actors.get(c)!) : measureActivity(c, ix.activities.get(c)!.name);
        measured.set(c, r);
        return r;
      });
      const innerW = Math.max(...ms.map((r) => r.w + r.decor));
      if (a.kind !== "compositeActor") for (const c of ch) measured.get(c)!.w = innerW;
      const gaps = internalGaps(a.id);
      const leftM = ifacesOn(a.id, "W").length ? L.RING : L.PAD;
      const rightM = ifacesOn(a.id, "E").length ? L.RING : L.PAD;
      w = Math.max(leftM + innerW + rightM, blockW(header) + 24);
      h = headerH + ms.reduce((s, r) => s + r.h + r.decor, 0) + L.PAD;
      for (let k = 0; k < ch.length - 1; k++) h += gaps.has(k) ? L.GAP_INT : L.GAP;
      h += ifacesOn(a.id, "S").length ? 8 : 0;
    } else {
      const E = ifacesOn(a.id, "E");
      const W = ifacesOn(a.id, "W");
      w = Math.max(blockW(header) + 28, rowW(ifacesOn(a.id, "N")) + 40, rowW(ifacesOn(a.id, "S")) + 40, L.MIN_ACTOR_W);
      h = Math.max(headerH + Math.max(stackH(E), stackH(W)) + L.PAD, headerH + 50);
    }
    const r = { w, h, decor, header, headerH };
    measured.set(a.id, r);
    return r;
  };

  // ------------------------------------------------------------------ Platzieren (lokal je Einheit)
  const placeActivity = (actId: string, x: number, y: number) => {
    const ms = measured.get(actId)!;
    const v = ix.activities.get(actId)!;
    const box: BoxGeom = {
      id: actId,
      kind: "activity",
      x,
      y,
      w: ms.w,
      h: ms.h,
      label: { ...ms.header, x: x + 12, y: y + 10 + L.ACT_FONT - 1 + (ifacesOn(actId, "N").length ? 6 : 0) },
    };
    void v;
    frag.boxes.push(box);
    boxById.set(actId, box);
    placeVerticalStack(ifacesOn(actId, "E"), x + ms.w, y + ms.headerH);
    placeVerticalStack(ifacesOn(actId, "W"), x, y + ms.headerH);
    placeHorizontalRow(ifacesOn(actId, "N"), y, x + 20);
    placeHorizontalRow(ifacesOn(actId, "S"), y + ms.h, x + 20);
  };

  /** Marktsegment-Stapel rechts, wenn die Austausche überwiegend von links kommen (Ü05 S. 20) */
  const stackRight = (a: Actor) => a.kind === "marketSegment" && ifacesOn(a.id, "W").length > ifacesOn(a.id, "E").length;
  const placeActor = (a: Actor, x: number, y: number) => {
    const ms = measured.get(a.id)!;
    const box: BoxGeom = {
      id: a.id,
      kind: a.kind,
      x,
      y,
      w: ms.w,
      h: ms.h,
      label: { ...ms.header, x: x + 8, y: y + 8 + L.ACTOR_FONT - 1 + (ifacesOn(a.id, "N").length ? 6 : 0) },
      ...(a.kind === "marketSegment" ? { stack: stackRight(a) ? ("right" as const) : ("left" as const) } : {}),
    };
    frag.boxes.push(box);
    boxById.set(a.id, box);
    const ch = children(a.id);
    const leftM = ifacesOn(a.id, "W").length ? L.RING : L.PAD;
    let cy = y + ms.headerH;
    const gaps = internalGaps(a.id);
    ch.forEach((c, k) => {
      const cm = measured.get(c)!;
      if (a.kind === "compositeActor") {
        const ca = ix.actors.get(c)!;
        placeActor(ca, x + leftM + (stackRight(ca) ? 0 : cm.decor), cy);
      }
      else placeActivity(c, x + leftM, cy);
      cy += cm.h + cm.decor + (gaps.has(k) ? L.GAP_INT : L.GAP);
    });
    const free = y + ms.headerH;
    placeLinkedVertical(ifacesOn(a.id, "E"), x + ms.w, free);
    placeLinkedVertical(ifacesOn(a.id, "W"), x, free);
    placeHorizontalRow(ifacesOn(a.id, "N"), y, x + 20);
    placeHorizontalRow(ifacesOn(a.id, "S"), y + ms.h, x + 20);
  };

  for (const u of units) {
    frag = { boxes: [], ovals: [], ports: [], scenarioNodes: [] };
    const a = ix.actors.get(u)!;
    const ms = measureActor(a);
    placeActor(a, stackRight(a) ? 0 : ms.decor, 0);
    unitFrag.set(u, frag);
  }
  // Szenario nach dem Platzieren (Anker = Ovalmitten)
  for (const u of units) {
    frag = unitFrag.get(u)!;
    for (const b of [...frag.boxes]) {
      if (b.kind !== "activity") continue;
      const anchors = new Map<string, { p: Point; side: Side }>();
      for (const i of ix.interfacesByOwner.get(b.id) ?? []) {
        const o = ovalById.get(i.id);
        if (o?.dot) anchors.set(i.id, { p: o.dot, side: o.side });
      }
      const sc = layoutScenario(b.id, b, measured.get(b.id)!.headerH, anchors);
      frag.scenarioNodes.push(...sc.nodes);
    }
  }

  // ------------------------------------------------------------------ Außen: elkjs
  const unitSize = (u: string) => {
    const ms = measured.get(u)!;
    return { w: ms.w + ms.decor, h: ms.h + ms.decor };
  };
  const external = model.exchanges.filter((e) => {
    const a = ownerOfPort(e.from);
    const b = ownerOfPort(e.to);
    return a && b && unitOf(a) !== unitOf(b);
  });
  const elkPorts = new Map<string, ElkPort[]>();
  const borderPoint = new Map<string, Point>(); // Port-ID → Punkt auf dem Rand der Einheit (lokal)
  for (const e of external) {
    for (const pid of [e.from, e.to]) {
      const u = unitOf(ownerOfPort(pid));
      const p = portPos.get(pid)!;
      const side = ifaceSide.get(ix.ports.get(pid)!.iface.id) === "W" ? "W" : "E";
      const { w } = unitSize(u);
      const bx = side === "E" ? w : 0;
      borderPoint.set(pid, { x: bx, y: p.y });
      elkPorts.set(u, [
        ...(elkPorts.get(u) ?? []),
        { id: `${e.id}:${pid}`, x: bx, y: p.y, width: 0, height: 0, layoutOptions: { "elk.port.side": side === "E" ? "EAST" : "WEST" } },
      ]);
    }
  }
  const reversed = new Set<string>();
  const elkEdges: ElkExtendedEdge[] = external.map((e) => {
    const ua = unitOf(ownerOfPort(e.from));
    const ub = unitOf(ownerOfPort(e.to));
    const rev = layer.get(ua)! > layer.get(ub)! || (layer.get(ua) === layer.get(ub) && ifaceSide.get(ix.ports.get(e.from)!.iface.id) === "W");
    if (rev) reversed.add(e.id);
    const text = voLabel(e.valueObject);
    const s = `${e.id}:${e.from}`;
    const t = `${e.id}:${e.to}`;
    return {
      id: e.id,
      sources: [rev ? t : s],
      targets: [rev ? s : t],
      labels: [{ id: `${e.id}:label`, text, width: Math.ceil(m.width(text, L.EX_FONT, false)) + 4, height: 15 }],
    };
  });
  const graph: ElkNode = {
    id: "root",
    layoutOptions: {
      "elk.algorithm": "layered",
      "elk.direction": "RIGHT",
      "elk.edgeRouting": "ORTHOGONAL",
      "elk.layered.spacing.nodeNodeBetweenLayers": "70",
      "elk.spacing.nodeNode": "40",
      "elk.spacing.edgeEdge": "12",
      "elk.layered.spacing.edgeEdgeBetweenLayers": "12",
      "elk.layered.spacing.edgeNodeBetweenLayers": "16",
      "elk.spacing.edgeLabel": "2",
      "elk.edgeLabels.placement": "CENTER",
      "elk.layered.edgeLabels.sideSelection": "ALWAYS_UP",
      "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
      "elk.padding": "[top=20,left=20,bottom=20,right=20]",
    },
    children: units.map((u) => ({
      id: u,
      width: unitSize(u).w,
      height: unitSize(u).h,
      ports: elkPorts.get(u) ?? [],
      layoutOptions: { "elk.portConstraints": "FIXED_POS" },
    })),
    edges: elkEdges,
  };
  const out = await elk.layout(graph);

  // ------------------------------------------------------------------ Zusammensetzen
  const offset = new Map<string, Point>();
  for (const c of out.children ?? []) offset.set(c.id, { x: c.x ?? 0, y: c.y ?? 0 });
  const pinnedUnits = new Set<string>();
  for (const u of units) {
    const prev = opts.previous?.nodes[u];
    if (prev?.pinned) {
      // gespeichert ist die Position des Kastens; der Fragment-Ursprung kann davon abweichen (z.B. Marktsegment-Stapel)
      const local = unitFrag.get(u)?.boxes.find((b) => b.id === u);
      offset.set(u, { x: prev.x - (local?.x ?? 0), y: prev.y - (local?.y ?? 0) });
      pinnedUnits.add(u);
    }
  }
  const geometry: Geometry = {
    bounds: { x: 0, y: 0, w: 0, h: 0 },
    boxes: [],
    ovals: [],
    ports: [],
    portLinks: [],
    exchanges: [],
    scenarioNodes: [],
    scenarioEdges: [],
  };
  const tp = (p: Point, o: Point): Point => ({ x: p.x + o.x, y: p.y + o.y });
  const unitOfPortCache = (pid: string) => unitOf(ownerOfPort(pid));
  for (const u of units) {
    const o = offset.get(u)!;
    const f = unitFrag.get(u)!;
    for (const b of f.boxes) {
      b.x += o.x;
      b.y += o.y;
      b.label.x += o.x;
      b.label.y += o.y;
      geometry.boxes.push(b);
    }
    for (const ov of f.ovals) {
      ov.x += o.x;
      ov.y += o.y;
      if (ov.dot) ov.dot = tp(ov.dot, o);
      geometry.ovals.push(ov);
    }
    for (const p of f.ports) {
      p.x += o.x;
      p.y += o.y;
      portPos.set(p.id, { x: p.x, y: p.y });
      geometry.ports.push(p);
    }
    for (const n of f.scenarioNodes) {
      n.x += o.x;
      n.y += o.y;
      n.root = tp(n.root, o);
      n.leaves = n.leaves.map((l) => tp(l, o));
      geometry.scenarioNodes.push(n);
    }
  }
  // portLinks: waagerecht/senkrecht zwischen den Ovalen einer Kette
  for (const l of model.portLinks) {
    const a = portPos.get(l.outer);
    const b = portPos.get(l.inner);
    if (a && b) geometry.portLinks.push({ id: `${l.outer}-${l.inner}`, points: ortho(a, b, "h") });
  }
  // Austausche
  const elkEdgeById = new Map((out.edges ?? []).map((e) => [e.id, e]));
  const routeOffsets = new Map<string, { offsets: { seg: number; d: number }[]; n: number }>();
  const rerouteIdx = new Map<string, number>();
  const rerouteCount = new Map<string, number>();
  for (const e of model.exchanges) {
    const ua = unitOfPortCache(e.from);
    const ub = unitOfPortCache(e.to);
    if (ua !== ub && (pinnedUnits.has(ua) || pinnedUnits.has(ub))) {
      const key = [ua, ub].sort().join("|");
      rerouteCount.set(key, (rerouteCount.get(key) ?? 0) + 1);
    }
  }
  for (const e of model.exchanges) {
    const a = portPos.get(e.from);
    const b = portPos.get(e.to);
    if (!a || !b) continue;
    const text = voLabel(e.valueObject);
    const ua = unitOfPortCache(e.from);
    const ub = unitOfPortCache(e.to);
    let pts: Point[];
    let labelPos: { p: Point; anchor: "start" | "middle" } | undefined;
    if (ua === ub) {
      // intern: senkrecht zwischen gestapelten Kästen
      pts = ortho(a, b, "v");
    } else {
      const ba = tp(borderPoint.get(e.from)!, offset.get(ua)!);
      const bb = tp(borderPoint.get(e.to)!, offset.get(ub)!);
      const ee = elkEdgeById.get(e.id);
      const sec = ee?.sections?.[0];
      if (sec && !pinnedUnits.has(ua) && !pinnedUnits.has(ub)) {
        let mid = [sec.startPoint, ...(sec.bendPoints ?? []), sec.endPoint].map((p) => ({ x: p.x, y: p.y }));
        if (reversed.has(e.id)) mid = mid.reverse();
        pts = [a, ...mid, b];
        const lab = ee?.labels?.[0];
        if (lab && lab.x !== undefined && lab.y !== undefined)
          labelPos = { p: { x: lab.x + (lab.width ?? 0) / 2, y: lab.y + (lab.height ?? 0) - 3 }, anchor: "middle" };
      } else {
        // vereinfachte Führung bei verschobenen Kästen: mehrere Linien zwischen denselben Kästen
        // bekommen versetzte senkrechte Abschnitte, damit sie nicht aufeinander liegen
        const key = [ua, ub].sort().join("|");
        const k = rerouteIdx.get(key) ?? 0;
        rerouteIdx.set(key, k + 1);
        const nPair = rerouteCount.get(key) ?? 1;
        const mx = (ba.x + bb.x) / 2 + (k - (nPair - 1) / 2) * 12;
        pts = Math.abs(ba.y - bb.y) < 0.5 ? [a, ba, bb, b] : [a, ba, { x: mx, y: ba.y }, { x: mx, y: bb.y }, bb, b];
      }
    }
    pts = simplify(pts);
    if (!labelPos) labelPos = labelOnLongest(pts);
    // manuell verschobene Abschnitte (nur innere Abschnitte; die Enden bleiben an den Pfeilen)
    const prevEdge = opts.previous?.edges[e.id];
    let applied: { seg: number; d: number }[] | undefined;
    if (prevEdge?.offsets?.length && prevEdge.n === pts.length) {
      applied = [];
      pts = pts.map((p) => ({ ...p }));
      for (const o of prevEdge.offsets) {
        const k = o.seg;
        if (k < 1 || k + 2 > pts.length - 1) continue;
        const p = pts[k]!;
        const q = pts[k + 1]!;
        const vertical = Math.abs(p.x - q.x) < 0.5;
        const lp: Point = labelPos.p;
        const onSeg = vertical
          ? Math.abs(lp.x - p.x) < 16 && lp.y >= Math.min(p.y, q.y) - 16 && lp.y <= Math.max(p.y, q.y) + 16
          : Math.abs(lp.y - p.y) < 16 && lp.x >= Math.min(p.x, q.x) - 16 && lp.x <= Math.max(p.x, q.x) + 16;
        if (vertical) {
          p.x += o.d;
          q.x += o.d;
          if (onSeg) labelPos = { ...labelPos, p: { x: lp.x + o.d, y: lp.y } };
        } else {
          p.y += o.d;
          q.y += o.d;
          if (onSeg) labelPos = { ...labelPos, p: { x: lp.x, y: lp.y + o.d } };
        }
        applied.push(o);
      }
      if (!applied.length) applied = undefined;
    }
    if (applied) routeOffsets.set(e.id, { offsets: applied, n: pts.length });
    geometry.exchanges.push({
      id: e.id,
      points: pts,
      label: { lines: [text], x: labelPos.p.x, y: labelPos.p.y, size: L.EX_FONT, lineHeight: 14, bold: false, anchor: labelPos.anchor },
    });
  }
  // Pfadkanten
  const nodeGeom = new Map(geometry.scenarioNodes.map((n) => [n.id, n]));
  const edgesFrom = new Map<string, { to: string; y: number }[]>();
  const edgesTo = new Map<string, { from: string; y: number }[]>();
  const pointFor = (id: string): Point | undefined => nodeGeom.get(id)?.root ?? ovalById.get(id)?.dot;
  for (const e of scen?.edges ?? []) {
    edgesFrom.set(e.from, [...(edgesFrom.get(e.from) ?? []), { to: e.to, y: pointFor(e.to)?.y ?? 0 }]);
    edgesTo.set(e.to, [...(edgesTo.get(e.to) ?? []), { from: e.from, y: pointFor(e.from)?.y ?? 0 }]);
  }
  const endPoint = (id: string, other: string, outgoing: boolean): Point | undefined => {
    const n = nodeGeom.get(id);
    if (n) {
      if (n.type === "start" || n.type === "stop") return { x: n.x, y: n.y };
      // Fork: Ausgänge an den Blättern, Eingang an der Wurzel; Join umgekehrt
      const useLeaves = n.join ? !outgoing : outgoing;
      if (!useLeaves) return n.root;
      const list = outgoing ? (edgesFrom.get(id) ?? []).map((x) => x.to) : (edgesTo.get(id) ?? []).map((x) => x.from);
      const sorted = [...list].sort((p, q) => (pointFor(p)?.y ?? 0) - (pointFor(q)?.y ?? 0));
      return n.leaves[Math.max(0, sorted.indexOf(other))] ?? n.root;
    }
    return ovalById.get(id)?.dot;
  };
  for (const e of scen?.edges ?? []) {
    const a = endPoint(e.from, e.to, true);
    const b = endPoint(e.to, e.from, false);
    if (!a || !b) continue;
    const ns = (id: string) => {
      const s = ovalById.get(id)?.side;
      return s === "N" || s === "S";
    };
    const pts = ns(e.from) ? ortho(a, b, "v") : ns(e.to) ? ortho(a, b, "h1") : ortho(a, b, "h");
    geometry.scenarioEdges.push({ id: `${e.from}->${e.to}`, from: e.from, to: e.to, points: simplify(pts) });
  }
  // manuell verschobene Beschriftungen (Versatz relativ zur berechneten Position)
  const labelOffsets = opts.previous?.labels ?? {};
  const keptLabels: Record<string, { dx: number; dy: number }> = {};
  const shiftLabel = (id: string, t: { x: number; y: number }) => {
    const o = labelOffsets[id];
    if (!o) return;
    t.x += o.dx;
    t.y += o.dy;
    keptLabels[id] = o;
  };
  for (const b of geometry.boxes) shiftLabel(b.id, b.label);
  for (const ex of geometry.exchanges) shiftLabel(ex.id, ex.label);

  // Grenzen
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  const grow = (x: number, y: number) => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const b of geometry.boxes) {
    const d = b.kind === "marketSegment" ? 2 * L.SEG : 0;
    const right = b.stack === "right";
    grow(b.x - (right ? 0 : d), b.y);
    grow(b.x + b.w + (right ? d : 0), b.y + b.h + d);
  }
  for (const b of geometry.boxes) {
    if (!labelOffsets[b.id]) continue; // verschobene Namen können aus dem Kasten herausragen
    const t = b.label;
    const w = Math.max(...t.lines.map((l) => m.width(l, t.size, t.bold)));
    grow(t.anchor === "middle" ? t.x - w / 2 : t.x, t.y - t.size);
    grow((t.anchor === "middle" ? t.x - w / 2 : t.x) + w, t.y + (t.lines.length - 1) * t.lineHeight + 4);
  }
  for (const o of geometry.ovals) {
    grow(o.x, o.y);
    grow(o.x + o.w, o.y + o.h);
  }
  for (const ex of geometry.exchanges) {
    for (const p of ex.points) grow(p.x, p.y);
    const w = m.width(ex.label.lines[0] ?? "", L.EX_FONT, false);
    const lx = ex.label.anchor === "middle" ? ex.label.x - w / 2 : ex.label.x;
    grow(lx, ex.label.y - 12);
    grow(lx + w, ex.label.y + 3);
  }
  if (!isFinite(x0)) x0 = y0 = x1 = y1 = 0;
  geometry.bounds = { x: x0 - 20, y: y0 - 20, w: x1 - x0 + 40, h: y1 - y0 + 40 };

  // ------------------------------------------------------------------ Layout-Daten (zweite Datenebene)
  const layout: E3Layout = { modelId: model.id, nodes: {}, interfaces: {}, edges: {} };
  for (const b of geometry.boxes)
    layout.nodes[b.id] = { x: b.x, y: b.y, w: b.w, h: b.h, pinned: pinnedUnits.has(b.id) };
  for (const n of geometry.scenarioNodes) layout.nodes[n.id] = { x: n.x, y: n.y, w: 0, h: 0, pinned: false };
  for (const i of model.interfaces) {
    const owner = i.owner;
    const sameSide = (ix.interfacesByOwner.get(owner) ?? []).filter((j) => ifaceSide.get(j.id) === ifaceSide.get(i.id));
    layout.interfaces[i.id] = { side: ifaceSide.get(i.id)!, order: sameSide.indexOf(i), pinned: false };
  }
  for (const ex of geometry.exchanges) {
    const ro = routeOffsets.get(ex.id);
    layout.edges[ex.id] = { bendPoints: ex.points.slice(1, -1), ...(ro ?? {}) };
  }
  if (Object.keys(keptLabels).length) layout.labels = keptLabels;
  return { geometry, layout };
}

/** Orthogonale Verbindung: h = waagerecht–senkrecht–waagerecht, v = senkrecht–waagerecht–senkrecht, h1 = erst waagerecht, dann senkrecht. */
export function ortho(a: Point, b: Point, mode: "h" | "v" | "h1"): Point[] {
  if (Math.abs(a.x - b.x) < 0.5 || Math.abs(a.y - b.y) < 0.5) return [a, b];
  if (mode === "h1") return [a, { x: b.x, y: a.y }, b];
  if (mode === "h") {
    const mx = (a.x + b.x) / 2;
    return [a, { x: mx, y: a.y }, { x: mx, y: b.y }, b];
  }
  const my = (a.y + b.y) / 2;
  return [a, { x: a.x, y: my }, { x: b.x, y: my }, b];
}

/** Entfernt doppelte und kollineare Zwischenpunkte. */
export function simplify(pts: Point[]): Point[] {
  const r: Point[] = [];
  for (const p of pts) {
    const last = r.at(-1);
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    r.push({ x: p.x, y: p.y });
    while (r.length >= 3) {
      const [a, b, c] = r.slice(-3) as [Point, Point, Point];
      const col = (Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - c.x) < 0.01) || (Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - c.y) < 0.01);
      if (!col) break;
      r.splice(r.length - 2, 1);
    }
  }
  return r;
}

/** Labelposition über dem längsten waagerechten Segment (bzw. rechts neben dem längsten senkrechten). */
export function labelOnLongest(pts: Point[]): { p: Point; anchor: "start" | "middle" } {
  let best: { len: number; p: Point; anchor: "start" | "middle" } | null = null;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const horiz = Math.abs(a.y - b.y) < 0.5;
    const len = Math.hypot(a.x - b.x, a.y - b.y) * (horiz ? 1.5 : 1);
    const p = horiz ? { x: (a.x + b.x) / 2, y: a.y - 4 } : { x: a.x + 6, y: (a.y + b.y) / 2 + 4 };
    if (!best || len > best.len) best = { len, p, anchor: horiz ? "middle" : "start" };
  }
  return best ? { p: best.p, anchor: best.anchor } : { p: pts[0] ?? { x: 0, y: 0 }, anchor: "middle" };
}
