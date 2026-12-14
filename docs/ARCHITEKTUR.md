# Architekturplan: Fallbeschreibung → e³value-Modell

Stand 2026-12-14. Er baut auf [NOTATION.md](NOTATION.md), [ENTSCHEIDUNGEN.md](ENTSCHEIDUNGEN.md) und [tests/fixtures/README.md](../tests/fixtures/README.md) auf. Abweichungen vom Briefing sind mit **⚠ Abweichung** markiert und begründet.

## 1. Überblick

```
 Freitext ─► [1 Extraktion (LLM, Backend)] ─► Extraktions-JSON ─► [Normalisierer] ─► Kanonisches Modell
                     ▲                                                                   │
                     └──── Repair-Loop (max. 2 Runden, Fehlerliste als Feedback) ◄── [2 Validierung]
                                                                                         │
                                                       Tabellen ◄────────────────────────┤
                                                                                         ▼
                              Layout-Daten (Positionen, manuell fixiert) ─► [3 Layout elkjs] ─► [SVG-Renderer]
                                                                                         ▲
                                                             Editor (React): verschieben │ umbenennen/verbinden
                                                                    → nur Layout         │ → Semantik + Validierung
```

Die Stufen sind strikt getrennt, jede ist ein eigenes Modul mit eigenen Tests. Was LLM, Layout und Editor austauschen, ist JSON, das gegen ein Zod-Schema geprüft wird.

## 2. Repository-Struktur (npm-Workspaces, TypeScript durchgehend)

```
packages/core/          rein, ohne I/O, läuft in Node und im Browser
  src/schema/           Zod: kanonisches Modell (= fixture-v0, formalisiert), Layout-Daten, Extraktions-Schema
  src/normalize/        Extraktions-JSON → kanonisches Modell (IDs, Ports, portLinks, doppelte Ovale)
  src/validate/         Metamodell-Regeln → Diagnosen {code, severity, elementIds, message}
  src/tables/           kanonisches Modell → Tabellen (Akteure, Aktivitäten, Wertobjekte, Austausche, Szenario)
  src/layout/           elkjs-Graph aufbauen, Ergebnis auf Layout-Daten abbilden
  src/render/           SVG-Erzeugung (Symbole laut NOTATION.md), Textmessung über Interface
  src/compare/          Modellvergleich (für Eval und Tests)
apps/server/            Hono, Anthropic-SDK, Extraktion + Repair-Loop, API-Key nur hier
apps/web/               Vite + React, UI auf Deutsch, Editor
tools/eval/             `npm run eval`
tests/fixtures/         Fixtures aus Phase 0
```

Layout und Renderer liegen in `core` statt in `web`. Grund: So lassen sie sich in Vitest ohne Browser testen. Gezeichnet wird über einen reinen `render(model, layout) → SVG-String/VDOM`. Das React-Frontend bindet ihn nur ein.

## 3. Datenebenen

**Semantik (kanonisches Modell):** das Format `fixture-v0` aus Phase 0, formalisiert als Zod-Schema `E3Model`. Zusätzlich trägt jedes Element:
- `sourceSpan?: {start, end, text}`
- `confidence?: number (0–1)`

Auf Modellebene kommen hinzu:
- `assumptions: {text, elementIds[]}[]`
- `openQuestions: {text, elementIds[]}[]`
- `reviewFlags` (vom Repair-Loop gesetzt)

**Layout (getrennt):** `E3Layout { nodes: {[id]: {x, y, w, h, pinned: boolean}}, interfaces: {[id]: {side: "N"|"E"|"S"|"W", order}}, edges: {[id]: {bendPoints?}} }`
- Schlüssel sind die semantischen IDs.
- Verschieben setzt `pinned = true` und ändert nur das Layout.
- Bei einem Neu-Layout bleiben fixierte Knoten fest; elkjs bekommt sie als feste Positionen bzw. mit `interactive`-Strategie.
- Semantische Änderungen (umbenennen, verbinden, löschen) laufen über Kommandos auf dem Modell. Danach folgen Validierung und ein inkrementelles Layout, nur für neue bzw. ungepinnte Elemente.

## 4. Stufe 1: Extraktion (LLM)

**⚠ Abweichung (klein): zweistufiges Schema.** Das LLM schreibt keine Ports und `portLinks` direkt, sondern ein **Extraktions-Schema** auf Ebene der Fachbegriffe:
- `actors`, `activities`, `valueObjects` (jeweils mit `sourceSpan`, `confidence`)
- `offers`: reziproke Gruppen „A gibt X, Y an B und bekommt Z", jeweils mit Akteur und Aktivität auf beiden Seiten
- `bundles`: welche `offers` eine Seite in eine Schnittstelle bündelt, mit `"supply" | "customer"`
- `scenario`: Knoten start/stop/and/or. Kanten verweisen auf `offer`-Seiten statt auf Port-IDs.
- `assumptions`, `openQuestions`

Ein deterministischer Normalisierer baut daraus das kanonische Modell (Schnittstellen, Ports, Austausche, doppelte Ovale). Begründung:
- Ports und Port-IDs sind reine Buchhaltung, bei der LLMs die meisten Fehler machen (Richtung, Zuordnung). Die Information steckt vollständig in „wer gibt wem was im Tausch wofür".
- Die Semantik bleibt rein semantisch, ohne Koordinaten und ohne Diagrammcode, wie gefordert.

**API:**
- Anthropic TypeScript SDK, `client.messages.parse()` mit `output_config.format = zodOutputFormat(ExtractionSchema)`, also Structured Outputs. Danach folgen die Zod-Validierung und die Metamodell-Validierung.
- Modell: `claude-opus-5-5` (Standard), konfigurierbar über `.env`.
- `effort` ist ausdrücklich gesetzt, zunächst `high`, und wird in der Evaluation getuned.
- Server-seitige Fallbacks bei `refusal` sind aktiviert. `stop_reason` wird geprüft.
- Der System-Prompt enthält die Konventionen aus NOTATION.md (Abschnitte 2–5) und ENTSCHEIDUNGEN.md, dazu 2–3 Fixtures als Beispiele. Beispiele, die gerade evaluiert werden, sind dabei ausgeschlossen.
- Der Prompt liegt als versionierte Datei vor, damit die Evaluation Prompt-Versionen vergleichen kann.
- Die Details der Structured-Output-Schemas (welche JSON-Schema-Konstrukte erlaubt sind) prüfe ich in Stufe 3 gegen die aktuelle Dokumentation. Zod-Refinements, die das API-Schema nicht ausdrücken kann, prüft danach die Validierung.

**Repair-Loop:**
- Er läuft nur bei **Fehlern** der Validierung, nicht bei Warnungen.
- Das LLM bekommt das bisherige Extraktions-JSON und die Diagnosen (Code, Element, Text) und liefert ein korrigiertes JSON.
- Maximal 2 Runden, konfigurierbar bis 3.
- Danach gilt `reviewFlags: ["unresolved:<code>"]`, und die UI markiert die betroffenen Elemente.

**Sicherheit:**
- Der API-Key liegt nur im Backend: per `ant auth login` oder als `ANTHROPIC_API_KEY` in `apps/server/.env`, das in `.gitignore` steht. Der Browser spricht nur mit `/api/extract`.

**Stand nach Stufe 3** (Code: `packages/core/src/extract/`, `apps/server/src/extract.ts`, `prompts/extract-v1.md`, `tools/eval.ts`):
- Extraktionsformat: `actors`, `activities`, `valueObjects`, `offers` (reziproker Austausch zwischen zwei Seiten = Akteur + Aktivität, mit `flows`), `bundles` (gemeinsame Schnittstelle auf der Seite eines Akteurs, `supply`/`customer`), `scenario` (Kanten zwischen Knoten und Angebotsseiten `<offerId>:a|b`), `assumptions`, `openQuestions`, je Element `quote` + `confidence`. Der Normalisierer setzt `quote` per Textsuche in `sourceSpan` um.
- Normalisierer-Ebenen je Angebotsseite: Aktivität → Akteur (entfällt bei Austausch innerhalb desselben Akteurs) → Composite (nur über ein Bündel des Composite). **Round-Trip-Test:** alle 29 Musterlösungen → Extraktionsformat → Normalisierer ergeben dieselben Akteure, Austausche, Szenarien, Diagnosen, Bündel, Schnittstellen- und portLink-Anzahlen.
- API: `client.beta.messages.stream` mit `output_config.format` (JSON-Schema aus Zod, `z.toJSONSchema`), `effort: high`, `fallbacks: "default"` (Beta `server-side-fallback-2026-07-01`), System-Prompt mit `cache_control`. Prüfung von `stop_reason` (`refusal`, `max_tokens`). Die Antwort wird zusätzlich mit Zod geprüft.
- Repair-Loop zustandslos: Text + bisheriges JSON + Diagnosen (Schnittstellen-IDs übersetzt in Angebotsseiten), höchstens 2 Runden, danach `reviewFlags`.
- Prompt-Beispiele: `baeckerei`, `geschenkportal`, `office_ki_b`; ausgeschlossen aus der Evaluation sind diese und `office_ki_a` (gleicher Text). Teilaufgaben (a)/(b) werden als `variant` mitgegeben.
- Ohne `--yes` gibt `npm run eval` nur die Kostenschätzung aus.

## 5. Stufe 2: Validierung (deterministisch)

Regeln mit Codes. Schweregrad: E = Fehler, W = Warnung.

| Code | Regel | Schwere |
|---|---|---|
| `REF_UNRESOLVED` | Alle IDs lösen auf. | E |
| `ACTIVITY_OWNER` | Jede Aktivität hat genau einen Besitzer, und das ist ein Akteur bzw. Segment, kein Composite. | E |
| `INTERFACE_NOT_RECIPROCAL` | Jede Schnittstelle hat ≥ 1 In- und ≥ 1 Out-Port (F6). | E |
| `EXCHANGE_DIRECTION` | Ein Austausch verbindet einen Out-Port mit einem In-Port desselben Wertobjekts. | E |
| `EXCHANGE_SAME_OWNER` | Die Ports eines Austauschs liegen nicht in derselben Schnittstelle bzw. Aktivität. Austausche zwischen Aktivitäten eines Akteurs sind erlaubt (F3). | E |
| `PORT_UNCONNECTED` | Jeder Port eines Blatt-Elements gehört zu genau einem Austausch oder `portLink`. | E |
| `PORTLINK_MISMATCH` | Bei `portLinks` stimmen Richtung und Wertobjekt überein, und inner liegt innerhalb von outer. | E |
| `PATH_START_TO_STOP` | Jeder Pfad läuft von einem Start zu einem Stopp. Das wird über Austausche und `portLinks` verfolgt. | E |
| `PATH_CYCLE` | Szenario ist azyklisch. | E |
| `PATH_OPERATOR_ARITY` | Fork: 1 rein, ≥ 2 raus. Join: ≥ 2 rein, 1 raus. | E |
| `PATH_FORK_WITHOUT_OPERATOR` | Eine Schnittstelle bzw. ein Start mit ≥ 2 ausgehenden Kanten ohne Operator (F2) | E |
| `PATH_CROSSES_ACTIVITY` | Eine Pfadkante wechselt die Aktivität (F4). | E |
| `PATH_INTERFACE_UNREACHED` | Eine Schnittstelle liegt auf keinem Pfad. | W |
| `NO_SCENARIO` | Das Modell hat keine Stimuli (F5). | W |
| `ACTIVITY_WITHOUT_INTERFACE` | Eine Aktivität hat keine Schnittstelle (VL02 S. 59 zeigt das). | W |
| `SEGMENT_HEURISTIC` | Ein Name im Plural ist als Akteur modelliert oder umgekehrt. | W |

**Stand nach Stufe 1:** Der verbindliche Katalog steht in `packages/core/src/validate/validate.ts` (`RULES`, 25 Codes). Gegenüber der Tabelle oben:
- `PATH_START_TO_STOP` ist in drei Codes aufgeteilt: `PATH_NO_START` (kein Start oder kein Stopp), `PATH_DEAD_END` (ein Pfad endet ohne Stopp) und `PATH_STOP_UNREACHED` (ein Stopp wird nicht erreicht).
- Hinzugekommen sind `DUPLICATE_ID`, `REF_WRONG_KIND`, `COMPOSITE_MEMBERS`, `PORT_MULTIPLE_EXCHANGES`, `SCENARIO_OWNER` und `PATH_NODE_DEGREE` (Start: keine eingehende Kante, Stopp: keine ausgehende Kante).
- Neue Warnungen: `PORT_NOT_LINKED_INWARD` (Port am Akteur ohne Verbindung zu einer Aktivität) und `PATH_JOIN_WITHOUT_OPERATOR`.
- `SEGMENT_HEURISTIC` ist verschoben auf Stufe 3: Die Regel braucht den Fallbeschreibungstext und gehört deshalb zur Extraktion.
- Pfadverfolgung: Schnittstellen, die über Austausche oder `portLinks` verbunden sind, zählen als *ein* Knoten. Daran hängen Zyklen- und Erreichbarkeitsprüfung.

Die Tabellen entstehen nur aus dem validierten kanonischen Modell. Das ist die Single Source of Truth.

## 6. Stufe 3: Layout + Rendering (deterministisch)

**Layout mit elkjs:**
- Algorithmus `layered`, Richtung `RIGHT`, `hierarchyHandling: INCLUDE_CHILDREN`, `edgeRouting: ORTHOGONAL`.
- Composite → Akteur → Aktivität sind verschachtelte Knoten (Compound).
- Jede Schnittstelle wird ein **Kind-Knoten** auf dem Rand ihres Besitzers. Ihre Ports sind ELK-Ports mit `FIXED_ORDER`, und die Seite ergibt sich aus der Lage des Partners. So bleiben die Ports im Oval gruppiert.
- Austausche sind ELK-Kanten zwischen Ports. `portLinks` sind kurze Kanten zwischen dem Akteur-Oval und dem Aktivitäts-Oval.
- Szenario-Elemente werden **in einem zweiten Pass** innerhalb jeder Aktivität gelegt: Start links, Operatoren in der Mitte, Schnittstellen am Rand. So beeinflussen sie das globale Layout nicht.

**Text:**
- Zwei Passes. Zuerst werden Labels gemessen: im Browser über Canvas `measureText`, in Node über eine Tabelle mit Schriftmetriken.
- Die Maße gehen als Labelgrößen an ELK.
- Lange Labels werden umgebrochen, ab 3 Zeilen gekürzt mit „…" und vollem Text im `<title>`-Tooltip.

**Renderer:**
- Eigene SVG-Symbole laut NOTATION.md §1 und §7, Farben aus den Folien.
- Ebenen getrennt: `<g id="actors">`, `<g id="exchanges">`, `<g id="scenario">`, `<g id="labels">`.

**Prüfung:**
- Snapshot-Tests der SVG-Struktur.
- Screenshot-Vergleich gegen die Folienbilder per Augenschein für baeckerei, logistik, geschenkportal, office_ki_b und auto_beidseitig.

**Stand nach Stufe 2** (Code: `packages/core/src/layout/`, `packages/core/src/render/svg.ts`). Abweichungen vom Plan oben:
- **⚠ Innenlayout ohne elkjs.** Aktivitäten im Akteur, Mitglieder im Composite, Ovale, Ports und Szenario legt eigener, deterministischer Code. elkjs übernimmt nur die obersten Kästen und die Führung der Austauschlinien (layered, orthogonal, Ports mit `FIXED_POS`). Grund: Die Folien verlangen, dass die Ports einer Kette (Composite → Akteur → Aktivität) auf einer Höhe liegen und die Ovale auf beiden Rändern paarweise gegenüberstehen. Das lässt sich direkt sicherstellen, mit `INCLUDE_CHILDREN` in elkjs dagegen nicht verlässlich.
- **Seiten der Schnittstellen:** E/W für Austausche nach außen, je nach Lage des Partners. Der Nachfrager, also wer den Pfad in die Verbindung trägt, steht links. N/S gilt für **interne** Austausche zwischen übereinander gestapelten Aktivitäten bzw. Mitgliedern: Das obere Element bekommt S, das untere N, und die Linie läuft senkrecht (wie Airbnb Ü02 S. 27).
- **Szenario:** Stimuli und Operatoren werden spaltenweise vom Oval nach innen gelegt (Abstand = längster Pfad bis zur Schnittstelle), die Höhe richtet sich nach den Nachbarn. Fork/Join wird aus den Kanten bestimmt.
- **Textmessung:** in Node über eine Tabelle mit Arial-Breiten; im Browser kann ein Canvas-Messer übergeben werden (`LayoutOptions.measurer`). Umbruch, Kürzung ab 3 Zeilen mit „…“, voller Text im `<title>`.
- **Pinned:** fixiert werden in Stufe 2 die obersten Kästen (Akteure/Composites). Ihr Inhalt wandert mit, die Linien zu ihnen werden einfach orthogonal neu geführt. Feinere Fixierung folgt mit dem Editor in Stufe 4.
- **Ansehen:** `npm run render` schreibt alle Fixtures als SVG plus `render-out/index.html`.
- Bekannte Schönheitsfehler: Pfadlinien können eine Aktivitätsbeschriftung kreuzen; Austauschbeschriftungen liegen teils knapp an der Linie; sehr breite Modelle (Nvidia b) werden klein.

## 7. Stufe 4: Editor
1. Verschieben (nur Layout, `pinned`) und Labels bearbeiten.
2. Elemente hinzufügen, löschen und neu verbinden. Nach jeder Änderung läuft die Validierung live; Diagnosen erscheinen in einer Liste und am Element.
3. Szenario bearbeiten: Stimuli, AND/OR, Kanten.
4. Speichern und Laden als JSON (Semantik + Layout in einer Datei, getrennte Schlüssel). Export als SVG und PNG (über Canvas).
5. Undo/Redo über einen Kommando-Stack.

## 8. Evaluation (`npm run eval`)
- Für jede Fixture mit `kind: "solution"` läuft die Extraktion N-mal (Standard 3, wegen der Streuung des LLMs).
- Ein Abgleich mit dem erwarteten Modell nach F10 ordnet Akteure, Aktivitäten, Wertobjekte, Austausche (Tripel *Geber, Nehmer, Objekt*) und Szenarioknoten (Typ + Aktivität) zu.
- Pro Lauf berichtet: Validierung ja/nein, fehlende und zusätzliche Elemente je Kategorie, Benennungsabweichungen, Anzahl der Repair-Runden, Tokens und Kosten.
- Ausgabe als Tabelle in der Konsole plus `eval-results/<datum>.json`. Gesamtquote: Anteil der Läufe, die gültig sind und deren Kernmenge (Akteure + Austausche) vollständig ist; dazu Precision und Recall je Kategorie.
- **Ein Eval-Lauf kostet echtes Geld.** Vor dem ersten Lauf nenne ich die geschätzten Kosten und hole dein OK ein.
- Die Fixtures, die im Prompt als Beispiele dienen, werden in der Evaluation ausgelassen bzw. getrennt ausgewiesen.

## 9. Später: Import/Export des e³value-Editor-Formats
Sobald du einen Export bereitstellst, kommt eine **Stufe 5** dazu: ein Adapter zwischen dem kanonischen Modell und diesem Format, getestet mit Round-Trip-Tests über die Fixtures.

---

# Aufgabenliste

Nach jeder Stufe gibt es eine Zusammenfassung, dann warte ich auf dein OK.

### Stufe 1: Datenmodell, Validierung, Tabellen
1. `git init`, Workspaces, TypeScript, Vitest, ESLint/Prettier, `.gitignore`.
2. Zod-Schema `E3Model` (aus fixture-v0) und `E3Layout`. Test: Alle 29 Fixtures parsen.
3. Hilfsfunktionen: Index (ID → Element), Besitzer-Auflösung, Pfadverfolgung über Austausche und `portLinks`.
4. Validierungsregeln aus §5, je Regel positive und negative Unit-Tests. Ein Test prüft alle Fixtures mit `kind: solution` auf die erwarteten Diagnosen; die Abweichungen von souvenirshop und nvidia_b sind dokumentiert.
5. Tabellen-Generator plus Tests. Ausgabe als Datenstruktur und als Markdown/CSV.
6. Modellvergleich (`compare`) plus Tests. Er wird später von der Evaluation genutzt.

### Stufe 2: Layout + SVG
7. elkjs-Graph-Aufbau und Abbildung des Ergebnisses. Tests: keine Überlappung von Geschwistern, Ports auf der richtigen Seite.
8. Textmessung (Interface, Node-Implementierung) und Umbruch/Kürzung.
9. Renderer für die Symbole, Ebenen, Szenario-Pass.
10. Minimale Web-App: Fixture wählen, dann Diagramm und Tabellen anzeigen. Screenshots im Vergleich mit den Folien.

### Stufe 3: LLM-Extraktion
11. Extraktions-Schema und Normalisierer (Extraktion → kanonisches Modell). Tests: Normalisierer-Fixtures, ohne LLM.
12. Hono-Server, `/api/extract`, Prompt-Datei, Structured Outputs, Repair-Loop. Tests mit gemocktem SDK.
13. `npm run eval` mit Kostenabschätzung. Danach erster Lauf, nur nach deinem OK.
14. UI: Eingabefeld für den Text, Ergebnisanzeige mit `assumptions`, `openQuestions` und `reviewFlags`.

### Stufe 4: Editor
15. Verschieben und Pinnen, Labels bearbeiten.
16. Hinzufügen, Löschen, Verbinden mit Live-Validierung.
17. Szenario-Editor (Stimuli, AND/OR).
18. Speichern und Laden als JSON, Export als SVG und PNG, Undo/Redo.
