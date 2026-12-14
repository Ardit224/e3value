# Entscheidungen zu den offenen Fragen aus Phase 0

Stand 2026-12-14. Die Fragen F1–F10 hast du mit „mach weiter" beantwortet. Damit gelten meine Vorschläge als angenommen. Jede Entscheidung lässt sich ändern; betroffen sind dann die genannten Regeln und Fixtures.

| # | Thema | Entscheidung | Wirkt auf |
|---|---|---|---|
| F1 | „optional" | **Muster B** (OR{nur A \| A ∧ B} + OR-Join vor A), wenn das Optionale zum selben Anlass bzw. derselben Aktivität gehört („zusätzlich beauftragen"). **Muster C** (eigene Aktivität mit eigenem Start-Stimulus), wenn es ein eigenständiger Anlass ist („können optional teilen/kontaktieren"). | Extraktions-Prompt, Fixtures `logistik`, `airbnb_b`, `airbnb_rating` |
| F2 | Verzweigung ohne Symbol | Wird immer als **ausdrückliches AND** gespeichert und gezeichnet. | Regel `PATH_FORK_WITHOUT_OPERATOR` (Fehler), Fixtures mit `implicit: true` |
| F3 | interne Austausche | **Erlaubt**: zwischen zwei Aktivitäten desselben Akteurs und zwischen Mitgliedern eines Composite Actors. Verboten sind Austausche innerhalb derselben Schnittstelle bzw. derselben Aktivität. | Regel `EXCHANGE_SAME_OWNER` |
| F4 | Pfadsprung zwischen Aktivitäten ohne Schnittstelle | **Fehler**. `souvenirshop` und `nvidia_b` werden als „weicht von der Folie ab" markiert. | Regel `PATH_CROSSES_ACTIVITY` |
| F5 | Modell ohne Szenario | **Warnung**, kein Fehler | Regel `NO_SCENARIO` |
| F6 | Reziprozität | Jede Schnittstelle hat ≥ 1 In- und ≥ 1 Out-Port. Nicht verlangt wird, dass Geld beteiligt ist. | Regel `INTERFACE_NOT_RECIPROCAL` |
| F7 | senkrechte Linie zwischen Ovalen | wird **ignoriert** (Artefakt des Zeichenwerkzeugs) | Renderer |
| F8 | Darstellung | Namen von Akteur und Aktivität **innen oben links** (Akteur fett). Composite Actor **hellblau**. Doppelte Ovale (Akteur + Aktivität) werden **immer** gezeichnet. | Renderer |
| F9 | Composite Actor | **Beide Varianten gültig**: mit eigener gebündelter Schnittstelle und ohne | Schema, Validierung |
| F10 | Namen in der Evaluation | Der Sollwert ist der **Name auf der Folie**. Der Abgleich ist tolerant (Normalisierung, Synonymliste, Ähnlichkeit) und meldet Abweichungen getrennt als „Benennung". | `npm run eval` |
| – | Git | `git init` erfolgt zu Beginn von Phase 1. | – |
