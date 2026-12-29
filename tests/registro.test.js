import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";

import { anotar, enConsola, informe, ponerEnConsola } from "../docs/js/registro.js";
import { TOKEN } from "./ayudas.js";
import { almacenamiento } from "./memoria.js";

const consola = console.debug;
let escrito;

beforeEach(() => {
  globalThis.localStorage = almacenamiento();
  globalThis.window = { innerWidth: 390, innerHeight: 844, devicePixelRatio: 3 };
  globalThis.document = { documentElement: { dataset: { version: "9.9.9-abc" } } };
  escrito = [];
  console.debug = (...partes) => escrito.push(partes);
});

afterEach(() => {
  console.debug = consola;
  for (const nombre of ["localStorage", "window", "document", "location"]) delete globalThis[nombre];
});

test("el informe dice la versión, el dispositivo, el estado y lo que pasó", () => {
  anotar("GET lista: 304 en 120 ms");
  const renglones = informe(["Lista: 3 pestañas"]).split("\n");
  assert.match(renglones[0], /^Changuito 9\.9\.9-abc, /);
  assert.match(renglones[2], /^Pantalla de 390 × 844 \(3x\), /);
  assert.equal(renglones[3], "Lista: 3 pestañas");
  assert.match(renglones.at(-1), /^\d{2}:\d{2}:\d{2} GET lista: 304 en 120 ms$/);
});

test("no queda nada privado", () => {
  anotar(`Falló con ${TOKEN}: «Ibuprofeno 400 mg» ya está, ver https://www.farmacity.com/ibuprofeno/p`);
  const ultimo = informe([]).split("\n").at(-1);
  assert.match(ultimo, /Falló con \[token\]: «…» ya está, ver \[link\]$/);
});

test("quedan los últimos 200", () => {
  for (let n = 0; n < 250; n += 1) anotar(`evento ${n}`);
  const eventos = informe([]).split("\n").filter((renglon) => renglon.includes("evento "));
  assert.equal(eventos.length, 200);
  assert.match(eventos[0], /evento 50$/);
});

test("el detalle va a la consola solo si se prende", async () => {
  anotar("Cambio: estado", { nombre: "Leche" });
  assert.deepEqual(escrito, []);
  ponerEnConsola(true);
  anotar("Cambio: estado", { nombre: "Leche" });
  assert.deepEqual(escrito, [["[Changuito]", "Cambio: estado", { nombre: "Leche" }]]);
  assert.ok(!informe([]).includes("Leche"));
  ponerEnConsola(false);
  assert.equal(enConsola(), false);
  // Con «#depurar» en la dirección también se prende.
  globalThis.location = { hash: "#depurar" };
  await import("../docs/js/registro.js?con-hash");
  assert.equal(enConsola(), true);
});
