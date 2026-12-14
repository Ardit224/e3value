import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { parseModel } from "@e3/core";
import { buildChatPrompt, checkChatAnswer, extractModel, ExtractionError, DEFAULT_MODEL, PROMPT_VERSION, type Effort } from "./extract.js";

// Optionale apps/server/.env (ANTHROPIC_API_KEY=…). Nie im Browser, nie im Repository.
const envFile = join(dirname(fileURLToPath(import.meta.url)), "../.env");
if (existsSync(envFile)) process.loadEnvFile(envFile);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const FIX = join(ROOT, "tests/fixtures");
const app = new Hono();

app.get("/api/health", (c) =>
  c.json({ ok: true, model: DEFAULT_MODEL, promptVersion: PROMPT_VERSION, apiKey: !!process.env.ANTHROPIC_API_KEY }),
);

/** Beispiele aus den Musterlösungen (für die Oberfläche: Text laden, Musterlösung anzeigen). */
app.get("/api/fixtures", (c) => {
  const list = readdirSync(FIX)
    .filter((d) => existsSync(join(FIX, d, "expected.json")))
    .map((id) => {
      const m = JSON.parse(readFileSync(join(FIX, id, "expected.json"), "utf8"));
      return { id, title: m.title ?? id, variant: m.variant ?? null, hasText: existsSync(join(FIX, id, "text.txt")) };
    });
  return c.json(list);
});
app.get("/api/fixtures/:id", (c) => {
  const id = c.req.param("id");
  if (!/^[a-z0-9_]+$/.test(id) || !existsSync(join(FIX, id, "expected.json"))) return c.json({ error: "unbekannt" }, 404);
  const model = parseModel(JSON.parse(readFileSync(join(FIX, id, "expected.json"), "utf8")));
  const tp = join(FIX, id, "text.txt");
  return c.json({ model, text: existsSync(tp) ? readFileSync(tp, "utf8") : "" });
});

app.post("/api/extract", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { text?: string; variant?: string; effort?: Effort } | null;
  const text = body?.text?.trim();
  if (!text) return c.json({ error: "Bitte eine Fallbeschreibung eingeben." }, 400);
  if (text.length > 20000) return c.json({ error: "Text zu lang (max. 20 000 Zeichen)." }, 400);
  try {
    const r = await extractModel(text, {
      ...(body?.variant ? { variant: body.variant } : {}),
      ...(body?.effort ? { effort: body.effort } : {}),
      log: (m) => console.log(m),
    });
    return c.json(r);
  } catch (e) {
    if (e instanceof ExtractionError) return c.json({ error: e.message, usage: e.usage }, 502);
    const msg = e instanceof Error ? e.message : String(e);
    console.error(e);
    const auth = /api[_ ]?key|auth|credential|401/i.test(msg);
    return c.json(
      {
        error: auth
          ? "Keine gültigen API-Zugangsdaten im Backend. Bitte `ant auth login` ausführen oder ANTHROPIC_API_KEY in apps/server/.env setzen."
          : `Fehler bei der Extraktion: ${msg}`,
      },
      auth ? 401 : 500,
    );
  }
});

// Kopier-Modus: kein API-Schlüssel nötig
app.post("/api/chat/prompt", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { text?: string; variant?: string } | null;
  const text = body?.text?.trim();
  if (!text) return c.json({ error: "Bitte eine Fallbeschreibung eingeben." }, 400);
  return c.json({ prompt: buildChatPrompt(text, body?.variant || undefined), promptVersion: PROMPT_VERSION });
});
app.post("/api/chat/check", async (c) => {
  const body = (await c.req.json().catch(() => null)) as { text?: string; answer?: string } | null;
  if (!body?.answer?.trim()) return c.json({ error: "Bitte die Antwort aus dem Chat einfügen." }, 400);
  return c.json(checkChatAnswer(body.answer, body.text ?? ""));
});

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
console.log(`e³value-Backend läuft auf http://127.0.0.1:${port} (Modell ${DEFAULT_MODEL}, Prompt ${PROMPT_VERSION})`);
