import assert from "node:assert/strict";
import { test } from "node:test";

import { analizarEnlace, esEnlaceNormalizado, normalizarEnlace } from "../docs/js/enlaces.js";

const LECHE = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p";

test("normaliza links de Carrefour y Día (igual que el lector en Python)", () => {
  assert.deepEqual(analizarEnlace(`${LECHE}?skuId=9625#arriba`), { tienda: "carrefour", normalizado: LECHE });
  assert.equal(analizarEnlace("https://carrefour.com.ar/arroz-gallo-1-kg/p").normalizado,
    "https://www.carrefour.com.ar/arroz-gallo-1-kg/p");
  assert.equal(analizarEnlace("https://diaonline.supermercadosdia.com.ar/Leche-58462/p/").tienda, "dia");
  assert.equal(analizarEnlace("https://diaonline.supermercadosdia.com.ar/Leche-58462/p/").normalizado,
    "https://diaonline.supermercadosdia.com.ar/leche-58462/p");
});

for (const texto of [
  "",
  "ftp://www.carrefour.com.ar/x/p",
  "https://evil.example.com/leche/p",
  "https://www.carrefour.com.ar.evil.com/leche/p",
  "https://www.carrefour.com.ar/lacteos",
  "https://www.carrefour.com.ar/../../etc/p",
  "https://www.carrefour.com.ar/LECHE%20mala/p",
  // eslint-disable-next-line no-script-url -- se prueba que se rechace.
  "javascript:alert(1)",
  "https://www.carrefour.com.ar/__proto__/p",
]) {
  test(`rechaza ${JSON.stringify(texto)}`, () => {
    assert.throws(() => analizarEnlace(texto), { name: "ErrorDeEnlace" });
  });
}

test("controla que cada link vaya en el campo de su tienda", () => {
  assert.throws(() => analizarEnlace(LECHE, "dia"), /es de Carrefour/);
  assert.equal(normalizarEnlace("  ", "dia"), "");
  assert.ok(esEnlaceNormalizado(LECHE, "carrefour"));
  assert.ok(!esEnlaceNormalizado(`${LECHE}?x=1`, "carrefour"));
  assert.ok(!esEnlaceNormalizado(LECHE, "dia"));
  assert.ok(!esEnlaceNormalizado(undefined, "dia"));
});
