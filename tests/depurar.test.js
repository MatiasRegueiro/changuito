import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { almacenamiento } from "./memoria.js";

const consola = console.debug;
afterEach(() => {
  console.debug = consola;
  delete globalThis.localStorage;
  delete globalThis.location;
});

async function cargar(nombre) {
  const escritos = [];
  console.debug = (...partes) => escritos.push(partes);
  // Cada import con otra dirección es un módulo nuevo (lee la preferencia de nuevo).
  const { depurar } = await import(`../docs/js/depurar.js?${nombre}`);
  depurar("hola", 1);
  return escritos;
}

test("sin el modo de depuración no escribe nada", async () => {
  assert.deepEqual(await cargar("apagado"), []);
});

test("con #depurar en la dirección se prende y queda guardado", async () => {
  globalThis.localStorage = almacenamiento();
  globalThis.location = { hash: "#depurar" };
  assert.deepEqual(await cargar("con-hash"), [["[Changuito]", "hola", 1]]);
  assert.equal(globalThis.localStorage.valores.get("changuito:depurar"), "1");
});

test("prendido de antes (sin #depurar)", async () => {
  globalThis.localStorage = almacenamiento({ "changuito:depurar": "1" });
  globalThis.location = { hash: "" };
  assert.equal((await cargar("guardado")).length, 1);
});

test("si el navegador no deja guardar, queda apagado", async () => {
  globalThis.localStorage = { getItem() { throw new Error("bloqueado"); }, setItem() { throw new Error("bloqueado"); } };
  globalThis.location = { hash: "#depurar" };
  assert.deepEqual(await cargar("bloqueado"), []);
});
