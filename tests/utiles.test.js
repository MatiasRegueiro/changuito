import assert from "node:assert/strict";
import { test } from "node:test";

import { aBase64, aBytes, codigoAlAzar, deBase64, deBytes, redondear } from "../docs/js/utiles.js";

test("base64 con tildes y eñes, y con textos largos", () => {
  for (const texto of ["Ñoquis de papa – «caseros» 🥔", "ñ".repeat(100_000)]) {
    assert.equal(deBytes(deBase64(aBase64(aBytes(texto)))), texto);
  }
});

test("códigos al azar y redondeo", () => {
  assert.match(codigoAlAzar(8), /^[a-z0-9]{8}$/);
  assert.notEqual(codigoAlAzar(10), codigoAlAzar(10));
  assert.equal(redondear(1986.6666), 1986.67);
});
