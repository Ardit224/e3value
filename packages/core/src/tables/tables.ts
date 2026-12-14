import type { E3Model, ValueInterface } from "../schema/model.js";
import { ACTOR_KIND_LABEL, ModelIndex } from "../model/modelIndex.js";
import { buildPathGraph, elementsOf, reachableFrom } from "../model/pathGraph.js";

export interface Table {
  id: "akteure" | "aktivitaeten" | "wertobjekte" | "schnittstellen" | "austausche" | "szenario" | "pfade";
  title: string;
  columns: string[];
  rows: string[][];
}

export type BundlingKind = "supply" | "customer";
export interface BundlingInfo {
  kind: BundlingKind;
  /** "struktur" = aus der Schnittstellenstruktur abgeleitet, "angegeben" = im Modell annotiert */
  sources: ("struktur" | "angegeben")[];
}

const BUNDLING_LABEL: Record<BundlingKind, string> = { supply: "Supply-Side", customer: "Customer-Side" };

/**
 * Leitet Bündelung aus der Struktur ab (NOTATION.md §3, „eine Schnittstelle gruppiert mehrere Wertangebote“):
 * supply   = die Ports der Schnittstelle enden auf der eigenen Seite in ≥ 2 verschiedenen Aktivitäten/Mitgliedern
 *            (Außen-Oval am Akteur → mehrere Innen-Ovale),
 * customer = die Ports enden auf der eigenen Seite an einer Stelle, auf der Gegenseite aber in ≥ 2 verschiedenen.
 * Zusätzlich wird eine ausdrückliche Annotation (bundling) übernommen.
 */
export function bundlingOf(ix: ModelIndex, iface: ValueInterface): BundlingInfo[] {
  const key = (o: { actor: string | undefined; activity: string | undefined }) => `${o.actor ?? "?"}|${o.activity ?? ""}`;
  const own = new Set<string>();
  const counter = new Set<string>();
  for (const p of iface.ports) {
    for (const o of ix.effectiveOwners(p.id)) own.add(key(o));
    for (const e of ix.exchangesByPort.get(p.id) ?? [])
      for (const o of ix.effectiveOwners(e.from === p.id ? e.to : e.from)) counter.add(key(o));
  }
  const res = new Map<BundlingKind, BundlingInfo>();
  const add = (kind: BundlingKind, src: "struktur" | "angegeben") => {
    const b = res.get(kind) ?? { kind, sources: [] };
    if (!b.sources.includes(src)) b.sources.push(src);
    res.set(kind, b);
  };
  if (own.size >= 2) add("supply", "struktur");
  else if (counter.size >= 2) add("customer", "struktur");
  if (iface.bundling) add(iface.bundling, "angegeben");
  return [...res.values()];
}

/** „Akteur (Aktivität)“ am innersten Ende eines Ports; bei Bündeln mehrere, durch „/“ getrennt. */
function endpointLabel(ix: ModelIndex, portId: string): string {
  const labels = ix.effectiveOwners(portId).map(({ actor, activity }) =>
    actor ? (activity ? `${ix.label(actor)} (${ix.label(activity)})` : ix.label(actor)) : "?",
  );
  return [...new Set(labels)].join(" / ");
}

function ifaceOwnerLabel(ix: ModelIndex, iface: ValueInterface): string {
  const a = ix.activities.get(iface.owner);
  if (a) return `${ix.label(a.owner)} (${a.name})`;
  const inner = new Set<string>();
  for (const p of iface.ports)
    for (const { activity } of ix.effectiveOwners(p.id)) if (activity) inner.add(ix.label(activity));
  return inner.size ? `${ix.label(iface.owner)} (${[...inner].join(", ")})` : ix.label(iface.owner);
}

/** Erzeugt die Tabellen aus einem (validierten) Modell. Das Modell ist die einzige Quelle. */
export function buildTables(model: E3Model): Table[] {
  const ix = new ModelIndex(model);
  const tables: Table[] = [];

  tables.push({
    id: "akteure",
    title: "Akteure und Marktsegmente",
    columns: ["Name", "Art", "Zugehörigkeit", "Wertaktivitäten"],
    rows: model.actors.map((a) => [
      a.name,
      ACTOR_KIND_LABEL[a.kind],
      a.kind === "compositeActor"
        ? `Mitglieder: ${(a.members ?? []).map((m) => ix.label(m)).join(", ")}`
        : ix.compositeOf.has(a.id)
          ? `Teil von ${ix.label(ix.compositeOf.get(a.id)!)}`
          : "",
      (ix.activitiesByOwner.get(a.id) ?? []).map((v) => v.name).join(", "),
    ]),
  });

  tables.push({
    id: "aktivitaeten",
    title: "Wertaktivitäten",
    columns: ["Wertaktivität", "Akteur", "Schnittstellen"],
    rows: model.activities.map((v) => [v.name, ix.label(v.owner), String((ix.interfacesByOwner.get(v.id) ?? []).length)]),
  });

  tables.push({
    id: "wertobjekte",
    title: "Wertobjekte",
    columns: ["Wertobjekt", "Kategorie", "Austausche"],
    rows: model.valueObjects.map((o) => [
      o.name,
      o.category ?? "",
      String(model.exchanges.filter((e) => e.valueObject === o.id).length),
    ]),
  });

  // Nur Schnittstellen mit Austauschen (äußere Ebene); die inneren Aktivitäts-Ovale stehen in Klammern.
  tables.push({
    id: "schnittstellen",
    title: "Wertschnittstellen",
    columns: ["Besitzer", "gibt (Out)", "erhält (In)", "Bündelung"],
    rows: model.interfaces
      .filter((i) => i.ports.some((p) => (ix.exchangesByPort.get(p.id) ?? []).length > 0))
      .map((i) => [
        ifaceOwnerLabel(ix, i),
        i.ports.filter((p) => p.direction === "out").map((p) => ix.label(p.valueObject)).join(", "),
        i.ports.filter((p) => p.direction === "in").map((p) => ix.label(p.valueObject)).join(", "),
        bundlingOf(ix, i)
          .map((b) => `${BUNDLING_LABEL[b.kind]} (${b.sources.join(", ")})`)
          .join("; "),
      ]),
  });

  tables.push({
    id: "austausche",
    title: "Wertaustausche",
    columns: ["von", "an", "Wertobjekt"],
    rows: model.exchanges.map((e) => [endpointLabel(ix, e.from), endpointLabel(ix, e.to), valueObjectLabel(ix, e.valueObject)]),
  });

  const sc = model.scenario;
  if (sc && sc.nodes.length) {
    const inDeg = new Map<string, number>();
    for (const e of sc.edges) inDeg.set(e.to, (inDeg.get(e.to) ?? 0) + 1);
    tables.push({
      id: "szenario",
      title: "Wertszenario: Stimuli und Operatoren",
      columns: ["Element", "Wertaktivität", "Akteur", "Hinweis"],
      rows: sc.nodes.map((n) => {
        const kind =
          n.type === "start"
            ? "Start-Stimulus"
            : n.type === "stop"
              ? "Stopp-Stimulus"
              : `${n.type.toUpperCase()}-${(inDeg.get(n.id) ?? 0) >= 2 ? "Join" : "Fork"}`;
        return [kind, ix.label(n.owner), ix.label(ix.actorOf(n.owner) ?? ""), n.implicit ? "auf der Folie ohne Symbol" : ""];
      }),
    });

    const g = buildPathGraph(ix);
    tables.push({
      id: "pfade",
      title: "Abhängigkeitspfade je Start-Stimulus",
      columns: ["Start bei", "beteiligte Akteure", "erreichte Stopp-Stimuli"],
      rows: sc.nodes
        .filter((n) => n.type === "start")
        .map((s) => {
          const reached = reachableFrom(g, ["n:" + s.id]);
          const actors = new Set<string>();
          const stops: string[] = [];
          for (const v of reached)
            for (const el of elementsOf(g, v)) {
              const owner = ix.ownerOf(el);
              const actor = owner ? ix.actorOf(owner) : undefined;
              if (actor) actors.add(ix.label(actor));
              const node = ix.scenarioNodes.get(el);
              if (node?.type === "stop") stops.push(`${ix.label(actor ?? "")} (${ix.label(node.owner)})`);
            }
          return [`${ix.label(ix.actorOf(s.owner) ?? "")} (${ix.label(s.owner)})`, [...actors].join(", "), stops.join(", ")];
        }),
    });
  }
  return tables;
}

function valueObjectLabel(ix: ModelIndex, id: string): string {
  const o = ix.valueObjects.get(id);
  if (!o) return id;
  return o.category ? `${o.name} [${o.category}]` : o.name;
}

export function tableToMarkdown(t: Table): string {
  const esc = (s: string) => s.replace(/\|/g, "\\|");
  const lines = [`### ${t.title}`, "", `| ${t.columns.map(esc).join(" | ")} |`, `|${t.columns.map(() => "---").join("|")}|`];
  for (const r of t.rows) lines.push(`| ${r.map(esc).join(" | ")} |`);
  return lines.join("\n");
}

export function tablesToMarkdown(ts: Table[]): string {
  return ts.map(tableToMarkdown).join("\n\n") + "\n";
}

/** CSV mit Semikolon (Excel, deutsche Locale). */
export function tableToCsv(t: Table): string {
  const q = (s: string) => (/[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  return [t.columns, ...t.rows].map((r) => r.map(q).join(";")).join("\r\n") + "\r\n";
}
