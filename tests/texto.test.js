import assert from "node:assert/strict";
import { test } from "node:test";

import {
  compararTextos,
  esDeHoy,
  formatearFecha,
  formatearFechaCon,
  formatearPorMedida,
  formatearPrecio,
  formatearTamanio,
  leerCantidad,
  limpiar,
  plural,
  sinTildes,
  validarTexto,
} from "../docs/js/texto.js";

test("limpiar unifica espacios y forma Unicode", () => {
  assert.equal(limpiar("  Arroz \t  largo\n fino "), "Arroz largo fino");
  assert.equal(limpiar("Azúcar"), "Azúcar");
  assert.equal(limpiar(null), "");
  assert.equal(limpiar("\u200BLeche\u00AD \u202Eentera\uFEFF"), "Leche entera", "sin lo que no se ve");
  assert.equal(limpiar("Pan \u{1F468}\u200D\u{1F467}"), "Pan \u{1F468}\u200D\u{1F467}", "un emoji compuesto");
});

test("validarTexto rechaza vacíos, largos y caracteres de control", () => {
  assert.equal(validarTexto(" Yerba ", { campo: "el nombre", largo: 10 }), "Yerba");
  assert.throws(() => validarTexto("  ", { campo: "el nombre", largo: 10 }), /Completá el nombre/);
  assert.throws(() => validarTexto("x".repeat(11), { campo: "el nombre", largo: 10 }), /hasta 10/);
  assert.throws(() => validarTexto("a\u0000b", { campo: "el nombre", largo: 10 }), /no permitidos/);
  assert.equal(validarTexto("", { campo: "la marca", largo: 10, obligatorio: false }), "");
});

test("orden alfabético en español", () => {
  const palabras = ["Ñoquis", "Nuez", "azúcar", "Arroz", "Óleo", "Oliva", "pan 10", "pan 2"];
  assert.deepEqual(palabras.sort(compararTextos), [
    "Arroz", "azúcar", "Nuez", "Ñoquis", "Óleo", "Oliva", "pan 2", "pan 10",
  ]);
  assert.equal(sinTildes("ÁRBOL Ñandú"), "arbol nandu");
});

test("formatos de precio, tamaño y cantidad", () => {
  assert.equal(formatearPrecio(2980).replace(/\s/g, " "), "$ 2.980");
  assert.equal(formatearPrecio(1986.67).replace(/\s/g, " "), "$ 1.986,67");
  assert.equal(formatearTamanio(1.5, "L"), "1,5 L");
  assert.equal(formatearTamanio(null, "L"), "");
  assert.equal(leerCantidad("1,5"), 1.5);
  assert.equal(leerCantidad(" "), null);
  assert.throws(() => leerCantidad("medio"), /número/);
  assert.throws(() => leerCantidad("0"), /mayor que cero/);
  assert.equal(plural(1, "producto"), "1 producto");
  assert.equal(plural(3, "falta", "faltan"), "3 faltan");
});

test("fechas relativas", () => {
  const ahora = new Date(2026, 11, 2, 18, 0);
  assert.match(formatearFecha(new Date(2026, 11, 2, 10, 32).toISOString(), ahora), /^hoy a las 10:32/);
  assert.match(formatearFecha(new Date(2026, 11, 1, 9, 5).toISOString(), ahora), /^ayer a las 09:05/);
  assert.equal(formatearFecha(new Date(2026, 10, 28).toISOString(), ahora), "el 28/11");
  assert.equal(formatearFecha(new Date(2025, 10, 28).toISOString(), ahora), "el 28/11/2025");
  assert.equal(formatearFecha("no es fecha", ahora), "");
  // Para "Precios …".
  assert.match(formatearFechaCon(new Date(2026, 11, 2, 10, 32).toISOString(), ahora), /^de hoy a las 10:32/);
  assert.match(formatearFechaCon(new Date(2026, 11, 1, 9, 5).toISOString(), ahora), /^de ayer a las 09:05/);
  assert.equal(formatearFechaCon(new Date(2026, 10, 28).toISOString(), ahora), "del 28/11");
  assert.equal(formatearFechaCon("no es fecha", ahora), "");
  assert.ok(esDeHoy(new Date(2026, 11, 2, 0, 1).toISOString(), ahora));
  assert.ok(!esDeHoy(new Date(2026, 11, 1, 23, 59).toISOString(), ahora));
  assert.ok(!esDeHoy("", ahora));
});

test("precio por kilo, litro o unidad", () => {
  assert.match(formatearPorMedida({ valor: 1450.4, medida: "kg" }), /^\$\s1\.450 por kg$/);
  assert.match(formatearPorMedida({ valor: 367, medida: "u" }), /^\$\s367 c\/u$/);
});
