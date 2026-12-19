import assert from "node:assert/strict";
import { afterEach, test } from "node:test";

import { borrarPreferencias, guardarPreferencia, leerPreferencia } from "../docs/js/preferencias.js";

afterEach(() => {
  delete globalThis.localStorage;
});

function almacenamiento(inicial = {}) {
  const valores = new Map(Object.entries(inicial));
  return {
    valores,
    get length() {
      return valores.size;
    },
    key: (indice) => [...valores.keys()][indice] ?? null,
    getItem: (clave) => valores.get(clave) ?? null,
    setItem: (clave, valor) => valores.set(clave, String(valor)),
    removeItem: (clave) => valores.delete(clave),
  };
}

test("guarda y lee como JSON, con el prefijo de Changuito", () => {
  globalThis.localStorage = almacenamiento();
  assert.equal(leerPreferencia("tema", "claro"), "claro");
  guardarPreferencia("tema", "oscuro");
  guardarPreferencia("cerradas", ["c1"]);
  assert.equal(localStorage.valores.get("changuito:tema"), '"oscuro"');
  assert.equal(leerPreferencia("tema", "claro"), "oscuro");
  assert.deepEqual(leerPreferencia("cerradas", []), ["c1"]);
  guardarPreferencia("tema", undefined);
  assert.equal(leerPreferencia("tema", "claro"), "claro");
});

test("un valor dañado o un navegador sin almacenamiento no rompen nada", () => {
  globalThis.localStorage = almacenamiento({ "changuito:filtro": "{no es json" });
  assert.equal(leerPreferencia("filtro", "todo"), "todo");
  delete globalThis.localStorage;
  assert.equal(leerPreferencia("filtro", "todo"), "todo");
  assert.doesNotThrow(() => guardarPreferencia("filtro", "faltan"));
  assert.doesNotThrow(() => borrarPreferencias("copia:"));
});

test("borrarPreferencias borra solo las de ese prefijo (al salir)", () => {
  globalThis.localStorage = almacenamiento({
    "changuito:copia:l-1": "{}",
    "changuito:copia:precios": "{}",
    "changuito:tema": '"oscuro"',
    "otra-app:copia:x": "{}",
  });
  borrarPreferencias("copia:");
  assert.deepEqual([...localStorage.valores.keys()], ["changuito:tema", "otra-app:copia:x"]);
});
