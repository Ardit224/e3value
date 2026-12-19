import { z } from "zod";

/**
 * Kanonisches semantisches e³value-Modell (Format "fixture-v0", siehe tests/fixtures/README.md).
 * Enthält keine Koordinaten; die liegen in E3Layout.
 */

export const Id = z.string().min(1);

export const SourceSpan = z.strictObject({
  start: z.number().int().nonnegative(),
  end: z.number().int().nonnegative(),
  text: z.string(),
});

/** Herkunft eines Elements aus der Extraktion (optional, bei Musterlösungen meist leer). */
const provenance = {
  sourceSpan: SourceSpan.optional(),
  confidence: z.number().min(0).max(1).optional(),
  note: z.string().optional(),
};

export const ActorKind = z.enum(["actor", "marketSegment", "compositeActor"]);

export const Actor = z.strictObject({
  id: Id,
  name: z.string().min(1),
  kind: ActorKind,
  /** nur bei compositeActor: enthaltene Akteure/Marktsegmente */
  members: z.array(Id).optional(),
  ...provenance,
});

export const ValueActivity = z.strictObject({
  id: Id,
  name: z.string().min(1),
  owner: Id,
  ...provenance,
});

export const ValueObject = z.strictObject({
  id: Id,
  name: z.string().min(1),
  /** z.B. "Geld" bei „Aufpreis [Geld]“ */
  category: z.string().min(1).optional(),
  ...provenance,
});

export const PortDirection = z.enum(["in", "out"]);

export const ValuePort = z.strictObject({
  id: Id,
  direction: PortDirection,
  valueObject: Id,
});

export const Bundling = z.enum(["supply", "customer"]);

export const ValueInterface = z.strictObject({
  id: Id,
  /** Akteur, Marktsegment, Composite Actor oder Wertaktivität */
  owner: Id,
  ports: z.array(ValuePort).min(1),
  /** ausdrücklich genannte Bündelungsabsicht; die Struktur wird zusätzlich abgeleitet */
  bundling: Bundling.optional(),
  ...provenance,
});

/** Verbindet einen Port einer äußeren Schnittstelle (Akteur/Composite) mit einem inneren Port (Aktivität/Mitglied). */
export const PortLink = z.strictObject({
  outer: Id,
  inner: Id,
});

export const ValueExchange = z.strictObject({
  id: Id,
  from: Id,
  to: Id,
  valueObject: Id,
  ...provenance,
});

export const ScenarioNodeType = z.enum(["start", "stop", "and", "or"]);

export const ScenarioNode = z.strictObject({
  id: Id,
  type: ScenarioNodeType,
  /** Wertaktivität, in der der Knoten liegt */
  owner: Id,
  /** auf der Folie ohne Symbol gezeichnet (NOTATION.md D1) */
  implicit: z.boolean().optional(),
  ...provenance,
});

export const ScenarioEdge = z.strictObject({
  /** Szenarioknoten- oder Schnittstellen-ID */
  from: Id,
  to: Id,
  note: z.string().optional(),
});

export const Scenario = z.strictObject({
  nodes: z.array(ScenarioNode),
  edges: z.array(ScenarioEdge),
});

export const Remark = z.strictObject({
  text: z.string().min(1),
  elementIds: z.array(Id).default([]),
});

export const Interpretation = z.strictObject({
  element: z.string(),
  note: z.string(),
});

export const ModelSource = z.strictObject({
  file: z.string(),
  textPages: z.array(z.number().int()),
  solutionPages: z.array(z.number().int()),
  task: z.string().optional(),
});

export const E3Model = z.strictObject({
  id: Id,
  formatVersion: z.literal("fixture-v0").default("fixture-v0"),
  title: z.string().optional(),
  kind: z.enum(["solution", "diagram-only", "negative-example", "extracted", "edited"]).optional(),
  source: ModelSource.optional(),
  variant: z.string().optional(),
  actors: z.array(Actor),
  activities: z.array(ValueActivity),
  valueObjects: z.array(ValueObject),
  interfaces: z.array(ValueInterface),
  portLinks: z.array(PortLink).default([]),
  exchanges: z.array(ValueExchange),
  scenario: Scenario.nullable().default(null),
  /** Interpretationen beim Erfassen der Musterlösung */
  interpretations: z.array(Interpretation).optional(),
  /** Interpretationsentscheidungen der Extraktion */
  assumptions: z.array(Remark).optional(),
  /** ungeklärte Punkte */
  openQuestions: z.array(Remark).optional(),
  /** hervorgehobene Elemente (z. B. „neu durch Änderung“): Akteure, Aktivitäten, Wertobjekte, Austausche, Szenarioknoten */
  highlights: z.array(Id).optional(),
  /** vom Repair-Loop gesetzt, z.B. "unresolved:PATH_CYCLE" */
  reviewFlags: z.array(z.string()).optional(),
});

export type E3Model = z.infer<typeof E3Model>;
export type Actor = z.infer<typeof Actor>;
export type ValueActivity = z.infer<typeof ValueActivity>;
export type ValueObject = z.infer<typeof ValueObject>;
export type ValuePort = z.infer<typeof ValuePort>;
export type ValueInterface = z.infer<typeof ValueInterface>;
export type PortLink = z.infer<typeof PortLink>;
export type ValueExchange = z.infer<typeof ValueExchange>;
export type ScenarioNode = z.infer<typeof ScenarioNode>;
export type ScenarioEdge = z.infer<typeof ScenarioEdge>;
export type Scenario = z.infer<typeof Scenario>;

/** Parst unbekannte Daten; wirft bei Schemafehlern. */
export function parseModel(data: unknown): E3Model {
  return E3Model.parse(data);
}

export function safeParseModel(data: unknown) {
  return E3Model.safeParse(data);
}
