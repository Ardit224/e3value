import { useEffect, useMemo, useRef, useState } from "react";
import { Editor } from "./Editor";
import { downloadPdf } from "./pdf";
import {
  buildTables,
  layoutModel,
  topLevelUnit,
  straightenLayout,
  type Geometry,
  type E3Layout,
  renderSvg,
  highlightIds,
  validateModel,
  type E3Model,
  type TextMeasurer,
  type ValidationResult,
} from "@e3/core";

interface FixtureInfo {
  id: string;
  title: string;
  variant: string | null;
  hasText: boolean;
}

interface ExtractResponse {
  model: E3Model;
  validation: ValidationResult;
  normalizeIssues: { code: string; message: string }[];
  repairRounds: number;
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; costUsd: number };
  servedBy: string;
  promptVersion: string;
}

/** Textmessung im Browser über Canvas (zweiter Pass des Layouts nutzt echte Schriftmetriken). */
const canvasMeasurer: TextMeasurer = (() => {
  const ctx = document.createElement("canvas").getContext("2d")!;
  return {
    width(text, size, bold) {
      ctx.font = `${bold ? "bold " : ""}${size}px Arial, Helvetica, sans-serif`;
      return ctx.measureText(text).width;
    },
  };
})();

function download(name: string, content: string, type: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function App() {
  const [fixtures, setFixtures] = useState<FixtureInfo[]>([]);
  const [text, setText] = useState("");
  const [variant, setVariant] = useState("");
  const [effort, setEffort] = useState("high");
  const [model, setModel] = useState<E3Model | null>(null);
  const [source, setSource] = useState<"extraktion" | "musterloesung" | null>(null);
  const [meta, setMeta] = useState<ExtractResponse | null>(null);
  const [svg, setSvg] = useState("");
  // Layout-Ebene: verschobene (gepinnte) Kästen bleiben beim Neu-Layouten erhalten
  const [pins, setPins] = useState<E3Layout | undefined>(undefined);
  const [layout, setLayout] = useState<E3Layout | null>(null);
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [history, setHistory] = useState<{ model: E3Model; pins: E3Layout | undefined }[]>([]);
  const [tab, setTab] = useState<"pruefung" | "bearbeiten">("pruefung");
  const diagramRef = useRef<HTMLDivElement>(null);

  /** neues Modell aus Extraktion/Chat/Musterlösung: Verschiebungen und Verlauf zurücksetzen */
  function showModel(m: E3Model, src: "extraktion" | "musterloesung") {
    setModel(m);
    setSource(src);
    setPins(undefined);
    setHistory([]);
  }
  /** manuelle Änderung mit Rückgängig-Verlauf */
  function edit(m: E3Model, p: E3Layout | undefined = pins) {
    if (model) setHistory((h) => [...h.slice(-49), { model, pins }]);
    setModel(m);
    setPins(p);
  }
  function undo() {
    const last = history.at(-1);
    if (!last) return;
    setHistory((h) => h.slice(0, -1));
    setModel(last.model);
    setPins(last.pins);
  }

  // ---- Verschieben per Maus
  // Kästen: Geisterrahmen während des Ziehens, beim Loslassen fixieren und neu layouten.
  // Beschriftungen: Text wandert direkt mit, beim Loslassen wird der Versatz in der Layout-Ebene gespeichert.
  type Drag =
    | { kind: "box"; unit: string; start: DOMPoint; ghost: SVGRectElement; box: { x: number; y: number; w: number; h: number } }
    | { kind: "label"; id: string; start: DOMPoint; els: SVGElement[] }
    | { kind: "route"; id: string; seg: number; vertical: boolean; pts: { x: number; y: number }[]; start: DOMPoint; els: SVGElement[] };
  const drag = useRef<Drag | null>(null);
  function svgPoint(e: React.PointerEvent): DOMPoint | null {
    const el = diagramRef.current?.querySelector("svg");
    const ctm = el?.getScreenCTM();
    return ctm ? new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()) : null;
  }
  /** aktuelles Layout mit den bisherigen Fixierungen als Grundlage für eine neue Verschiebung */
  function basePins(l: E3Layout): E3Layout {
    const prev = pins ?? l;
    return {
      ...l,
      nodes: Object.fromEntries(Object.entries(l.nodes).map(([k, n]) => [k, { ...n, pinned: !!prev.nodes[k]?.pinned }])),
      ...(pins?.labels || l.labels ? { labels: { ...(l.labels ?? {}), ...(pins?.labels ?? {}) } } : {}),
    };
  }
  function onPointerDown(e: React.PointerEvent) {
    if (!model || !layout || e.button !== 0) return;
    const start = svgPoint(e);
    const svgEl = diagramRef.current?.querySelector("svg");
    if (!start || !svgEl) return;
    const labelId = (e.target as Element).closest("[data-label]")?.getAttribute("data-label");
    const routeId = (e.target as Element).closest("[data-route]")?.getAttribute("data-route");
    if (routeId && !labelId) {
      // Linie: nächstgelegenen inneren Abschnitt quer zu seiner Richtung verschieben (Enden bleiben an den Pfeilen)
      const els = [...svgEl.querySelectorAll<SVGElement>(`[data-route="${CSS.escape(routeId)}"]`)];
      const pts = (els[0]?.getAttribute("points") ?? "")
        .trim()
        .split(/\s+/)
        .map((xy) => xy.split(",").map(Number))
        .map(([x, y]) => ({ x: x!, y: y! }));
      let best = -1;
      let bestDist = Infinity;
      for (let k = 1; k + 2 <= pts.length - 1; k++) {
        const a = pts[k]!;
        const b = pts[k + 1]!;
        const dist =
          Math.abs(a.x - b.x) < 0.5
            ? Math.abs(start.x - a.x) + Math.max(0, Math.min(a.y, b.y) - start.y, start.y - Math.max(a.y, b.y))
            : Math.abs(start.y - a.y) + Math.max(0, Math.min(a.x, b.x) - start.x, start.x - Math.max(a.x, b.x));
        if (dist < bestDist) {
          bestDist = dist;
          best = k;
        }
      }
      if (best < 0 || bestDist > 12) return; // Endabschnitte an den Pfeilen sind fest
      const vertical = Math.abs(pts[best]!.x - pts[best + 1]!.x) < 0.5;
      drag.current = { kind: "route", id: routeId, seg: best, vertical, pts, start, els };
    } else if (labelId) {
      const els = [...svgEl.querySelectorAll<SVGElement>(`[data-label="${CSS.escape(labelId)}"]`)];
      drag.current = { kind: "label", id: labelId, start, els };
    } else {
      const id = (e.target as Element).closest("[data-id]")?.getAttribute("data-id");
      if (!id) return;
      const iface = model.interfaces.find((i) => i.id === id || i.ports.some((p) => p.id === id));
      const sNode = model.scenario?.nodes.find((n) => n.id === id);
      const unit = topLevelUnit(model, iface?.owner ?? sNode?.owner ?? id);
      const box = unit ? layout.nodes[unit] : undefined;
      if (!unit || !box) return;
      const ghost = document.createElementNS("http://www.w3.org/2000/svg", "rect");
      for (const [k, v] of Object.entries({ x: box.x, y: box.y, width: box.w, height: box.h }))
        ghost.setAttribute(k, String(v));
      ghost.setAttribute("class", "drag-ghost");
      svgEl.appendChild(ghost);
      drag.current = { kind: "box", unit, start, ghost, box };
    }
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    e.preventDefault();
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    const p = d && svgPoint(e);
    if (!d || !p) return;
    const dx = p.x - d.start.x;
    const dy = p.y - d.start.y;
    if (d.kind === "box") {
      d.ghost.setAttribute("x", String(d.box.x + dx));
      d.ghost.setAttribute("y", String(d.box.y + dy));
    } else if (d.kind === "route") {
      const moved = d.pts.map((p, i) =>
        i === d.seg || i === d.seg + 1 ? (d.vertical ? { x: p.x + dx, y: p.y } : { x: p.x, y: p.y + dy }) : p,
      );
      const attr = moved.map((p) => `${p.x},${p.y}`).join(" ");
      for (const el of d.els) el.setAttribute("points", attr);
    } else for (const el of d.els) el.setAttribute("transform", `translate(${dx} ${dy})`);
  }
  function onPointerUp(e: React.PointerEvent) {
    const d = drag.current;
    drag.current = null;
    if (!d || !model || !layout) return;
    if (d.kind === "box") d.ghost.remove();
    const p = svgPoint(e);
    if (!p) return;
    const dx = Math.round(p.x - d.start.x);
    const dy = Math.round(p.y - d.start.y);
    if (Math.abs(dx) < 3 && Math.abs(dy) < 3) {
      if (d.kind === "label") for (const el of d.els) el.removeAttribute("transform");
      if (d.kind === "route") for (const el of d.els) el.setAttribute("points", d.pts.map((p) => `${p.x},${p.y}`).join(" "));
      return;
    }
    const base = basePins(layout);
    if (d.kind === "box") {
      edit(model, { ...base, nodes: { ...base.nodes, [d.unit]: { ...d.box, x: d.box.x + dx, y: d.box.y + dy, pinned: true } } });
    } else if (d.kind === "route") {
      const prevEdge = base.edges[d.id];
      const keep = prevEdge?.n === d.pts.length ? (prevEdge.offsets ?? []) : [];
      const old = keep.find((o) => o.seg === d.seg)?.d ?? 0;
      const offsets = [...keep.filter((o) => o.seg !== d.seg), { seg: d.seg, d: old + (d.vertical ? dx : dy) }];
      edit(model, { ...base, edges: { ...base.edges, [d.id]: { bendPoints: prevEdge?.bendPoints ?? [], offsets, n: d.pts.length } } });
    } else {
      const old = base.labels?.[d.id] ?? { dx: 0, dy: 0 };
      edit(model, { ...base, labels: { ...(base.labels ?? {}), [d.id]: { dx: old.dx + dx, dy: old.dy + dy } } });
    }
  }
  const pinnedCount =
    (pins ? Object.values(pins.nodes).filter((n) => n.pinned).length : 0) +
    (pins?.labels ? Object.keys(pins.labels).length : 0) +
    (pins ? Object.values(pins.edges).filter((e) => e.offsets?.length).length : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fixtureId, setFixtureId] = useState("");
  // Kopier-Modus (ohne API-Schlüssel, über einen Claude.ai-Chat)
  const [mode, setMode] = useState<"chat" | "api">("chat");
  const [chatPrompt, setChatPrompt] = useState("");
  const [answer, setAnswer] = useState("");
  const [repair, setRepair] = useState("");
  const [problems, setProblems] = useState<string[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  async function copy(what: string, content: string) {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(what);
    } catch {
      setError("Kopieren in die Zwischenablage nicht möglich – bitte den Text manuell markieren und kopieren.");
      return;
    }
    setTimeout(() => setCopied(null), 2500);
  }

  async function makeChatPrompt() {
    setError(null);
    const res = await fetch("/api/chat/prompt", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, variant }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error);
    setChatPrompt(data.prompt);
    setAnswer("");
    setRepair("");
    setProblems([]);
    await copy("prompt", data.prompt);
  }

  async function checkAnswer() {
    setError(null);
    const res = await fetch("/api/chat/check", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, answer }),
    });
    const data = await res.json();
    if (!res.ok) return setError(data.error);
    setProblems(data.problems);
    setRepair(data.repairMessage ?? "");
    if (data.model) {
      showModel(data.model, "extraktion");
      setMeta(null);
    }
  }

  useEffect(() => {
    // ein zweiter Versuch, falls das Backend gerade (neu) startet
    const load = (retry: boolean) =>
      fetch("/api/fixtures")
        .then((r) => r.json())
        .then((f) => {
          setFixtures(f);
          setError(null);
        })
        .catch(() =>
          retry ? setTimeout(() => load(false), 2000) : setError("Backend nicht erreichbar. Läuft `npm run dev:server`?"),
        );
    load(true);
  }, []);

  useEffect(() => {
    if (!model) return setSvg("");
    let cancelled = false;
    layoutModel(model, { measurer: canvasMeasurer, ...(pins ? { previous: pins } : {}) })
      .then(({ geometry, layout }) => {
        if (cancelled) return;
        setSvg(renderSvg(geometry, { title: model.title ?? "e³value-Modell", highlight: highlightIds(model) }));
        setLayout(layout);
        setGeometry(geometry);
      })
      .catch((e) => !cancelled && setError(`Layout fehlgeschlagen: ${e}`));
    return () => {
      cancelled = true;
    };
  }, [model, pins]);

  const validation = useMemo(() => (model ? validateModel(model) : null), [model]);
  const tables = useMemo(() => (model ? buildTables(model) : []), [model]);

  async function loadFixture(id: string, show: boolean) {
    setFixtureId(id);
    if (!id) return;
    const r = await fetch(`/api/fixtures/${id}`).then((x) => x.json());
    setText(r.text);
    setVariant(r.model.variant ?? "");
    if (show) {
      showModel(r.model, "musterloesung");
      setMeta(null);
    }
  }

  async function extract() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/extract", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, ...(variant ? { variant } : {}), effort }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      showModel(data.model, "extraktion");
      setMeta(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header>
        <h1>Fallbeschreibung → e³value-Modell</h1>
        <span>Entwurf zum Bearbeiten · Notation laut Vorlesung</span>
      </header>
      <main>
        <section className="panel">
          <h2>Eingabe</h2>
          <label>Beispiel aus den Übungen</label>
          <select value={fixtureId} onChange={(e) => loadFixture(e.target.value, false)}>
            <option value="">– eigener Text –</option>
            {fixtures
              .filter((f) => f.hasText)
              .map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title}
                  {f.variant ? ` – ${f.variant.slice(0, 40)}` : ""}
                </option>
              ))}
          </select>
          <label>Fallbeschreibung</label>
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Fallbeschreibung hier einfügen …" />
          <label>Teilaufgabe (optional)</label>
          <input value={variant} onChange={(e) => setVariant(e.target.value)} placeholder="z. B. (b) Partnership & Supply-Side Bundling" />
          <label>Modus</label>
          <select value={mode} onChange={(e) => setMode(e.target.value as "chat" | "api")}>
            <option value="chat">Ohne API: über einen Claude.ai-Chat (kostenlos, Kopieren/Einfügen)</option>
            <option value="api">Mit API-Schlüssel (automatisch, kostenpflichtig)</option>
          </select>
          {mode === "api" && (
            <>
              <label>Gründlichkeit (effort)</label>
              <select value={effort} onChange={(e) => setEffort(e.target.value)}>
                <option value="medium">mittel (günstiger)</option>
                <option value="high">hoch (Standard)</option>
                <option value="xhigh">sehr hoch</option>
              </select>
            </>
          )}
          <div className="row">
            {mode === "api" ? (
              <button onClick={extract} disabled={busy || !text.trim()}>
                {busy ? "Modell wird erzeugt … (1–3 Min.)" : "Modell erzeugen"}
              </button>
            ) : (
              <button onClick={makeChatPrompt} disabled={!text.trim()}>
                {copied === "prompt" ? "Prompt kopiert ✓" : "1. Prompt erzeugen und kopieren"}
              </button>
            )}
            {fixtureId && (
              <button className="secondary" onClick={() => loadFixture(fixtureId, true)}>
                Musterlösung zeigen
              </button>
            )}
          </div>
          {mode === "chat" && chatPrompt && (
            <>
              <div className="msg info">
                <b>2.</b> Öffne <a href="https://claude.ai/new" target="_blank" rel="noreferrer">claude.ai</a> in einem neuen Chat, füge den
                Prompt ein (Strg+V) und sende ihn. Ist die Antwort abgeschnitten, schreibe „Weiter“.{" "}
                <button className="secondary" style={{ padding: "2px 8px", fontSize: 12 }} onClick={() => copy("prompt", chatPrompt)}>
                  {copied === "prompt" ? "kopiert ✓" : "Prompt erneut kopieren"}
                </button>
              </div>
              <label>3. Antwort aus dem Chat hier einfügen</label>
              <textarea
                style={{ minHeight: 120 }}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
                placeholder="Die komplette Antwort von Claude (mit dem JSON-Codeblock) …"
              />
              <div className="row">
                <button onClick={checkAnswer} disabled={!answer.trim()}>
                  4. Antwort prüfen und zeichnen
                </button>
              </div>
              {problems.length > 0 && (
                <div className="msg error">
                  Die Prüfung hat {problems.length} Problem{problems.length === 1 ? "" : "e"} gefunden:
                  <ul className="diag">
                    {problems.slice(0, 8).map((p, i) => (
                      <li key={i}>{p}</li>
                    ))}
                  </ul>
                  {repair && (
                    <>
                      Kopiere die Korrektur-Nachricht in <b>denselben</b> Chat und füge die neue Antwort oben ein (höchstens 2–3 Runden).
                      <div className="row">
                        <button className="secondary" onClick={() => copy("repair", repair)}>
                          {copied === "repair" ? "Korrektur kopiert ✓" : "Korrektur-Nachricht kopieren"}
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}
              {model && source === "extraktion" && problems.length === 0 && answer && (
                <div className="msg info">Die Antwort hat die Prüfung bestanden. Diagramm und Tabellen stehen rechts.</div>
              )}
            </>
          )}
          {error && <div className="msg error">{error}</div>}
          {meta && (
            <p className="meta">
              {meta.servedBy} · Prompt {meta.promptVersion} · Reparaturrunden: {meta.repairRounds} · Tokens ein/aus:{" "}
              {meta.usage.inputTokens + meta.usage.cacheReadTokens}/{meta.usage.outputTokens} · Kosten ca. ${meta.usage.costUsd.toFixed(3)}
            </p>
          )}
        </section>

        <section className="right">
          {model && (
            <div className="panel">
              <h2>
                Diagramm
                <span className="tag">{source === "musterloesung" ? "Musterlösung" : "Entwurf aus Extraktion"}</span>
                {model.kind === "edited" && <span className="tag">bearbeitet</span>}
              </h2>
              <p className="muted">Kästen an einer freien Stelle ziehen, um sie zu verschieben (die Linien werden neu verlegt). Beschriftungen, Namen und Linien (mittlere Abschnitte) lassen sich einzeln ziehen.</p>
              <div
                className="diagram"
                ref={diagramRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                dangerouslySetInnerHTML={{ __html: svg }}
              />
              <div className="row">
                <button className="secondary" onClick={undo} disabled={!history.length}>
                  ↶ Rückgängig
                </button>
                <button
                  className="secondary"
                  title="Richtet die Kästen in der Höhe so aus, dass möglichst viele Linien gerade verlaufen"
                  onClick={() => layout && geometry && edit(model, straightenLayout(model, { geometry, layout: basePins(layout) }))}
                  disabled={!layout || !geometry}
                >
                  Angleichen
                </button>
                <button className="secondary" onClick={() => edit(model, undefined)} disabled={!pinnedCount}>
                  Layout zurücksetzen{pinnedCount ? ` (${pinnedCount} verschoben)` : ""}
                </button>
                <button
                  onClick={() =>
                    downloadPdf(svg, model.title ?? "e³value-Modell", `${model.id}.pdf`).catch((e) =>
                      setError(`PDF-Export fehlgeschlagen: ${e instanceof Error ? e.message : e}`),
                    )
                  }
                >
                  PDF herunterladen
                </button>
                <button className="secondary" onClick={() => download(`${model.id}.svg`, svg, "image/svg+xml")}>
                  SVG herunterladen
                </button>
                <button className="secondary" onClick={() => download(`${model.id}.json`, JSON.stringify(model, null, 2), "application/json")}>
                  Modell (JSON) herunterladen
                </button>
              </div>
            </div>
          )}

          {model && validation && (
            <div className="panel">
              <div className="tabs">
                <button className={tab === "pruefung" ? "active" : ""} onClick={() => setTab("pruefung")}>
                  Prüfung ({validation.errors.length} Fehler, {validation.warnings.length} Warnungen)
                </button>
                <button className={tab === "bearbeiten" ? "active" : ""} onClick={() => setTab("bearbeiten")}>
                  Bearbeiten
                </button>
              </div>
              {tab === "bearbeiten" ? (
                <Editor model={model} onChange={(m) => edit(m)} />
              ) : (
              <>
              {validation.diagnostics.length === 0 ? (
                <div className="msg info">Keine Fehler oder Warnungen.</div>
              ) : (
                <ul className="diag">
                  {validation.diagnostics.map((d, i) => (
                    <li key={i} className={`sev-${d.severity}`}>
                      <b>{d.severity === "error" ? "Fehler" : "Warnung"}</b> {d.message} <span className="tag">{d.code}</span>
                    </li>
                  ))}
                </ul>
              )}
              {!!model.reviewFlags?.length && (
                <div className="msg error">Nach den Reparaturrunden noch offen – bitte manuell prüfen: {model.reviewFlags.join(", ")}</div>
              )}
              {!!model.assumptions?.length && (
                <>
                  <h2 style={{ marginTop: 14 }}>Annahmen</h2>
                  <ul className="diag">
                    {model.assumptions.map((a, i) => (
                      <li key={i}>{a.text}</li>
                    ))}
                  </ul>
                </>
              )}
              {!!model.openQuestions?.length && (
                <>
                  <h2 style={{ marginTop: 14 }}>Offene Fragen</h2>
                  <ul className="diag">
                    {model.openQuestions.map((a, i) => (
                      <li key={i}>{a.text}</li>
                    ))}
                  </ul>
                </>
              )}
              </>
              )}
            </div>
          )}

          {model && (
            <div className="panel">
              <h2>Tabellen</h2>
              {tables.map((t) => (
                <div key={t.id}>
                  <b style={{ fontSize: 13 }}>{t.title}</b>
                  <table>
                    <thead>
                      <tr>
                        {t.columns.map((c) => (
                          <th key={c}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {t.rows.map((r, i) => (
                        <tr key={i}>
                          {r.map((c, j) => (
                            <td key={j}>{c}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </section>
      </main>
    </>
  );
}
