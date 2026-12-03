import assert from "node:assert/strict";
import { test } from "node:test";

import { textoDeFaltantes } from "../docs/js/ui/lista.js";

const frase = (faltan, urgentes) => textoDeFaltantes(faltan, urgentes).map(([texto]) => texto).join("");

test("lo que falta de una categoría, en una frase", () => {
  assert.equal(frase(0, 0), "");
  assert.equal(frase(1, 0), "Falta 1");
  assert.equal(frase(1, 1), "Falta 1, que es urgente");
  assert.equal(frase(2, 0), "Faltan 2");
  assert.equal(frase(2, 1), "Faltan 2, de los cuales 1 es urgente");
  assert.equal(frase(5, 3), "Faltan 5, de los cuales 3 son urgentes");
  assert.equal(frase(2, 2), "Faltan 2 y los dos son urgentes");
  assert.equal(frase(4, 4), "Faltan 4 y todos son urgentes");
  // Los números van resaltados: amarillo lo que falta, rojo lo urgente.
  assert.deepEqual(textoDeFaltantes(2, 1).map(([, clase]) => clase), ["resumen-faltan", "", "resumen-urgentes"]);
});
