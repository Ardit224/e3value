import { z } from "zod";

/**
 * Ausgabeformat des LLM (Stufe 1 der Pipeline). Rein semantisch: keine Ports, keine Koordinaten.
 * Ein „Angebot“ (offer) ist ein reziproker Wertaustausch zwischen zwei Seiten; daraus baut der
 * deterministische Normalisierer Schnittstellen, Ports, portLinks und Austausche (ARCHITEKTUR.md §4).
 *
 * Einschränkungen für Structured Outputs: nur strictObject, keine min/max, keine Rekursion.
 */

const Quote = z
  .string()
  .describe("Wörtliches, kurzes Zitat aus der Fallbeschreibung, das dieses Element belegt (leer, wenn nur erschlossen).");
const Confidence = z.number().describe("Sicherheit 0 bis 1");

export const XActor = z.strictObject({
  id: z.string().describe("Kurze ID, z.B. a_kunden"),
  name: z.string().describe("Name wie im Text, Singular/Plural wie dort"),
  kind: z.enum(["actor", "marketSegment", "compositeActor"]),
  members: z.array(z.string()).describe("Nur bei compositeActor: IDs der Mitglieder, sonst leer"),
  quote: Quote,
  confidence: Confidence,
});

export const XActivity = z.strictObject({
  id: z.string().describe("Kurze ID, z.B. va_backen"),
  name: z.string().describe("Verb im Infinitiv bzw. kurze Verbphrase, z.B. „Brot backen“"),
  actor: z.string().describe("ID des ausführenden Akteurs/Marktsegments (nie ein Composite Actor)"),
  quote: Quote,
  confidence: Confidence,
});

export const XValueObject = z.strictObject({
  id: z.string().describe("Kurze ID, z.B. vo_geld"),
  name: z.string(),
  category: z.string().nullable().describe("Kategorie in eckigen Klammern, nur wenn sinnvoll/genannt, sonst null"),
});

export const XSide = z.strictObject({
  actor: z.string().describe("Akteur/Marktsegment auf dieser Seite (bei Partnerschaften das Mitglied)"),
  activity: z.string().nullable().describe("Wertaktivität dieses Akteurs, in der der Austausch stattfindet; null nur, wenn der Akteur keine Aktivität hat"),
});

export const XFlow = z.strictObject({
  valueObject: z.string(),
  from: z.enum(["a", "b"]).describe("Welche Seite gibt das Wertobjekt ab"),
});

export const XOffer = z.strictObject({
  id: z.string().describe("Kurze ID, z.B. o1"),
  a: XSide,
  b: XSide,
  flows: z.array(XFlow).describe("Alle Wertobjekte dieses reziproken Austauschs; jede Seite gibt mindestens eines ab"),
  quote: Quote,
  confidence: Confidence,
});

export const XBundle = z.strictObject({
  actor: z.string().describe("Akteur, der bündelt (bei Partnerschaft: der Composite Actor)"),
  offers: z.array(z.string()).describe("Angebote, die auf der Seite dieses Akteurs eine gemeinsame Schnittstelle haben"),
  kind: z.enum(["supply", "customer"]),
});

export const XScenarioNode = z.strictObject({
  id: z.string().describe("z.B. s1"),
  type: z.enum(["start", "stop", "and", "or"]),
  activity: z.string().describe("Wertaktivität, in der der Knoten liegt"),
});

export const XScenarioEdge = z.strictObject({
  from: z.string().describe("Szenarioknoten-ID oder Angebotsseite im Format <offerId>:a bzw. <offerId>:b"),
  to: z.string(),
});

export const XRemark = z.strictObject({
  text: z.string(),
  elementIds: z.array(z.string()),
});

export const Extraction = z.strictObject({
  actors: z.array(XActor),
  activities: z.array(XActivity),
  valueObjects: z.array(XValueObject),
  offers: z.array(XOffer),
  bundles: z.array(XBundle),
  scenario: z
    .strictObject({ nodes: z.array(XScenarioNode), edges: z.array(XScenarioEdge) })
    .nullable()
    .describe("Wertszenario; null nur, wenn der Text keinerlei Auslöser/Ablauf erkennen lässt"),
  assumptions: z.array(XRemark).describe("Interpretationsentscheidungen, die nicht wörtlich im Text stehen"),
  openQuestions: z.array(XRemark).describe("Unklare Punkte, die ein Mensch klären sollte"),
});

export type Extraction = z.infer<typeof Extraction>;
export type XOffer = z.infer<typeof XOffer>;
export type XSide = z.infer<typeof XSide>;

/** JSON-Schema für die API (Structured Outputs). */
export function extractionJsonSchema(): Record<string, unknown> {
  const s = z.toJSONSchema(Extraction, { target: "draft-2020-12" }) as Record<string, unknown>;
  delete s["$schema"];
  return s;
}
