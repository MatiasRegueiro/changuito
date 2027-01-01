import assert from "node:assert/strict";
import { test } from "node:test";

import { textoDeFaltantes } from "../docs/js/ui/lista.js";
import { lineasDeDetalle } from "../docs/js/ui/precio.js";
import { resumir, validarPrecios } from "../docs/js/precios.js";

test("lo que falta de una categoría", () => {
  assert.deepEqual(textoDeFaltantes(0, 0), []);
  assert.deepEqual(textoDeFaltantes(1, 0), [["Falta 1", "resumen-faltan"]]);
  assert.deepEqual(textoDeFaltantes(3, 1), [["Faltan 3", "resumen-faltan"], ["1 urgente", "resumen-urgentes"]]);
  assert.deepEqual(textoDeFaltantes(4, 4).map(([texto]) => texto), ["Faltan 4", "4 urgentes"]);
});

const LINK = "https://www.carrefour.com.ar/leche-descremada-1-l/p";
const TARJETA = { etiqueta: "15% off", minimo: 1, factor: 0.85, condicion: "pagando con tarjeta" };
const TRES_POR_DOS = { etiqueta: "3x2", minimo: 3, factor: 2 / 3, maximo: 24 };

function lineas(entrada, opciones) {
  const completa = { precio: 3000, disponible: true, ultimo_ok: "2026-11-28T12:00:00Z", ...entrada };
  const resumen = resumir(validarPrecios({ links: { [LINK]: completa } }).links.get(LINK));
  return lineasDeDetalle(resumen, opciones).map((linea) => linea.replaceAll("\u00a0", " "));
}

test("detalle de un precio: la rebaja y la mejor promo, en una línea cada una", () => {
  assert.deepEqual(lineas({}), []);
  assert.deepEqual(lineas({ precio_lista: 4000 }), ["25% de rebaja: antes $ 4.000"]);
  // La promo con tarjeta no conviene más que el 3x2: no se muestra.
  assert.deepEqual(lineas({ promos: [TARJETA, TRES_POR_DOS] }), ["3x2: llevando 3, $ 2.000 c/u (máximo 24)"]);
  assert.deepEqual(lineas({ promos: [TARJETA] }), ["15% pagando con tarjeta: $ 2.550"]);
  assert.deepEqual(lineas({ promos: [TRES_POR_DOS] }, { conDescuento: true })[0], "Sin promos: $ 3.000");
  // Cuándo vale y para quién es.
  const siempre = { dias: [1, 2, 3, 4, 5, 6, 7], hasta: "2999-01-07" };
  assert.deepEqual(lineas({ promos: [{ ...TARJETA, condicion: "con Tarjeta Carrefour", ...siempre }] }), [
    "15% con Tarjeta Carrefour: $ 2.550 " +
      "(solo los lunes, martes, miércoles, jueves, viernes, sábados y domingos, hasta el 7/1)",
  ]);
  const deMiCarrefour = { etiqueta: "25% off", minimo: 1, factor: 0.75, condicion: "con Mi Carrefour", aplicada: true };
  assert.deepEqual(lineas({ precio_lista: 4000, promos: [deMiCarrefour] }), ["25% de rebaja con Mi Carrefour: antes $ 4.000"]);
});

test("detalle de un precio que no se pudo actualizar", () => {
  assert.deepEqual(lineas({ error: "La tienda no respondió." }), ["No se pudo actualizar: es el precio del 28/11/2026"]);
  assert.deepEqual(lineas({ error: "No existe.", precio: 0, ultimo_ok: null }), ["No se pudo actualizar"]);
});
