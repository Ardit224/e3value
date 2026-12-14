# Fixtures aus den Musterlösungen

Jeder Fall liegt in `tests/fixtures/<id>/`:
- `text.txt` enthält den Aufgabentext wörtlich von der Folie. Die immer gleiche Arbeitsanweisung („Ihre Aufgabe ist es, die wichtigsten Elemente … zu modellieren.") ist weggelassen.
- `expected.json` enthält die Musterlösung, Element für Element aus dem Diagramm abgelesen. Ich habe jede Lösungsseite als Bild gerendert und angesehen.

Die Fixtures wurden mit einem Hilfsskript erzeugt, das IDs, Ports und Exchanges konsistent hält. Maßgeblich sind die JSON-Dateien; sie können von Hand korrigiert werden.

## Format `fixture-v0` (Vorschlag, wird in Stufe 1 zum Zod-Schema)

```jsonc
{
  "id": "logistik", "formatVersion": "fixture-v0", "title": "…",
  "kind": "solution" | "diagram-only" | "negative-example",
  "source": { "file": "Übung/…pdf", "textPages": [15], "solutionPages": [16,17,18], "task": "5.1" },
  "variant": "(a) Outsourcing",            // optional: welcher Aufgabenteil gemeint ist
  "actors":      [{ "id", "name", "kind": "actor"|"marketSegment"|"compositeActor", "members"?: [actorId] }],
  "activities":  [{ "id", "name", "owner": actorId }],
  "valueObjects":[{ "id", "name", "category"?: "Geld" }],     // „Aufpreis [Geld]“ → name + category
  "interfaces":  [{ "id", "owner": actorId|activityId, "ports": [{ "id", "direction": "in"|"out", "valueObject" }],
                    "bundling"?: "supply"|"customer" }],     // bundling = im Text/auf der Folie ausdrücklich genannte Absicht
  "portLinks":   [{ "outer": portId, "inner": portId }],     // Akteur-Oval ↔ Aktivitäts-Oval bzw. Composite ↔ Mitglied
  "exchanges":   [{ "id", "from": outPortId, "to": inPortId, "valueObject" }],
  "scenario":    null | { "nodes": [{ "id", "type": "start"|"stop"|"and"|"or", "owner": activityId,
                                      "implicit"?: true }],   // implicit = auf der Folie ohne Symbol gezeichnet (D1)
                          "edges": [{ "from", "to" }] },      // Endpunkte: Szenarioknoten oder Interface-IDs
  "interpretations": [{ "element", "note" }]                  // alles, was ich interpretiert habe
}
```

Konventionen:
- Wo die Folie die doppelten Ovale zeichnet, gibt es eine **Akteur-Schnittstelle** (owner = Akteur) und eine **Aktivitäts-Schnittstelle** (owner = Aktivität), Port für Port über `portLinks` verbunden.
- **Bundling:** Eine Akteur-Schnittstelle verteilt ihre Ports auf mehrere Aktivitäts-Schnittstellen (supply), oder eine Schnittstelle enthält mehrere Wertangebote (customer).
- **Pfade:** Kanten gibt es nur innerhalb einer Aktivität. Über Austausche und `portLinks` läuft der Pfad implizit weiter. Er beginnt an einem Start, endet an einem Stopp, Operatoren stehen dazwischen. Ein Fork hat 1 eingehende und n ausgehende Kanten, ein Join umgekehrt.

## Fälle

| id | Folie | Art | Prüft vor allem |
|---|---|---|---|
| baeckerei | Ü01 S. 25/36 | Lösung | Grundform, Marktsegment |
| partyplaner | Ü01 S. 14/21 | Lösung | Akteur vs. Segment („beides richtig") |
| mensa_a / mensa_b | Ü01 S. 38/41/43 | Lösung | Zwischenhändler, Pfad durch eine Aktivität |
| souvenirshop | Ü01 S. 44/52 | Lösung | 2 Aktivitäten in einem Akteur, Pfadsprung (D3) |
| buecherregal | Ü01 S. 53/62 | Lösung | Einzelakteur, 2 Stopps, implizites AND (D1) |
| airbnb_a / airbnb_b | Ü02 S. 9–18 | Lösung | 3 Ports pro Schnittstelle; optional = eigener Start (Muster C) |
| airbnb_rating | Ü02 S. 25/27 | Lösung | „optional" = eigener Start, interne Austausche (D2) |
| tiktok | Ü02 S. 28/30 | Lösung | nicht-monetäre Werte, interne Austausche, implizites AND |
| nvidia_a / nvidia_b | Ü02 S. 31–35 | Lösung | Supply-Side Bundling, ohne Szenario (a), D1/D3/D11 (b) |
| auto_* (4) | Ü03 S. 9–12 | Lösung | kein / Supply- / Customer- / beidseitiges Bundling |
| musikstreaming | Ü03 S. 13/16 | Lösung | Customer-Side Bundling |
| urbanstyle_a / _b | Ü03 S. 19–23 | Lösung | Out- vs. Insourcing |
| mcflurry | Ü03 S. 24/26 | Lösung | Composite Actor ohne eigene Schnittstelle |
| office_ki_a / _b | Ü03 S. 27–29 | Lösung | Customer-Side Bundling; Composite + Supply-Side |
| ki_prognose | Ü03 S. 30/31 | Lösung | Outsourcing an 2 Partner, Pfeil-Fehler auf der Folie |
| **logistik** | Ü05 S. 15–18 | Lösung | **optional zusätzlich = OR{A \| A∧B} + OR-Join** (Smoke-Test) |
| geschenkportal | Ü05 S. 19/20 | Lösung | AND („bei jedem … zusätzlich") + OR („entweder … oder") |
| und_hans / oder_oliver | Ü05 S. 10/12 | nur Diagramm | AND/OR-Darstellung, waagerechte Schnittstellen |
| vl02_ki_dienst | VL02 S. 59 | nur Diagramm | Aktivität ohne Schnittstelle |
| konferenz_negativ | Ü05 S. 21/22 | Negativbeispiel | von der Folie als „widerspricht der Notation" markiert; Szenario unvollständig |

Nicht aufgenommen:
- Ü04 (Aufgaben 4.1 Apple/Nike/Foxconn, 4.2 Meta): Es gibt keine Musterlösung.
- Ü01 S. 63/71 (alte Airbnb-Fassung): durch den Nachtrag in Ü02 ersetzt.
- Bundling-Lehrfolien Ü02 S. 20–23: abstrakt, ohne Aktivitäten-Text.

## Vorab-Check gegen die Regeln aus dem Briefing
Ein vorläufiger Check ergibt:
- **Alle** Schnittstellen haben ≥ 1 In- und ≥ 1 Out-Port.
- Alle IDs lösen auf.
- Abweichungen gibt es nur bei:
  - **internen Austauschen** (airbnb_rating, tiktok, urbanstyle_b, ki_prognose, konferenz) → Frage F3
  - **Pfadkanten über Aktivitätsgrenzen** (souvenirshop, nvidia_b) → Frage F4
