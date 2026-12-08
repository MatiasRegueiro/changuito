import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

const SITIO = new URL("../docs/", import.meta.url);

test("index.html precarga todos los módulos", () => {
  const html = readFileSync(new URL("index.html", SITIO), "utf8");
  const precargados = new Set([...html.matchAll(/<link rel="modulepreload" href="([^"]+)">/g)].map((m) => m[1]));
  const modulos = readdirSync(new URL("js/", SITIO), { recursive: true })
    .filter((archivo) => archivo.endsWith(".js") && !["inicio.js", "app.js"].includes(archivo))
    .map((archivo) => `js/${archivo.replaceAll("\\", "/")}`);
  assert.deepEqual([...precargados].sort(), modulos.sort());
});
