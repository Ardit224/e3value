import { describe, it, expect } from "vitest";
import { fixtureIds, loadFixture } from "./fixtures.js";
import { buildTables, bundlingOf, tableToCsv, tablesToMarkdown, type Table } from "../src/tables/tables.js";
import { ModelIndex } from "../src/model/modelIndex.js";

const table = (id: string, t: Table["id"]) => buildTables(loadFixture(id)).find((x) => x.id === t)!;

describe("Tabellen", () => {
  it.each(fixtureIds())("%s: Tabellen sind vollständig und rechteckig", (id) => {
    const m = loadFixture(id);
    const ts = buildTables(m);
    for (const t of ts) for (const r of t.rows) expect(r).toHaveLength(t.columns.length);
    expect(ts.find((t) => t.id === "akteure")!.rows).toHaveLength(m.actors.length);
    expect(ts.find((t) => t.id === "aktivitaeten")!.rows).toHaveLength(m.activities.length);
    expect(ts.find((t) => t.id === "wertobjekte")!.rows).toHaveLength(m.valueObjects.length);
    expect(ts.find((t) => t.id === "austausche")!.rows).toHaveLength(m.exchanges.length);
    expect(ts.some((t) => t.id === "szenario")).toBe(!!m.scenario?.nodes.length);
    expect(JSON.stringify(ts)).not.toMatch(/"\?"|undefined/);
  });

  it("Logistik: Austausche mit Akteur und Aktivität", () => {
    expect(table("logistik", "austausche").rows).toContainEqual([
      "Logistikunternehmen (Logistik betreiben)",
      "Effizienzberater (Prozesse optimieren)",
      "Beratungshonorar",
    ]);
  });

  it("Logistik: Operatoren als Fork/Join erkannt", () => {
    const kinds = table("logistik", "szenario").rows.map((r) => r[0]);
    expect(kinds.sort()).toEqual(["AND-Fork", "OR-Fork", "OR-Join", "Start-Stimulus", "Stopp-Stimulus", "Stopp-Stimulus"]);
  });

  it("Logistik: ein Start erreicht beide Stopps", () => {
    const rows = table("logistik", "pfade").rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]![2]).toContain("Effizienzberater");
    expect(rows[0]![2]).toContain("Datenbankdienstleister");
  });

  it("Kategorie erscheint in eckigen Klammern", () => {
    expect(table("mcflurry", "austausche").rows.map((r) => r[2])).toContain("Kaufpreis [Geld]");
  });

  it("Composite Actor: Mitglieder und Zugehörigkeit", () => {
    const rows = table("mcflurry", "akteure").rows;
    expect(rows.find((r) => r[0] === "McFlurry Kooperation")![2]).toBe("Mitglieder: McDonald's, Hitschler");
    expect(rows.find((r) => r[0] === "Hitschler")![2]).toBe("Teil von McFlurry Kooperation");
  });

  it("Austausch über Composite-Schnittstelle zeigt die innere Aktivität", () => {
    const rows = table("office_ki_b", "austausche").rows;
    expect(rows.every((r) => !r[0]!.includes("?") && !r[1]!.includes("?"))).toBe(true);
  });
});

describe("Bündelung (aus der Struktur abgeleitet)", () => {
  const derived = (id: string) => {
    const m = loadFixture(id);
    const ix = new ModelIndex(m);
    return m.interfaces
      .map((i) => ({ owner: i.owner, b: bundlingOf(ix, i).filter((x) => x.sources.includes("struktur")).map((x) => x.kind) }))
      .filter((x) => x.b.length)
      .map((x) => `${x.owner}:${x.b.join("+")}`);
  };
  it("kein Bundling", () => expect(derived("auto_kein_bundling")).toEqual([]));
  it("Supply-Side", () => expect(derived("auto_supply_side")).toEqual(["a_automobilhersteller:supply"]));
  it("Customer-Side", () => expect(derived("auto_customer_side")).toEqual(["a_kunden:customer"]));
  it("beidseitig", () =>
    expect(derived("auto_beidseitig").sort()).toEqual(["a_automobilhersteller:supply", "a_kunden:customer"]));
  it("Partnerschaft mit Supply-Side (Office-KI b)", () =>
    expect(derived("office_ki_b").sort()).toEqual(["a_kunden:customer", "a_office_ki_partnerschaft:supply"]));

  it.each(fixtureIds())("%s: jede annotierte Bündelung wird auch strukturell erkannt (außer D11)", (id) => {
    const m = loadFixture(id);
    const ix = new ModelIndex(m);
    for (const i of m.interfaces) {
      const bs = bundlingOf(ix, i);
      // keine Bündelung aus Struktur ohne Annotation in den Musterlösungen
      for (const b of bs) if (b.sources.includes("struktur")) expect(b.sources).toContain("angegeben");
      // NOTATION.md D11: Nvidia-Bündel liegt an der Aktivität statt am Akteur
      if (i.bundling && !(id.startsWith("nvidia") && i.id === "vi9"))
        expect(bs.find((b) => b.kind === i.bundling)!.sources).toContain("struktur");
    }
  });

  it("Bündelung erscheint in der Schnittstellentabelle", () => {
    const rows = table("auto_beidseitig", "schnittstellen").rows;
    expect(rows.map((r) => r[3]).filter(Boolean).sort()).toEqual([
      "Customer-Side (struktur, angegeben)",
      "Supply-Side (struktur, angegeben)",
    ]);
  });
});

describe("Export", () => {
  it("Markdown", () => {
    const md = tablesToMarkdown(buildTables(loadFixture("baeckerei")));
    expect(md).toContain("### Wertaustausche");
    expect(md).toMatch(/^\| von \| an \| Wertobjekt \|$/m);
  });
  it("CSV mit Semikolon und Quoting", () => {
    const csv = tableToCsv({ id: "akteure", title: "", columns: ["a", "b"], rows: [["x;y", 'z"']] });
    expect(csv).toBe('a;b\r\n"x;y";"z"""\r\n');
  });
});
