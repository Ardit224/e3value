import { z } from "zod";
import { Id } from "./model.js";

/**
 * Layout-Ebene, strikt getrennt von der Semantik. Schlüssel sind semantische IDs.
 * Verschieben ändert nur diese Daten; pinned=true bleibt beim Neu-Layout erhalten.
 */
export const LayoutPoint = z.strictObject({ x: z.number(), y: z.number() });

export const NodeLayout = z.strictObject({
  x: z.number(),
  y: z.number(),
  w: z.number().nonnegative(),
  h: z.number().nonnegative(),
  pinned: z.boolean().default(false),
});

export const LayoutSide = z.enum(["N", "E", "S", "W"]);

export const InterfaceLayout = z.strictObject({
  side: LayoutSide,
  /** Reihenfolge entlang der Seite */
  order: z.number().int().nonnegative().default(0),
  pinned: z.boolean().default(false),
});

/** manuell verschobener Linienabschnitt: Abschnitt seg (0 = am Start-Port) um d quer zu seiner Richtung versetzt */
export const SegmentOffset = z.strictObject({ seg: z.number().int().nonnegative(), d: z.number() });

export const EdgeLayout = z.strictObject({
  bendPoints: z.array(LayoutPoint).default([]),
  /** Versätze gelten nur, solange die berechnete Linie dieselbe Punktzahl n hat (sonst verworfen) */
  offsets: z.array(SegmentOffset).optional(),
  n: z.number().int().optional(),
});

/** manuell verschobene Beschriftung: Versatz zur berechneten Position (bleibt beim Neu-Layout erhalten) */
export const LabelOffset = z.strictObject({ dx: z.number(), dy: z.number() });

export const E3Layout = z.strictObject({
  modelId: Id.optional(),
  nodes: z.record(Id, NodeLayout).default({}),
  interfaces: z.record(Id, InterfaceLayout).default({}),
  edges: z.record(Id, EdgeLayout).default({}),
  /** Schlüssel: Kasten-ID (Name von Akteur/Aktivität) oder Austausch-ID (Linienbeschriftung) */
  labels: z.record(Id, LabelOffset).optional(),
});

export type E3Layout = z.infer<typeof E3Layout>;
export type NodeLayout = z.infer<typeof NodeLayout>;
export type InterfaceLayout = z.infer<typeof InterfaceLayout>;
