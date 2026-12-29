import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";

import { construir } from "../herramientas/construir.mjs";

const carpeta = mkdtempSync(join(tmpdir(), "changuito-"));
const leer = (nombre) => readFileSync(join(carpeta, nombre), "utf8");
const version = () => leer("index.html").match(/<html data-version="[\d.]+-(\w+)"/)[1];
let archivos;

before(async () => {
  archivos = await construir(carpeta);
});
after(() => rmSync(carpeta, { recursive: true }));

test("la página construida solo usa archivos que están", () => {
  const html = leer("index.html");
  const propios = [...html.matchAll(/(?:href|src)="([^"#:]+)"/g)].map((m) => m[1]);
  assert.ok(propios.some((ruta) => /^app-\w{8}\.js$/.test(ruta)), propios.join());
  const letras = [...leer(archivos.find((a) => a.endsWith(".css"))).matchAll(/url\(([^)]+)\)/g)];
  assert.equal(letras.length, 3);
  const { icons } = JSON.parse(leer("changuito.webmanifest"));
  for (const ruta of [...propios, ...letras.map((m) => m[1].replace(/^"?(?:\.\/)?|"$/g, "")), ...icons.map((i) => i.src)]) {
    assert.ok(existsSync(join(carpeta, ruta)), `falta ${ruta}`);
    assert.ok(archivos.includes(ruta), `${ruta} no se guarda en el dispositivo`);
  }
});

test("los programas propios están y se guardan en el dispositivo", () => {
  const permitidos = readFileSync(new URL("../docs/js/confiable.js", import.meta.url), "utf8").match(/new Set\(\[(.+)\]\)/)[1];
  for (const programa of JSON.parse(`[${permitidos}]`)) assert.ok(archivos.includes(programa), `falta ${programa}`);
  assert.match(leer("LICENCIAS/hash-wasm.txt"), /MIT/);
});

test("sw.js guarda la página, pero no quién puede entrar", () => {
  const sw = leer("sw.js");
  assert.ok(sw.includes('"argon2.js"'));
  assert.ok(sw.includes(version()));
  assert.ok(sw.includes('"index.html"'));
  assert.ok(!sw.includes("acceso.json"));
  assert.ok(existsSync(join(carpeta, "acceso.json")), "se publica igual");
});

test("la versión depende solo del contenido", async () => {
  const antes = version();
  await construir(carpeta);
  assert.equal(version(), antes);
});
