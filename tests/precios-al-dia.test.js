import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { PreciosAlDia } from "../docs/js/precios-al-dia.js";
import { almacenamiento } from "./memoria.js";

const LINK = "https://www.carrefour.com.ar/arroz-gallo-1-kg/p";
const HORA = 60 * 60_000;
const alMediodia = new Date(2026, 11, 30, 12).getTime();
const ayer = new Date(alMediodia - 24 * HORA).toISOString();

beforeEach(() => {
  globalThis.localStorage = almacenamiento();
  mock.timers.enable({ apis: ["Date"], now: alMediodia });
});

afterEach(() => {
  mock.timers.reset();
  delete globalThis.localStorage;
});

/** true si se piden los precios al abrir Changuito o volver a él (`volvio`), o con el correr de las horas. */
function seActualizan({ volvio, actualizado = ayer, link = LINK }) {
  let pedidos = 0;
  const alDia = new PreciosAlDia({
    precios: { actual: { actualizado, links: new Map() } },
    lector: {
      actualizandoTodo: false,
      actualizarTodo() {
        pedidos += 1;
        return new Promise(() => {}); // Queda en curso.
      },
    },
    lista: () => ({ datos: { productos: [{ link, dia: "" }] } }),
    al: {},
  });
  alDia.actualizarUnaVezPorDia({ volvio });
  return pedidos === 1;
}

test("los precios se actualizan solos la primera vez en el día que se abre Changuito", () => {
  const hoy = new Date(alMediodia - HORA).toISOString();
  assert.equal(seActualizan({ volvio: true, actualizado: hoy }), false, "ya son de hoy");
  assert.equal(seActualizan({ volvio: true, link: "" }), false, "no hay nada que consultar");
  assert.equal(seActualizan({ volvio: true }), true);
  assert.equal(seActualizan({ volvio: true }), false, "recién se intentó");
});

test("si quedó abierto a la medianoche, se espera a que la persona vuelva", () => {
  assert.equal(seActualizan({ volvio: false }), false);
  assert.equal(seActualizan({ volvio: true }), true);
  mock.timers.tick(HORA);
  assert.equal(seActualizan({ volvio: false }), true, "lo que hoy falló se reintenta solo");
  mock.timers.tick(24 * HORA);
  assert.equal(seActualizan({ volvio: false }), false, "pero no al otro día");
});
