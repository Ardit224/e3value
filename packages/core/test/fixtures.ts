import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parseModel, type E3Model } from "../src/schema/model.js";

export const FIXTURE_DIR = join(dirname(fileURLToPath(import.meta.url)), "../../../tests/fixtures");

export function fixtureIds(): string[] {
  return readdirSync(FIXTURE_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && existsSync(join(FIXTURE_DIR, d.name, "expected.json")))
    .map((d) => d.name)
    .sort();
}

export function rawFixture(id: string): unknown {
  return JSON.parse(readFileSync(join(FIXTURE_DIR, id, "expected.json"), "utf8"));
}

export function loadFixture(id: string): E3Model {
  return parseModel(rawFixture(id));
}

export function fixtureText(id: string): string | null {
  const p = join(FIXTURE_DIR, id, "text.txt");
  return existsSync(p) ? readFileSync(p, "utf8") : null;
}
