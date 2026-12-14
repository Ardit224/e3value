# e³value-Notation laut Vorlesung (WS 2026/27, Prof. Möller, TU Braunschweig)

Stand: Phase 0. Quelle sind ausschließlich die Folien in `docs/folien/`. Die Seitenangaben `Ü01 S. 24` beziehen sich auf die PDF-Seite der Datei **mit** Lösung:

| Kürzel | Datei |
|---|---|
| Ü01 | `Übung/Übung_1/WS2627_Ü01_Basic_E3_Value_1_2.pdf` |
| Ü02 | `Übung/Übung_2/WS2627_Ü02_Basic_E3_Value_2_2.pdf` |
| Ü03 | `Übung/Übung_3/WS2627_Ü03_E3_Value_BundlingSourcing.pdf` |
| Ü04 | `Übung/Übung_4/WS2627_Ü04_E3_RealeModelle_ohneLsg.pdf` (keine Lösungen) |
| Ü05 | `Übung/Übung_5/WS2627_Ü05_E3_Operatoren.pdf` |
| VL02 | `Vorlesung/WS_2627_VL02_Grundlagen_der_Modellierung.pdf` |
| CS | `Vorlesung/WS_2627_Casestudy.pdf` |

Die Vorlesungen VL01 und VL03–VL06 sowie Ü06 (Usage Control Policies) enthalten keine e³value-Notation, die über die hier genannte hinausgeht. VL02 S. 59 zeigt nur ein weiteres Beispieldiagramm.

Markierungen: **[OFFEN]** = die Folien legen es nicht fest oder widersprechen sich, dazu gibt es eine Frage an dich. **[INTERPRETIERT]** = aus Diagrammen abgeleitet, nicht als Text auf den Folien.

---

## 1. Notationselemente

### 1.1 Akteur (Actor)
- **Definition** (Ü01 S. 9, 11): „Ein Akteur ist eine Einheit, die für ihr Überleben und ihr Wohlergehen verantwortlich ist … wirtschaftlich unabhängig." / „ökonomisch unabhängige Entitäten, die darauf abzielen Profit zu machen. z.B.: Organisationen, Unternehmen, Universitäten, Konsumenten".
- **Aussehen** (Ü01 S. 11, 24): Rechteck mit dünnem schwarzem Rand und hellgrauer Füllung (#f2f2f2). Der Name steht **fett** oben links, mal innerhalb, mal knapp oberhalb des Rechtecks (beides kommt vor, z. B. Ü01 S. 43 oberhalb, Ü05 S. 16 innerhalb). **[OFFEN: welche Variante wir rendern]**
- **Datenmodell:** `Actor { id, name, kind: "actor" }`

### 1.2 Marktsegment (Market Segment)
- **Definition** (Ü01 S. 13): „Mehrere Akteure die gleich behandelt werden und ein Marktsegment bilden"; Ü01 S. 19: „Segment vergleichbarer Akteure"; Ü01 S. 32: „Ein Akteur ≠ Mehrere Akteure = Marktsegment".
- **Aussehen:** wie ein Akteur, aber mit **zwei weiteren Rechtecken dahinter**, die nach links unten versetzt sind (drei gestapelte Rechtecke). Der Name ist fett.
- **Datenmodell:** `Actor { kind: "marketSegment" }`

### 1.3 Composite Actor / Partnerschaft
- **Definition** (Ü03 S. 18, Ü04 S. 8): Partnership = „Darstellung von einer Zusammenarbeit, für Kunde eine gemeinsame Schnittstelle → Partner definieren Wert gemeinsam!". Ü03 S. 24: „Partnerschaft bzw. Composite Actor".
- **Aussehen:** großes Rechteck, das die beteiligten Akteure **enthält**. Der Name steht fett oben links, z. B. „McFlurry Kooperation", „Office-KI-Partnerschaft", „Luxusreise (Partnerschaft)". Füllung hellblau (Ü03 S. 26, 29) bzw. weiß (Ü04 S. 8). **[OFFEN: Farbe]**
- Die Folien zeigen zwei Varianten:
  - (a) Der Composite Actor hat **eine eigene Wertschnittstelle** auf seinem Rand, die zur Kundenseite hin bündelt. Deren Ports sind mit den Schnittstellen der Mitglieder verbunden (Ü03 S. 29, Ü04 S. 8). Das entspricht der Definition („gemeinsame Schnittstelle").
  - (b) **Keine eigene Schnittstelle:** Der Kunde tauscht direkt mit einem Mitglied (McDonald's), das Mitglied tauscht intern mit dem zweiten Mitglied (Ü03 S. 26). **[OFFEN: Sind beide Varianten gültig?]**
- **Datenmodell:** `Actor { kind: "compositeActor", members: ActorId[] }`. Mitglieder sind Akteure oder Marktsegmente.

### 1.4 Wertaktivität (Value Activity)
- **Definition** (Ü01 S. 10, 12): „Eine Wertaktivität ist eine Aufgabe, die von einem Akteur ausgeführt wird und potenziell zu einem Nutzen für den Akteur führt."
- **Aussehen:** **weißes Rechteck mit stark abgerundeten Ecken** innerhalb des Akteurs. Name: Verb im Infinitiv bzw. kurze Verbphrase, normal gesetzt (nicht fett), steht oben links oder oben rechts *innerhalb* der Aktivität, gelegentlich direkt darüber (Ü01 S. 43, Ü02 S. 11).
- Ein Akteur kann **mehrere** Aktivitäten haben (Ü01 S. 52 Souvenirshop, Ü02 S. 27 Airbnb).
- Eine Aktivität kann **ohne Schnittstelle** sein: Ü02 S. 33 „Technischen Support leisten", VL02 S. 59 „LLM trainieren".
- **Datenmodell:** `ValueActivity { id, name, owner: ActorId }`, genau ein Besitzer.

### 1.5 Wertschnittstelle (Value Interface)
- **Definition** (Ü01 S. 11, 21): „Wertschnittstellen organisieren Wertports und helfen Reziprozität und Wertflüsse zu modellieren. Akteure können eine oder mehrere Wertschnittstellen haben, die jeweils einen reziproken Wertaustausch modellieren."
- **Aussehen:** **senkrechtes, schmales Oval** (abgerundetes Rechteck), rosa gefüllt (#f4a6b4) mit schwarzem Rand. Es sitzt auf dem Rand des Akteurs bzw. der Aktivität und enthält die Ports übereinander. Liegt die Schnittstelle oben oder unten am Element, ist das Oval waagerecht (Ü02 S. 27, Ü03 S. 16, 23, 26, Ü05 S. 12).
- **Zweischichtigkeit [INTERPRETIERT, wichtig]:** In fast allen Lösungen sitzen zwei Ovale nebeneinander:
  1. eines auf dem Rand der **Aktivität** (innen),
  2. eines auf dem Rand des **Akteurs** (außen).
  Ihre Ports sind paarweise durch kurze waagerechte Linien verbunden. Erst diese Zweischichtigkeit drückt **Bundling** aus (siehe Abschnitt 3): Die Außen-Schnittstelle bündelt Ports, die innen auf verschiedene Aktivitäten verteilt sind (oder umgekehrt).
- Ausnahmen:
  - Bei Austauschen **zwischen zwei Aktivitäten desselben Akteurs** sitzt die Schnittstelle nur an der Aktivität (Ü02 S. 27, 30, Ü03 S. 23, 31).
  - Bei Akteuren **ohne Aktivität** (Bundling-Lehrbeispiele Ü02 S. 20–23) sitzt sie nur am Akteur.
- **Verbindungspunkt:** Ein schwarzer Punkt auf der Schnittstelle markiert, wo der Abhängigkeitspfad andockt (1.10). **Jedes** Oval hat genau einen Punkt, auch ohne angeschlossenen Pfad (z. B. die äußere Schnittstelle am Akteur). Er sitzt **auf dem Rand des Ovals, der ins Innere des Besitzers zeigt**, mittig (Ü05 S. 16; nachgetragen nach Hinweis des Nutzers).
- **Datenmodell:** `ValueInterface { id, owner: ActorId | ActivityId, ports: ValuePort[] }` plus `PortLink { outer: PortId, inner: PortId }` für die Verbindung Akteur-Schnittstelle ↔ Aktivität-Schnittstelle (bzw. Composite ↔ Mitglied).

### 1.6 Wertport (Value Port)
- **Definition** (Ü01 S. 11, 20): „Value Ports repräsentiert Anfragen (requests) oder Angebote (offers) … Value Ports haben eine Richtung, mit der sie darstellen, ob Wertobjekte rein- oder rausgehen."
- **Aussehen:** **schwarzes gefülltes Dreieck** im Schnittstellen-Oval. Die Spitze zeigt in Flussrichtung:
  - Out-Port: zeigt vom Element weg, nach außen.
  - In-Port: zeigt ins Element hinein.
  - Bei waagerechten Schnittstellen zeigen die Dreiecke nach oben bzw. unten.
- **Datenmodell:** `ValuePort { id, direction: "in" | "out", valueObject: ValueObjectId }`

### 1.7 Wertobjekt (Value Object)
- **Definition** (Ü01 S. 12, 23): „Ein Objekt (Geld, Produkt, Dienstleistung) mit einem Wert für mindestens einen Akteur mit dem ein Wertaustausch abgebildet werden kann". Die Tabelle nennt als Beispiele „Money", „Data".
- **Aussehen:** kein eigenes Symbol. Es ist die **Beschriftung über bzw. an der Austauschlinie**. Teilweise steht die Kategorie in eckigen Klammern dahinter: „Aufpreis [Geld]", „KI-Plugin [Software]", „Drachen-Zungen [Zutat]", „McFlurry Drachenzungen [Produkt]" (Ü02 S. 18, Ü03 S. 26, 28).
- **Datenmodell:** `ValueObject { id, name, category?: string }`. Die Kategorie ist optional und wird als `Name [Kategorie]` gerendert.

### 1.8 Wertaustausch (Value Exchange)
- **Definition** (Ü01 S. 12): „Gegengerichtet läufige Value Ports, die einen Austausch von Werten (z.B. Dienstleistung gegen Geld) abbilden".
- **Aussehen:** dünne schwarze **durchgezogene Linie** von einem Out-Port zu einem In-Port. Sie ist meist orthogonal geführt, gelegentlich schräg (Ü02 S. 22, Ü03 S. 10, 11, VL02 S. 59). Die Richtung zeigen die Port-Dreiecke an beiden Enden; die Linie selbst hat **keine eigene Pfeilspitze**. Das Wertobjekt steht als Label an der Linie.
- **Datenmodell:** `ValueExchange { id, from: PortId (out), to: PortId (in), valueObject }`
- **Intern:** Austausche zwischen zwei **Aktivitäten desselben Akteurs** kommen in Musterlösungen vor (Airbnb „Rating/Sterne"/„Daten" Ü02 S. 27; TikTok „Empfehlung"/„Uploads" Ü02 S. 30; UrbanStyle „Budget"/„Empfehlung" Ü03 S. 23; KI-Prognose Ü03 S. 31; Insourcing Ü04 S. 8). Ebenso zwischen zwei Mitgliedern eines Composite Actors (Ü03 S. 26). **Das widerspricht deiner Regel „verschiedene Akteure", siehe Frage F3.**

### 1.9 Start- und Stopp-Stimulus
- **Definition** (Ü01 S. 13, Ü02 S. 40, Ü03 S. 37): Start = „Auslöser eines Wertszenarios (z.B. Kunde möchte ein Produkt haben)"; Stopp = „Ende eines Wertszenarios (z.B. Bedürfnis ist befriedigt / Wertkette endet an Systemgrenze)".
- **Aussehen:**
  - Start = **gefüllter dunkelroter Kreis** (#c0203c) mit schwarzem Rand.
  - Stopp = derselbe Kreis mit einem **weißen Ring und einem äußeren schwarzen Ring** (Bullseye).
  - Beide liegen **innerhalb einer Aktivität**.
- Ü01 S. 62: „Ein e³value-Modell kann auch mehrere (Stopp-) Stimuli haben." Es kommen auch mehrere Start-Stimuli vor (Airbnb 2.1, Nvidia 2.3b, Airbnb 1.4b).
- **Datenmodell:** `ScenarioNode { id, type: "start" | "stop", owner: ActivityId }`

### 1.10 Abhängigkeitspfad / Verbindungselement (Dependency Path, Connect Element)
- **Definition** (Ü05 S. 8): „Ein Abhängigkeitspfad ist ein azyklischer Graph, der mit einem oder mehreren Kundenbedürfnissen beginnt und in einem oder mehreren Begrenzungselementen endet." Wird eine Wurzel ausgelöst, werden alle Schnittstellen ausgelöst, durch die der Pfad läuft. Es darf **keine Zyklen** geben.
- **Aussehen:** **schwarze gepunktete Linie** (Ü01 S. 24: „Verbindungselement (Connect Element)"), innerhalb von Aktivitäten. Sie verbindet Stimulus, Operator und Schnittstelle. An der Schnittstelle endet sie in einem schwarzen Punkt.
- Zwischen Akteuren läuft der Pfad **implizit über die Wertaustausche** weiter. Dafür wird keine eigene Linie gezeichnet.
- Innerhalb einer Aktivität darf der Pfad von einer Schnittstelle direkt zu einer anderen laufen (Durchreichen, z. B. Mensa „organisieren" Ü01 S. 43, Airbnb „vermitteln").
- **Datenmodell:** `ScenarioEdge { from, to }`. Die Endpunkte sind Stimuli, Operatoren oder Schnittstellen; beide liegen in derselben Aktivität bzw. demselben Akteur.

### 1.11 UND-Operator (AND)
- **Definition** (Ü05 S. 9): „Eine UND-Abhängigkeit ist eine logische Verknüpfung … dargestellt durch eine Linie, deren eine Seite einen Verbindungspunkt aufweist … und deren andere Seite Verbindungspunkte aufweist … Konjunktionen … rein logische Konstruktion, die keine zeitliche Reihenfolge darstellt." Bedeutung: „a tritt … genau dann ein, wenn b, c und d … eintreten." Ü05 S. 13: „Und-Operatoren verbinden zwei notwendige Bedingungen".
- **Aussehen:** ein **gerader Balken**. Auf einer Seite liegt **ein** Verbindungspunkt (die Wurzel a), auf der anderen Seite liegen **n** Punkte (b, c, d). Im Diagramm steht der Balken meist senkrecht (Ü05 S. 10, 16, 20), die Wurzel links, die Äste rechts.
- **Datenmodell:** `ScenarioNode { type: "and", owner }`. Die Richtung ergibt sich aus den Kanten: Fork = 1 rein, n raus; Join = n rein, 1 raus.

### 1.12 ODER-Operator (OR)
- **Definition** (Ü05 S. 11): „… durch einen kleinen Baum dargestellt, dessen Wurzel einen Verbindungspunkt enthält … Blätter … Disjunktionen." Bedeutung: „a tritt … genau dann auf, wenn **genau eines** von b, c oder d … auftritt". Hinweis auf der Folie: **„e³value OR = logisches XOR (exklusives Oder)"**. Ü05 S. 13: „Oder-Operatoren verbinden zwei optionale Bedingungen".
- **Aussehen:** ein **kleiner Baum**: ein Wurzelpunkt, ein kleiner Verzweigungspunkt und davon ausgehend Linien zu n Blatt-Punkten (Y-Form). Er kommt als Fork vor (Ü05 S. 12, 16, 20) und als Join (Ü05 S. 16, oberer Operator: zwei Blätter laufen zu einer Wurzel zusammen).
- **Datenmodell:** `ScenarioNode { type: "or", owner }`. Fork/Join wie bei AND.

### 1.13 Hervorhebungen (keine Notation)
Rote Pfeile, gestrichelte rote Rahmen („Outsourcing"), rote Kreuze („Kein Bundling") und violette Hinweisboxen sind **Erklär-Annotationen** auf den Folien, kein Teil der Sprache. Auf Ü05 S. 18 ist ein Pfad violett eingefärbt, um eine Option zu zeigen. Das ist eine Darstellung zur Erklärung, kein Element.

---

## 2. „Optional / zusätzlich / alternativ" im Szenario

Die Folien verwenden **drei verschiedene Muster**:

### 2.1 Muster A: „X oder Y" (exklusiv) → OR-Fork
GeschenkPortal 5.2 (Ü05 S. 20): „Je nach Geschenkwunsch kauft es den Artikel **entweder** bei Spielwarenhändlern **oder** Buchhändlern" → OR-Fork in der Aktivität „Bestellung abwickeln", ein Ast pro Lieferant. Ebenso Oliver/Lieferdienst (Ü05 S. 12): selbst kaufen ODER liefern lassen.

### 2.2 Muster B: „A und optional zusätzlich B" → OR über {nur A, A+B} mit AND und OR-Join
**Das ist die Konvention der Dozentin für „optional zusätzlich"** und genau der Logistik-Fall (Ü05 S. 16–18, Folientitel: **„Umgehen des exklusiven Oder bei e3value Modellierung"**). Weil OR exklusiv ist, darf man nicht einfach „A OR B" modellieren. Stattdessen:

```
Start ──► OR-Fork ──Ast 1──────────────────────► OR-Join ──► Schnittstelle A (Effizienzberater)
              └──Ast 2──► AND-Fork ──Ast 2a────► OR-Join
                               └─────Ast 2b────► Schnittstelle B (Datenbankdienstleister)
```
- Option 1 (Ü05 S. 18 links): „lassen sich **nur** die Prozesse optimieren" = Ast 1.
- Option 2 (Ü05 S. 18 rechts): „lassen sich die Prozesse optimieren **und** eine Datenbank erstellen" = Ast 2 (AND auf beide).
- Der OR-Join vor Schnittstelle A sorgt dafür, dass A in beiden Optionen genau einmal ausgelöst wird.
- Alle Operatoren liegen **in der Aktivität des Akteurs, der die Wahl trifft** (Logistikunternehmen / „Logistik betreiben"). Die Stopp-Stimuli liegen bei den Dienstleistern.

### 2.3 Muster C: „Kunden können optional X" → eigenes Szenario mit eigenem Start-Stimulus
Airbnb 2.1 (Ü02 S. 27): „Die Gäste können **optional** zustimmen, ihre Daten zur Bewertung … zu teilen" → **kein Operator**. Stattdessen gibt es eine **zweite Aktivität „bewerten"** im Segment Gäste mit **eigenem Start-Stimulus** und eigenem Pfad. Ähnlich Airbnb 1.4(B) (Ü02 S. 18, „können … kontaktieren, beispielsweise falls …"): eigene Aktivität „essen" mit eigenem Start. Auch Nvidia 2.3b („Daten bereitstellen" mit eigenem Start) folgt diesem Muster.

### 2.4 Muster D: „bei jedem X zusätzlich Y" (verpflichtend) → AND
GeschenkPortal 5.2: „beauftragen die Käufer **bei jedem Geschenkkauf zusätzlich** selbst einen Verpackungsservice" → AND-Fork bei Käufer/Kunden. Hans (Ü05 S. 10): „Essen und dabei Punkte sammeln" → AND.

**[OFFEN, F1]:** Die Folien sagen nicht, wann Muster B und wann Muster C gilt. Mein Vorschlag für die Extraktions-Heuristik:
- Hängt das Optionale **am selben Bedürfnis/Anlass** wie der Hauptaustausch („optional können sie **zusätzlich** … beauftragen", gleiche Aktivität), dann Muster B.
- Ist es ein **eigenständiger Anlass** mit eigener Aktivität („können optional … teilen/kontaktieren"), dann Muster C.

---

## 3. Bundling (Definition der Folien)

- **Ü02 S. 20** (nach Gordijn & Wieringa 2023, S. 23–24): „Die Kombination von verschiedenen Wertangeboten wird ‚Bundling' genannt. Wertangebote können verwendet werden, um Bündelungen auszudrücken. Bündelungen können vom Lieferanten und/oder vom Kunden motiviert sein." Weiter: „Wertangebot = einem oder mehreren Wertobjekten".
- **Supply-Side Bundling** (Ü02 S. 20, Ü03 S. 10, 33): „Bei einer Bündelung auf Lieferantenseite möchte ein Akteur Wertgegenstände nicht einzeln, sondern in Kombination anbieten …" / „Der digitale Dienst und das Auto können **nur gemeinsam gekauft** werden." / „Der Anbieter bündelt mehrere Leistungen."
- **Customer-Side Bundling** (Ü02 S. 21, Ü03 S. 11, 33): „Der Kunde kombiniert ein Produkt mit Serviceleistung. Diese beiden Wertgegenstände haben für den Kunden nur in Kombination einen Nutzen." / „können nicht nur gemeinsam gekauft werden, aber das Kundensegment möchte es so." / „Der Kunde bündelt mehrere Leistungen."
- **Beides** (Ü03 S. 12): Beide Seiten haben je eine bündelnde Schnittstelle.
- **Kein Bundling** (Ü03 S. 9): Jede Leistung hat auf beiden Seiten ihre eigene Schnittstelle.

**Darstellung = Struktur der Schnittstellen [INTERPRETIERT aus Ü02 S. 22–23, Ü03 S. 9–12, Ü02 S. 33/35]:**
- Bündelnde Seite: **eine** Schnittstelle enthält die Ports **mehrerer Wertangebote**, z. B. Geld + Auto + Daten + Analyse. Auf der Anbieterseite verteilen sich diese Ports innen auf mehrere Aktivitäten (Außen-Oval am Akteur → mehrere Innen-Ovale an verschiedenen Aktivitäten). Auf der Kundenseite laufen sie in eine Aktivität („digitalisiertes Auto nutzen").
- Nicht bündelnde Seite: eine Schnittstelle **pro** Wertangebot.
- Bundling ist also **keine eigene Entität**, sondern eine **ableitbare Eigenschaft**: Eine Schnittstelle gruppiert Ports, die zu mehr als einem reziproken Paar (Wertangebot) gehören. Fürs Datenmodell schlage ich vor, Bundling **abzuleiten** (für Tabelle und Validierung) und optional als Annotation `bundling: "supply" | "customer"` an der Schnittstelle zu speichern, damit die Absicht aus dem Text erhalten bleibt.
- Abgrenzung zur Partnerschaft: Ü03 S. 29 „Partnership & Supply-Side Bundling" = Composite Actor **mit** bündelnder Schnittstelle. Ü03 S. 28 Customer-Side Bundling **ohne** Composite Actor.

**Sourcing** (Ü03 S. 18, 33, Ü04 S. 8):
- Insourcing: Aktivität beim Akteur selbst, also interner Austausch zwischen zwei Aktivitäten.
- Outsourcing: Aktivität bei einem Partner-Akteur.

Das sind **Modellierungsmuster**, keine eigenen Symbole.

---

## 4. Heuristiken der Dozentin (Text → Modell)

Aus dem Fragenkatalog „E³value Konstrukte" (Ü01 S. 29 ff.), der bei jeder Aufgabe abgearbeitet wird, und aus den farbigen Text-Markierungen (Ü01 S. 52, Ü02 S. 11, 18; rot = Akteure, orange = Wertobjekte, grün = Aktivitäten):

| Schritt | Frage auf den Folien | Konstrukt | Textsignal |
|---|---|---|---|
| 1 | Welche Akteure tauschen etwas aus? | Akteure / Marktsegmente | Subjekte und Organisationen; **Plural/Gattungsbegriff → Marktsegment** („Kunden", „Studenten", „Logistikunternehmen", „Gastgeber"); **Eigenname/Einzelorganisation → Akteur** („Bäckerei", „Airbnb", „Nvidia", „ein Effizienzberater") |
| 2 | Welche Aktivitäten führen die Akteure aus? | Wertaktivitäten | Verben, oft **aus dem Zweck** gebildet („um es zu essen" → *essen*; „backen"); als Infinitiv benannt |
| 3 | Was tauschen die Akteure aus? | Wertobjekte | Substantive bei „gegen", „bezahlen", „erhalten", „zur Verfügung stellen"; **Geld** fast immer explizit |
| 4 | Welche reziproken Beziehungen gibt es? | Wertschnittstellen | „X gegen Y", „im Gegenzug", „dafür" |
| 5 | Wie viele Wertobjekte werden ausgetauscht? | Wertports | wird gezählt: „4 (2+2)", „6 (3+3)" |
| 6 | Welcher Akteur bekommt welches Wertobjekt? | Wertaustausch | Richtung |
| 7 | Wie läuft der Austausch in der Gesamtheit ab? | Wertszenario | Wer hat das Bedürfnis (Start)? Wo endet die Kette (Stopp)? |

Weitere Beobachtungen:
- **Start-Stimulus beim Endkunden** bzw. beim Akteur mit dem Bedürfnis, **Stopp am Ende der Wertkette** (Systemgrenze), meist beim letzten Zulieferer.
- **Kontextabhängigkeit wird ausdrücklich gelehrt** (Ü01 S. 16, 19): „Beides kann richtig sein!!! Es kommt darauf an was man modellieren möchte", sowohl bei Akteur vs. Segment als auch bei der Granularität der Aktivitäten. Deshalb gehören solche Entscheidungen in `assumptions`.
- **Daten sind Wertobjekte**: Daten, Nutzerdaten, Prozessdaten → „Daten" (Ü05 S. 16 benennt „Prozessdaten" kurz als „Daten").
- **Nicht-monetäre Gegenleistungen** sind zulässig: Aufmerksamkeit/Nutzerdaten gegen Content (TikTok), Anerkennung des Beitrags (Konferenz), Forderung gegen Kredit (Bücherregal), DSGVO-Zertifikat.
- **Granularität:** Erwähnte Unternehmensinterna ohne Austausch („Endmontage übernimmt Apple selbst") werden zu eigenen Aktivitäten, wenn sie Insourcing zeigen sollen (Ü04 S. 8).
- **Case-Study-Bewertung** (CS S. 4): „Methodische Korrektheit (**Reziprozität**/Value Interfaces, klare Value Objects, sinnvolle **Granularität**) und Stimmigkeit".
- **Negativbeispiel** (Ü05 S. 22): Das Konferenzmodell (nach Weigand et al. 2007) ist markiert als „Schlechtes Modell → widerspricht der Notation". Annotiert ist „Gutachter: **Eigentlich ein Marktsegment**", eingekreist ist ein AND-Konstrukt in „registrieren & organisieren".

---

## 5. Reziprozität (für die Validierung)

- Folien: Schnittstellen „helfen Reziprozität … zu modellieren", jede modelliert „einen reziproken Wertaustausch"; Wertaustausch = „gegengerichtet läufige Value Ports".
- **In allen Musterlösungen hat jede Schnittstelle ≥ 1 In-Port und ≥ 1 Out-Port.** Deine Regel ist damit auf allen Lösungen erfüllt. Eine Ausnahme bilden nur Ports, die an einer Bündel-Schnittstelle innen auf mehrere Aktivitäten verteilt werden: Jede Innen-Schnittstelle hat dort wieder ≥ 1 In und ≥ 1 Out (Ü02 S. 23, Ü03 S. 10).
- Mehrere Out-Ports in einer Schnittstelle sind erlaubt, z. B. Daten + Beratungshonorar gegen Prozessoptimierung (Ü05 S. 16).
- „Kein Out ohne Gegenleistung" lässt sich damit **pro Schnittstelle** prüfen. Ob ein Wert ohne Gegenwert gegeben werden darf, z. B. eine Spende, zeigen die Folien nicht. **[OFFEN, F6]**

---

## 6. Abweichungen Folien ↔ Standardnotation (Gordijn & Akkermans 2001 / e3tools)

| # | Beobachtung auf den Folien | Standard (Literatur/e3tools) | Folge für uns |
|---|---|---|---|
| D1 | **Implizite Verzweigung ohne Operator**: Ein Pfad teilt sich mit einem einfachen T-Stück oder läuft aus einem Start in zwei Richtungen (Bücherregal Ü01 S. 62; TikTok Ü02 S. 30; Nvidia Ü02 S. 35; KI-Prognose Ü03 S. 31). | Verzweigung nur über AND/OR | [OFFEN, F2] als AND werten? |
| D2 | **Interne Austausche** zwischen Aktivitäten desselben Akteurs bzw. Mitgliedern eines Composite | in e3value erlaubt (Aktivität–Aktivität) | widerspricht deiner Regel „verschiedene Akteure" [F3] |
| D3 | **Pfad springt zwischen Aktivitäten ohne Schnittstelle** (Souvenirshop Ü01 S. 52: anbieten → Magnet bedrucken; Nvidia Ü02 S. 35: zu „Technischen Support leisten") | Pfad läuft nur über Schnittstellen bzw. Austausche | [F4] |
| D4 | Doppelte Ovale (Akteur + Aktivität) werden immer gezeichnet, auch ohne Bundling | e3tools zeichnet Schnittstellen nur dort, wo sie modelliert sind | Renderer erzeugt die Zweischichtigkeit |
| D5 | Ein Teil der Folien hat **keine Stimuli** (Nvidia 2.3a, Bundling-Lehrbeispiele) | Szenario optional | Szenario darf fehlen; Validierung gibt dann eine Warnung, keinen Fehler? [F5] |
| D6 | Senkrechte Verbindungslinie zwischen zwei Innen-Ovalen derselben Aktivität (Ü05 S. 10, 16, 20) | nicht Teil der Notation | wahrscheinlich ein Artefakt des Zeichenwerkzeugs [F7] |
| D7 | OR wird ausdrücklich als **XOR** definiert | Gordijn: OR mit Fraktionen/Gewichten | Muster B (Abschnitt 2.2) nötig; wir speichern keine Fraktionen |
| D8 | Wertobjekt-Kategorie in eckigen Klammern „[Geld]" | in e3value separate Objekt-Eigenschaft | optionales Feld `category` |
| D9 | Die Konferenz-Lösung ist als „widerspricht der Notation" gekennzeichnet | — | nur Negativ-Fixture |
| D10 | Beschriftung von Akteur und Aktivität mal innerhalb, mal außerhalb | e3tools: Name innen oben | eine Variante festlegen [F8] |
| D11 | Die Supply-Side-Bündel-Schnittstelle von Nvidia 2.3a sitzt an der **Aktivität** „Rechenzentren betreiben", obwohl sie zwei Aktivitäten bedient | gehört an den Akteur | Fixture als Akteur-Schnittstelle interpretiert |

---

## 7. Farben (aus den Folien gemessen, ungefähr)

| Element | Farbe |
|---|---|
| Füllung Akteur / Segment | #f2f2f2, Rand #000 |
| Füllung Aktivität | #ffffff, Rand #000, Radius ≈ 18 px bei 1100 px Folienbreite |
| Schnittstelle | #f4a6b4 (rosa), Rand #000 |
| Start und Stopp innen | #c0203c |
| Composite Actor | #eaf2fb (hellblau) oder weiß |
| Austausch | schwarze Linie 1 px |
| Pfad | schwarz gepunktet 2 px |
