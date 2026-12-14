# Fallbeschreibung → e³value-Modell

Wandelt eine deutsche Fallbeschreibung in ein e³value-Modell (Tabellen + Diagramm in der Notation der Vorlesung) um. Ergebnis ist ein bearbeitbarer Entwurf.

## Starten

```powershell
npm install
copy apps\server\.env.example apps\server\.env   # nur für den API-Modus: ANTHROPIC_API_KEY eintragen
npm run dev:server    # Backend auf http://127.0.0.1:8787 (API-Schlüssel nur hier)
npm run dev:web       # Oberfläche auf http://localhost:5173
```

Alternativ zum Schlüssel in `.env`: `ant auth login` (Anthropic-CLI); das SDK findet die Anmeldung automatisch.

## Kostenlos nutzen (ohne API-Schlüssel)

Im Modus „Ohne API: über einen Claude.ai-Chat“ (Standard) braucht das Backend keinen Schlüssel:

1. Fallbeschreibung eingeben → **Prompt erzeugen und kopieren**.
2. Auf claude.ai einen neuen Chat öffnen, Prompt einfügen, senden.
3. Die Antwort komplett kopieren und in der App einfügen → **Antwort prüfen und zeichnen**.
4. Meldet die Prüfung Fehler: **Korrektur-Nachricht kopieren**, in denselben Chat senden, neue Antwort einfügen.

Die Prüfung, das Diagramm und die Tabellen laufen lokal. Im Chat gibt es keine erzwungene JSON-Struktur; die App prüft das Format deshalb selbst und meldet Abweichungen.

## Entwurf nachbearbeiten

- **Angleichen:** richtet die Kästen nur in der Höhe so aus, dass möglichst viele Linien gerade verlaufen (ohne dass sich Kästen überdecken). Danach lässt sich weiter von Hand verschieben; Rückgängig hebt es auf.
- **Linien verschieben:** einen mittleren Abschnitt einer Austauschlinie anfassen und quer ziehen, z. B. um überlappende Linien zu trennen. Die Enden bleiben an den Pfeilen; ändert sich der Verlauf grundlegend (z. B. durch Verschieben eines Kastens), wird der Versatz verworfen.
- **Beschriftungen verschieben:** Linienbeschriftungen und die Namen von Akteuren und Aktivitäten einzeln mit der Maus ziehen; der Versatz bleibt erhalten, auch wenn der Kasten später verschoben wird.
- **Verschieben:** Kästen im Diagramm mit der Maus ziehen. (an einer freien Stelle anfassen) Verschobene Kästen bleiben bei jeder weiteren Änderung an ihrer Stelle; „Layout zurücksetzen“ hebt das auf.
- **Bearbeiten** (Reiter neben „Prüfung“): Namen ändern (Enter übernimmt), Akteur ↔ Marktsegment umschalten, Akteure, Aktivitäten, Wertobjekte und Austausche löschen (abhängige Elemente werden mitgelöscht). Die Prüfung läuft danach sofort neu.
- **PDF herunterladen** speichert das aktuelle Diagramm (mit Verschiebungen und Änderungen) als Vektor-PDF auf A4.
- **Rückgängig** macht die letzten Änderungen schrittweise rückgängig (Verschieben eingeschlossen).

## Befehle

| Befehl | Zweck |
|---|---|
| `npm test` | alle Tests (ohne API-Aufrufe) |
| `npm run typecheck` | TypeScript-Prüfung aller Pakete |
| `npm run render` | alle Musterlösungen als SVG nach `render-out/` |
| `npm run eval` | Kostenschätzung der Evaluation (keine API-Aufrufe) |
| `npm run eval -- --yes [--runs 3] [--only logistik]` | Evaluation gegen die Musterlösungen (kostet Geld) |

## Aufbau

- `packages/core` – Schema, Validierung, Tabellen, Layout, SVG, Modellvergleich, Extraktionsformat + Normalisierer
- `apps/server` – Hono-Backend, Claude-Aufruf mit Repair-Loop (`prompts/extract-v1.md`)
- `apps/web` – Vite + React
- `tools/` – `render-fixtures.ts`, `eval.ts`
- `docs/` – NOTATION.md (Notation laut Folien), ENTSCHEIDUNGEN.md, ARCHITEKTUR.md
- `tests/fixtures` – 29 Musterlösungen aus den Übungen
