import assert from "node:assert/strict";
import { test } from "node:test";

import { argon2id } from "../docs/js/argon2.js";
import { Trabajador } from "./ayudas.js";

const bytes = (texto) => new TextEncoder().encode(texto);
const enHexadecimal = (clave) => Buffer.from(clave).toString("hex");

test("coincide con la implementación de referencia de Argon2", async () => {
  // De https://github.com/P-H-C/phc-winner-argon2 (src/test.c), versión 19 de Argon2id.
  const pedido = { contrasenia: bytes("password"), sal: bytes("somesalt"), memoria: 65_536, vueltas: 2 };
  assert.equal(
    enHexadecimal(await argon2id(pedido)),
    "09316115d5cf24ed5a15a31a3ba326e5cf32edc24702987c02b6566f61913cf7",
  );
  assert.equal(Trabajador.abiertos, 0, "al terminar devuelve la memoria");
});

test("un pedido inválido se rechaza", async () => {
  const pedido = { contrasenia: bytes("password"), sal: bytes("corta"), memoria: 64, vueltas: 1 };
  await assert.rejects(argon2id(pedido), /[Ss]alt/);
  assert.equal(Trabajador.abiertos, 0);
});
