import type { ScenarioNode } from "../schema/model.js";

/** Berechnete Zeichengeometrie (absolute Koordinaten). Entsteht deterministisch aus Modell + E3Layout. */
export type Side = "N" | "E" | "S" | "W";
export interface Point {
  x: number;
  y: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextBlock {
  lines: string[];
  /** Ankerpunkt der ersten Zeile (Grundlinie) */
  x: number;
  y: number;
  size: number;
  lineHeight: number;
  bold: boolean;
  anchor: "start" | "middle";
  /** voller Text, falls gekürzt (für Tooltip) */
  full?: string;
}

export type BoxKind = "actor" | "marketSegment" | "compositeActor" | "activity";

export interface BoxGeom extends Rect {
  id: string;
  kind: BoxKind;
  label: TextBlock;
  /** nur Marktsegment: Seite der hinteren Rechtecke – abgewandt von den Austauschen (Ü05 S. 20) */
  stack?: "left" | "right";
}

export interface OvalGeom extends Rect {
  id: string;
  owner: string;
  side: Side;
  /** Verbindungspunkt für Abhängigkeitspfade */
  dot?: Point;
}

export interface PortGeom {
  id: string;
  ifaceId: string;
  x: number;
  y: number;
  /** Richtung der Dreiecksspitze */
  pointing: Side;
}

export interface LineGeom {
  id: string;
  points: Point[];
  /** Endpunkte (Element-IDs), z.B. bei Pfadkanten */
  from?: string;
  to?: string;
}

export interface ExchangeGeom extends LineGeom {
  label: TextBlock;
}

export interface ScenarioNodeGeom {
  id: string;
  type: ScenarioNode["type"];
  x: number;
  y: number;
  /** Operatoren: Wurzelpunkt (eine Seite) */
  root: Point;
  /** Operatoren: Verbindungspunkte der anderen Seite */
  leaves: Point[];
  /** Operatoren: Fork (1 → n) oder Join (n → 1) */
  join: boolean;
  /** Operatoren: Flussrichtung */
  flow: "E" | "W";
}

export interface Geometry {
  /** Umgebendes Rechteck aller Elemente (für viewBox) */
  bounds: Rect;
  boxes: BoxGeom[];
  ovals: OvalGeom[];
  ports: PortGeom[];
  portLinks: LineGeom[];
  exchanges: ExchangeGeom[];
  scenarioNodes: ScenarioNodeGeom[];
  scenarioEdges: LineGeom[];
}
