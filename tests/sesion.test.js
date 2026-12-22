import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { abrirAcceso } from "../docs/js/cifrado.js";
import { base64ATexto, json, textoABase64 } from "../docs/js/github.js";
import {
  cerrarSesion,
  guardarSesion,
  leerAccesoPublicado,
  leerAviso,
  leerSesion,
  renovarAcceso,
} from "../docs/js/sesion.js";
import { accesoConPbkdf2, TOKEN } from "./ayudas.js";

const SESION = {
  nombre: "Matías",
  clave: "matias",
  lista: "l-abcdefgh12",
  token: TOKEN,
  repoDatos: "matias/changuito-datos",
  repoSitio: "matias/changuito",
  admin: true,
  adminNombre: "Matías",
};
const UN_DIA = 24 * 60 * 60_000;

let valores;
let claves;

/** Un IndexedDB mínimo: una base con un almacén, en memoria. */
function baseSimulada() {
  const responder = (resultado, error = null) => {
    const pedido = { result: resultado, error };
    setImmediate(() => (error ? pedido.onerror?.() : pedido.onsuccess?.()));
    return pedido;
  };
  const almacen = {
    get: (clave) => responder(claves.get(clave)),
    add: (valor, clave) => (claves.has(clave) ? responder(undefined, new Error("Ya está")) : responder(claves.set(clave, valor))),
    delete: (clave) => responder(claves.delete(clave)),
  };
  return { open: () => responder({ transaction: () => ({ objectStore: () => almacen }), close() {} }) };
}

beforeEach(() => {
  valores = new Map();
  claves = new Map();
  globalThis.localStorage = {
    get length() { return valores.size; },
    key: (indice) => [...valores.keys()][indice] ?? null,
    getItem: (clave) => valores.get(clave) ?? null,
    setItem: (clave, valor) => valores.set(clave, String(valor)),
    removeItem: (clave) => valores.delete(clave),
  };
  globalThis.indexedDB = baseSimulada();
  mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-22T12:00:00Z") });
});

afterEach(() => {
  mock.timers.reset();
  delete globalThis.localStorage;
  delete globalThis.indexedDB;
});

const guardada = () => valores.get("changuito:sesion");

test("la sesión se guarda cifrada, con una clave que no se puede exportar", async () => {
  await guardarSesion(SESION);
  assert.ok(!guardada().includes("github_pat"));
  assert.ok(!guardada().includes("matias"));
  assert.equal(claves.get("sesion").extractable, false);
  assert.deepEqual(await leerSesion(), SESION);
});

test("una sesión de antes (sin cifrar) sigue sirviendo y queda cifrada", async () => {
  valores.set("changuito:sesion", JSON.stringify(SESION));
  assert.deepEqual(await leerSesion(), SESION);
  assert.ok(!guardada().includes("github_pat"));
  assert.deepEqual(await leerSesion(), SESION);
});

test("sin la clave del dispositivo, o con datos dañados, hay que volver a entrar", async () => {
  assert.equal(await leerSesion(), null);
  await guardarSesion(SESION);
  claves.clear();
  assert.equal(await leerSesion(), null);
  for (const danada of [{ ...SESION, lista: "../acceso" }, { ...SESION, repoDatos: "x" }, { nombre: 3 }, "texto"]) {
    valores.set("changuito:sesion", JSON.stringify(danada));
    assert.equal(await leerSesion(), null, JSON.stringify(danada));
  }
});

test("a los 90 días sin usarla se cierra; cada uso vuelve a contar", async () => {
  await guardarSesion(SESION);
  mock.timers.tick(80 * UN_DIA);
  assert.deepEqual(await leerSesion(), SESION);
  mock.timers.tick(80 * UN_DIA);
  assert.deepEqual(await leerSesion(), SESION, "el uso anterior se anotó");
  mock.timers.tick(91 * UN_DIA);
  assert.equal(await leerSesion(), null);
  assert.equal(guardada(), undefined);
  assert.match(leerAviso(), /90 días sin usar/);
});

test("si el navegador no puede guardar la clave, la sesión no queda guardada", async () => {
  delete globalThis.indexedDB;
  await guardarSesion(SESION);
  assert.equal(guardada(), undefined);
});

test("al salir no queda nada de la persona en el dispositivo", async () => {
  await guardarSesion(SESION);
  for (const clave of ["copia:l-abcdefgh12", "copia:pendientes:l-abcdefgh12", "copia:precios", "carrito", "corridas"]) {
    valores.set(`changuito:${clave}`, "{}");
  }
  valores.set("changuito:tema", '"oscuro"');
  await cerrarSesion();
  assert.deepEqual([...valores.keys()], ["changuito:tema"]);
  assert.equal(claves.size, 0);
});

test("varios guardados seguidos: vale el último, y después de salir no revive", async () => {
  guardarSesion(SESION);
  guardarSesion({ ...SESION, admin: false });
  await guardarSesion({ ...SESION, adminNombre: "Sofi" });
  assert.deepEqual(await leerSesion(), { ...SESION, adminNombre: "Sofi" });
  guardarSesion(SESION);
  await cerrarSesion();
  assert.equal(await leerSesion(), null);
});

test("dos pestañas que guardan a la vez usan la misma clave", async () => {
  const [a, b] = await Promise.all([
    import("../docs/js/boveda.js?pestania=1"),
    import("../docs/js/boveda.js?pestania=2"),
  ]);
  const cifrados = await Promise.all([a.cifrarEnDispositivo("uno"), b.cifrarEnDispositivo("dos")]);
  assert.deepEqual(await Promise.all(cifrados.map(b.descifrarEnDispositivo)), ["uno", "dos"]);
});

test("al entrar, el cifrado del acceso queda al día (una sola vez)", async () => {
  let archivo = accesoConPbkdf2();
  const guardados = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (_direccion, { method, body }) => {
    if (method === "PUT") {
      const { content, message } = JSON.parse(body);
      archivo = JSON.parse(base64ATexto(content));
      guardados.push(message);
      return Response.json({ content: { sha: "nuevo" } });
    }
    return Response.json({ encoding: "base64", content: textoABase64(json(archivo)), sha: "viejo" });
  };
  try {
    await renovarAcceso(SESION, "mate con tostadas");
    await renovarAcceso(SESION, "mate con tostadas");
    assert.deepEqual(guardados, ["Cifrado al día para Matías"]);
    assert.equal(archivo.version, 3);
    const { token, renovar } = await abrirAcceso(archivo, "Matías", "mate con tostadas");
    assert.deepEqual([token, renovar], [TOKEN, false]);
    // Si falla (sin conexión, otro cambio a la vez), no molesta.
    globalThis.fetch = async () => { throw new Error("Sin Internet"); };
    await renovarAcceso(SESION, "mate con tostadas");
  } finally {
    globalThis.fetch = original;
  }
});

test("acceso.json publicado: el de ahora, si no existe y si no se puede leer", async () => {
  const original = globalThis.fetch;
  try {
    let direccion;
    globalThis.fetch = async (pedida) => {
      direccion = pedida;
      return Response.json({ usuarios: [] });
    };
    assert.deepEqual(await leerAccesoPublicado(), { usuarios: [] });
    assert.match(direccion, /^acceso\.json\?v=\d+$/, "con otra dirección cada vez: nunca una copia vieja");
    globalThis.fetch = async () => new Response("", { status: 404 });
    assert.equal(await leerAccesoPublicado(), null);
    globalThis.fetch = async () => new Response("", { status: 503 });
    await assert.rejects(leerAccesoPublicado(), /No se pudo leer acceso\.json \(503\)/);
    globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
    await assert.rejects(leerAccesoPublicado(), /No hay conexión/);
  } finally {
    globalThis.fetch = original;
  }
});
