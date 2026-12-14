/** Rendert alle Fixtures als SVG plus eine HTML-Übersicht. Aufruf: npm run render [-- <zielordner>] */
import { mkdirSync, writeFileSync, readdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseModel, layoutModel, renderSvg } from "@e3/core";

const outDir = process.argv[2] ?? "render-out";
const fx = "tests/fixtures";
mkdirSync(outDir, { recursive: true });
const ids = readdirSync(fx).filter((d) => existsSync(join(fx, d, "expected.json"))).sort();
const only = process.argv[3]?.split(",");
let html = `<!doctype html><meta charset="utf-8"><title>Fixtures</title><style>body{font-family:Arial;margin:20px}h2{margin-top:40px}img{border:1px solid #ccc;max-width:100%}</style>`;
for (const id of ids) {
  if (only && !only.includes(id)) continue;
  const model = parseModel(JSON.parse(readFileSync(join(fx, id, "expected.json"), "utf8")));
  try {
    const { geometry } = await layoutModel(model);
    writeFileSync(join(outDir, `${id}.svg`), renderSvg(geometry, { title: model.title ?? id }));
    html += `<h2>${id}</h2><img src="${id}.svg">`;
  } catch (e) {
    html += `<h2>${id}</h2><pre>${String((e as Error).stack)}</pre>`;
    console.error(id, e);
  }
}
writeFileSync(join(outDir, "index.html"), html);
writeFileSync(
  join(outDir, "v.html"),
  `<!doctype html><meta charset="utf-8"><style>body{margin:0}img{width:100vw;height:100vh;object-fit:contain}</style><img id="i"><script>i.src=new URLSearchParams(location.search).get("f")+".svg?"+Date.now()</script>`,
);
console.log(`geschrieben: ${outDir}`);
