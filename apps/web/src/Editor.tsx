import { removeElement, renameElement, setActorKind, toggleHighlight, type E3Model } from "@e3/core";

/** Häkchen „neu“: markiert das Element im Diagramm farbig (z. B. „neu durch Änderung“). */
function Neu({ on, onClick }: { on: boolean; onClick: () => void }) {
  return (
    <label className="neu" title="Im Diagramm farbig als neu markieren">
      <input type="checkbox" checked={on} onChange={onClick} /> neu
    </label>
  );
}

/** Name-Feld, das erst beim Verlassen oder mit Enter übernimmt (sonst würde jede Taste neu layouten). */
function NameInput({ value, onCommit }: { value: string; onCommit: (v: string) => void }) {
  return (
    <input
      key={value}
      defaultValue={value}
      onBlur={(e) => e.target.value.trim() && e.target.value !== value && onCommit(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          (e.target as HTMLInputElement).value = value;
          (e.target as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function Del({ onClick, what }: { onClick: () => void; what: string }) {
  return (
    <button className="del" title={`${what} löschen`} aria-label={`${what} löschen`} onClick={onClick}>
      ✕
    </button>
  );
}

const KIND_LABEL = { actor: "Akteur", marketSegment: "Marktsegment", compositeActor: "Composite Actor" } as const;

export function Editor({ model, onChange }: { model: E3Model; onChange: (m: E3Model) => void }) {
  const name = (id: string) =>
    model.actors.find((a) => a.id === id)?.name ?? model.activities.find((a) => a.id === id)?.name ?? id;
  const portOwner = new Map<string, string>();
  for (const i of model.interfaces) for (const p of i.ports) portOwner.set(p.id, i.owner);
  const voName = (id: string) => model.valueObjects.find((v) => v.id === id)?.name ?? id;

  return (
    <div className="editor">
      <h3>Akteure und Marktsegmente</h3>
      <table>
        <tbody>
          {model.actors.map((a) => (
            <tr key={a.id}>
              <td>
                <NameInput value={a.name} onCommit={(v) => onChange(renameElement(model, a.id, v))} />
              </td>
              <td style={{ width: 150 }}>
                {a.kind === "compositeActor" ? (
                  KIND_LABEL.compositeActor
                ) : (
                  <select value={a.kind} onChange={(e) => onChange(setActorKind(model, a.id, e.target.value as "actor" | "marketSegment"))}>
                    <option value="actor">Akteur</option>
                    <option value="marketSegment">Marktsegment</option>
                  </select>
                )}
              </td>
              <td className="x">
                <Neu on={!!model.highlights?.includes(a.id)} onClick={() => onChange(toggleHighlight(model, a.id))} />
              </td>
              <td className="x">
                <Del what={a.name} onClick={() => onChange(removeElement(model, a.id))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Wertaktivitäten</h3>
      <table>
        <tbody>
          {model.activities.map((a) => (
            <tr key={a.id}>
              <td>
                <NameInput value={a.name} onCommit={(v) => onChange(renameElement(model, a.id, v))} />
              </td>
              <td className="muted" style={{ width: 150 }}>
                bei {name(a.owner)}
              </td>
              <td className="x">
                <Neu on={!!model.highlights?.includes(a.id)} onClick={() => onChange(toggleHighlight(model, a.id))} />
              </td>
              <td className="x">
                <Del what={a.name} onClick={() => onChange(removeElement(model, a.id))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Wertobjekte</h3>
      <table>
        <tbody>
          {model.valueObjects.map((v) => (
            <tr key={v.id}>
              <td>
                <NameInput value={v.name} onCommit={(x) => onChange(renameElement(model, v.id, x))} />
              </td>
              <td className="muted" style={{ width: 150 }}>
                {model.exchanges.filter((e) => e.valueObject === v.id).length}× ausgetauscht
              </td>
              <td className="x">
                <Neu on={!!model.highlights?.includes(v.id)} onClick={() => onChange(toggleHighlight(model, v.id))} />
              </td>
              <td className="x">
                <Del what={v.name} onClick={() => onChange(removeElement(model, v.id))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Wertaustausche</h3>
      <table>
        <tbody>
          {model.exchanges.map((e) => (
            <tr key={e.id}>
              <td>
                {name(portOwner.get(e.from) ?? "")} → {name(portOwner.get(e.to) ?? "")}
              </td>
              <td style={{ width: 150 }}>{voName(e.valueObject)}</td>
              <td className="x">
                <Neu on={!!model.highlights?.includes(e.id)} onClick={() => onChange(toggleHighlight(model, e.id))} />
              </td>
              <td className="x">
                <Del what={`Austausch ${voName(e.valueObject)}`} onClick={() => onChange(removeElement(model, e.id))} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        Löschen entfernt auch alles, was davon abhängt (z. B. beim Akteur seine Aktivitäten, Schnittstellen und die Gegenseite
        der Austausche). Die Prüfung läuft danach automatisch neu. „neu“ markiert ein Element im Diagramm blau (ein
        markiertes Wertobjekt färbt alle seine Austausche).
      </p>
    </div>
  );
}
