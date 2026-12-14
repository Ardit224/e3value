import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { fixtureIds, loadFixture } from "./fixtures.js";
import { validateModel, RULES, type DiagnosticCode } from "../src/validate/validate.js";
import type { E3Model } from "../src/schema/model.js";

const codes = (m: E3Model) => validateModel(m).diagnostics.map((d) => d.code);
const errorCodes = (m: E3Model) => validateModel(m).errors.map((d) => d.code);
const fx = (id: string) => structuredClone(loadFixture(id));
const iface = (m: E3Model, owner: string, n = 0) => m.interfaces.filter((i) => i.owner === owner)[n]!;
const node = (m: E3Model, type: string, n = 0) => m.scenario!.nodes.filter((x) => x.type === type)[n]!;
const dropEdge = (m: E3Model, from: string, to: string) => {
  const before = m.scenario!.edges.length;
  m.scenario!.edges = m.scenario!.edges.filter((e) => !(e.from === from && e.to === to));
  expect(m.scenario!.edges.length).toBe(before - 1);
};

/** Erwartete Diagnosen der Musterlösungen (siehe docs/ENTSCHEIDUNGEN.md, F2–F5). */
const EXPECTED: Record<string, { errors: DiagnosticCode[]; warnings: DiagnosticCode[] }> = {
  auto_beidseitig: { errors: [], warnings: ["NO_SCENARIO"] },
  auto_customer_side: { errors: [], warnings: ["NO_SCENARIO"] },
  auto_kein_bundling: { errors: [], warnings: ["NO_SCENARIO"] },
  auto_supply_side: { errors: [], warnings: ["NO_SCENARIO"] },
  nvidia_a: { errors: [], warnings: ["NO_SCENARIO"] },
  vl02_ki_dienst: { errors: [], warnings: ["ACTIVITY_WITHOUT_INTERFACE"] },
  // Folie: Pfad springt zwischen Aktivitäten ohne Schnittstelle (D3/F4), Join ohne Operator
  nvidia_b: { errors: ["PATH_CROSSES_ACTIVITY", "PATH_CROSSES_ACTIVITY"], warnings: ["PATH_JOIN_WITHOUT_OPERATOR"] },
  souvenirshop: { errors: ["PATH_CROSSES_ACTIVITY"], warnings: [] },
};

describe("Validierung der Musterlösungen", () => {
  it.each(fixtureIds().filter((id) => id !== "konferenz_negativ"))("%s", (id) => {
    const r = validateModel(loadFixture(id));
    const exp = EXPECTED[id] ?? { errors: [], warnings: [] };
    expect(r.errors.map((d) => d.code).sort()).toEqual([...exp.errors].sort());
    expect(r.warnings.map((d) => d.code).sort()).toEqual([...exp.warnings].sort());
  });
  it("Negativbeispiel Konferenz ist ungültig", () => {
    const r = validateModel(loadFixture("konferenz_negativ"));
    expect(r.valid).toBe(false);
    expect(errorCodes(loadFixture("konferenz_negativ"))).toContain("PATH_STOP_UNREACHED");
  });
  it("Logistik (Smoke-Test) ist fehler- und warnungsfrei", () => {
    expect(validateModel(loadFixture("logistik")).diagnostics).toEqual([]);
  });
  it("alle Meldungen haben Text und einen bekannten Code", () => {
    for (const id of fixtureIds())
      for (const d of validateModel(loadFixture(id)).diagnostics) {
        expect(d.message.length).toBeGreaterThan(10);
        expect(RULES[d.code]).toBe(d.severity);
      }
  });
});

describe("Regeln einzeln (negative Fälle)", () => {
  it("DUPLICATE_ID", () => {
    const m = fx("baeckerei");
    m.activities[0]!.id = m.actors[0]!.id;
    expect(codes(m)).toContain("DUPLICATE_ID");
  });
  it("REF_UNRESOLVED", () => {
    const m = fx("baeckerei");
    m.activities[0]!.owner = "a_gibtsnicht";
    expect(codes(m)).toContain("REF_UNRESOLVED");
  });
  it("REF_WRONG_KIND", () => {
    const m = fx("baeckerei");
    m.interfaces[0]!.owner = m.valueObjects[0]!.id;
    expect(codes(m)).toContain("REF_WRONG_KIND");
  });
  it("ACTIVITY_OWNER: Aktivität direkt am Composite Actor", () => {
    const m = fx("mcflurry");
    const comp = m.actors.find((a) => a.kind === "compositeActor")!;
    m.activities[1]!.owner = comp.id;
    expect(codes(m)).toContain("ACTIVITY_OWNER");
  });
  it("COMPOSITE_MEMBERS: leerer Composite und Mitglieder an normalem Akteur", () => {
    const m = fx("mcflurry");
    const comp = m.actors.find((a) => a.kind === "compositeActor")!;
    comp.members = [];
    m.actors[0]!.members = ["a_hitschler"];
    expect(codes(m).filter((c) => c === "COMPOSITE_MEMBERS")).toHaveLength(2);
  });
  it("INTERFACE_NOT_RECIPROCAL", () => {
    const m = fx("baeckerei");
    for (const p of m.interfaces[0]!.ports) p.direction = "out";
    expect(codes(m)).toContain("INTERFACE_NOT_RECIPROCAL");
  });
  it("EXCHANGE_DIRECTION: vertauschte Richtung", () => {
    const m = fx("baeckerei");
    const e = m.exchanges[0]!;
    [e.from, e.to] = [e.to, e.from];
    expect(codes(m)).toContain("EXCHANGE_DIRECTION");
  });
  it("EXCHANGE_DIRECTION: falsches Wertobjekt", () => {
    const m = fx("baeckerei");
    m.exchanges[0]!.valueObject = m.exchanges[1]!.valueObject;
    expect(codes(m)).toContain("EXCHANGE_DIRECTION");
  });
  it("EXCHANGE_SAME_OWNER: Austausch innerhalb einer Schnittstelle", () => {
    const m = fx("baeckerei");
    const i = m.interfaces[0]!;
    m.exchanges.push({ id: "ve_x", from: i.ports[0]!.id, to: i.ports[1]!.id, valueObject: i.ports[0]!.valueObject });
    expect(codes(m)).toContain("EXCHANGE_SAME_OWNER");
  });
  it("EXCHANGE_SAME_OWNER: interne Austausche zwischen Aktivitäten sind erlaubt (F3)", () => {
    expect(codes(loadFixture("urbanstyle_b"))).not.toContain("EXCHANGE_SAME_OWNER");
  });
  it("PORT_UNCONNECTED", () => {
    const m = fx("baeckerei");
    m.exchanges.pop();
    expect(codes(m)).toContain("PORT_UNCONNECTED");
  });
  it("PORT_MULTIPLE_EXCHANGES", () => {
    const m = fx("baeckerei");
    m.exchanges.push({ ...m.exchanges[0]!, id: "ve_dup" });
    expect(codes(m)).toContain("PORT_MULTIPLE_EXCHANGES");
  });
  it("PORT_NOT_LINKED_INWARD", () => {
    const m = fx("baeckerei");
    m.portLinks.shift();
    expect(codes(m)).toContain("PORT_NOT_LINKED_INWARD");
  });
  it("PORTLINK_MISMATCH: innere Schnittstelle gehört einem anderen Akteur", () => {
    const m = fx("baeckerei");
    const bIface = iface(m, "va_backen");
    m.portLinks[0]!.inner = bIface.ports.find((p) => p.direction === "in")!.id;
    expect(codes(m)).toContain("PORTLINK_MISMATCH");
  });
  it("SCENARIO_OWNER: Stimulus am Akteur statt in der Aktivität", () => {
    const m = fx("baeckerei");
    node(m, "start").owner = "a_kunden";
    expect(codes(m)).toContain("SCENARIO_OWNER");
  });
  it("PATH_NODE_DEGREE: Stopp mit ausgehender Kante", () => {
    const m = fx("baeckerei");
    m.scenario!.edges.push({ from: node(m, "stop").id, to: iface(m, "va_backen").id });
    expect(codes(m)).toContain("PATH_NODE_DEGREE");
  });
  it("PATH_OPERATOR_ARITY: AND mit nur einem Ausgang", () => {
    const m = fx("logistik");
    const and = node(m, "and");
    const e = m.scenario!.edges.find((x) => x.from === and.id && x.to.startsWith("vi"))!;
    dropEdge(m, e.from, e.to);
    expect(codes(m)).toContain("PATH_OPERATOR_ARITY");
  });
  it("PATH_FORK_WITHOUT_OPERATOR: Start verzweigt direkt (F2)", () => {
    const m = fx("buecherregal");
    const and = node(m, "and");
    const start = node(m, "start");
    const targets = m.scenario!.edges.filter((e) => e.from === and.id).map((e) => e.to);
    m.scenario!.nodes = m.scenario!.nodes.filter((n) => n.id !== and.id);
    m.scenario!.edges = m.scenario!.edges.filter((e) => e.from !== and.id && e.to !== and.id);
    for (const t of targets) m.scenario!.edges.push({ from: start.id, to: t });
    expect(errorCodes(m)).toEqual(["PATH_FORK_WITHOUT_OPERATOR"]);
  });
  it("PATH_CROSSES_ACTIVITY", () => {
    expect(errorCodes(loadFixture("souvenirshop"))).toEqual(["PATH_CROSSES_ACTIVITY"]);
  });
  it("PATH_CYCLE: Pfad läuft über Austausche zurück", () => {
    const m = fx("mensa_b");
    const [left, right] = [iface(m, "va_organisieren", 0), iface(m, "va_organisieren", 1)];
    m.scenario!.edges.push({ from: right.id, to: left.id });
    expect(codes(m)).toContain("PATH_CYCLE");
  });
  it("PATH_NO_START", () => {
    const m = fx("baeckerei");
    const s = node(m, "start");
    m.scenario!.nodes = m.scenario!.nodes.filter((n) => n.id !== s.id);
    m.scenario!.edges = m.scenario!.edges.filter((e) => e.from !== s.id);
    expect(codes(m)).toContain("PATH_NO_START");
  });
  it("PATH_DEAD_END und PATH_STOP_UNREACHED", () => {
    const m = fx("baeckerei");
    dropEdge(m, iface(m, "va_backen").id, node(m, "stop").id);
    const c = codes(m);
    expect(c).toContain("PATH_DEAD_END");
    expect(c).toContain("PATH_STOP_UNREACHED");
  });
  it("PATH_INTERFACE_UNREACHED", () => {
    const m = fx("geschenkportal");
    const and = node(m, "and");
    const toVerpackung = m.scenario!.edges.filter((e) => e.from === and.id)[1]!;
    dropEdge(m, toVerpackung.from, toVerpackung.to);
    expect(codes(m)).toContain("PATH_INTERFACE_UNREACHED");
  });
  it("NO_SCENARIO ist nur eine Warnung (F5)", () => {
    const r = validateModel(loadFixture("auto_supply_side"));
    expect(r.valid).toBe(true);
    expect(r.warnings.map((w) => w.code)).toEqual(["NO_SCENARIO"]);
  });
  it("ACTIVITY_WITHOUT_INTERFACE ist nur eine Warnung", () => {
    expect(validateModel(loadFixture("vl02_ki_dienst")).valid).toBe(true);
  });
  it("jede Regel ist durch mindestens einen Test abgedeckt", () => {
    const src = readFileSync(fileURLToPath(import.meta.url), "utf8");
    const body = src.slice(src.indexOf('describe("Regeln einzeln'));
    const missing = Object.keys(RULES).filter((code) => !body.includes(code) && !JSON.stringify(EXPECTED).includes(code));
    expect(missing).toEqual([]);
  });
});
