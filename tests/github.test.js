import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, test } from "node:test";

import {
  ErrorDeConflicto,
  ErrorDeRed,
  ErrorDeToken,
  GitHub,
  json,
  NoEncontrado,
  rutaDeLista,
} from "../docs/js/github.js";
import { deBase64, deBytes } from "../docs/js/utiles.js";

const LISTA = "listas/l-abcdefgh12.json";

afterEach(() => {
  delete globalThis.document;
});

/** fetch falso: responde según `rutas` y anota los pedidos. */
function fetchFalso(rutas) {
  const pedidos = [];
  const fetch = async (url, opciones) => {
    pedidos.push({ url, ...opciones, body: opciones.body ? JSON.parse(opciones.body) : undefined });
    const clave = `${opciones.method} ${url.replace("https://api.github.com", "")}`;
    const respuesta = rutas[clave];
    if (!respuesta) throw new Error(`Pedido inesperado: ${clave}`);
    const { estado = 200, cuerpo = null, encabezados = {} } = typeof respuesta === "function" ? respuesta(opciones) : respuesta;
    return new Response(cuerpo === null ? null : JSON.stringify(cuerpo), {
      status: estado,
      headers: { "Content-Type": "application/json", ...encabezados },
    });
  };
  return { fetch, pedidos };
}

test("la lista se escribe con un elemento por renglón", () => {
  const datos = { version: 3, ajustes: { orden: "libre" }, categorias: [], productos: [{ id: "p1" }, { id: "p2" }] };
  assert.equal(json(datos), `{
"version": 3,
"ajustes": {"orden":"libre"},
"categorias": [],
"productos": [
{"id":"p1"},
{"id":"p2"}
]
}
`);
  assert.deepEqual(JSON.parse(json(datos)), datos);
});

test("leer y guardar un archivo", async () => {
  const contenido = { version: 3, categorias: [{ id: "c1", nombre: "Almacén", pestania: "t-carrefour" }] };
  const { fetch, pedidos } = fetchFalso({
    [`GET /repos/yo/changuito-datos/contents/${LISTA}`]: {
      cuerpo: contenido,
    },
    [`PUT /repos/yo/changuito-datos/contents/${LISTA}`]: { cuerpo: { content: { sha: "def" } } },
  });
  const github = new GitHub("token-de-prueba", { fetch });
  const leido = await github.leer("yo/changuito-datos", LISTA);
  assert.deepEqual(leido.contenido, contenido);
  // El identificador del archivo se calcula como lo hace git.
  const texto = JSON.stringify(contenido);
  const largo = Buffer.byteLength(texto);
  assert.equal(leido.sha, createHash("sha1").update(`blob ${largo}\0${texto}`).digest("hex"));
  assert.equal(pedidos[0].headers.Accept, "application/vnd.github.raw+json");
  assert.equal(pedidos[0].headers.Authorization, "Bearer token-de-prueba");
  assert.equal(pedidos[0].cache, "no-store");
  assert.equal(pedidos[0].credentials, "omit");

  const sha = await github.guardar("yo/changuito-datos", LISTA, contenido, "abc", "Cambios");
  assert.equal(sha, "def");
  assert.equal(pedidos[1].body.sha, "abc");
  assert.deepEqual(JSON.parse(deBytes(deBase64(pedidos[1].body.content))), contenido);
});

test("si no cambió, no se descarga de nuevo", async () => {
  const { fetch, pedidos } = fetchFalso({
    "GET /repos/yo/changuito-datos/contents/precios.json": { estado: 304 },
  });
  const github = new GitHub("t", { fetch });
  assert.deepEqual(await github.leer("yo/changuito-datos", "precios.json", "abc"), { sinCambios: true });
  assert.equal(pedidos[0].headers["If-None-Match"], '"abc"');
});

test("lo que se guarda al cerrar la página se termina de mandar", async () => {
  const { fetch, pedidos } = fetchFalso({
    [`PUT /repos/yo/changuito-datos/contents/${LISTA}`]: { cuerpo: { content: { sha: "def" } } },
  });
  const github = new GitHub("t", { fetch });
  const guardar = (contenido) => github.guardar("yo/changuito-datos", LISTA, contenido, "abc", "Cambios");
  await guardar({});
  globalThis.document = { hidden: true };
  await guardar({});
  await guardar({ nota: "x".repeat(60_000) }); // El navegador no acepta tanto: se manda como siempre.
  assert.deepEqual(pedidos.map(({ keepalive }) => keepalive), [false, true, false]);
});

test("errores traducidos", async () => {
  const casos = [
    [401, ErrorDeToken, /venció/],
    [403, ErrorDeToken, /permiso/],
    [404, NoEncontrado, /No se encontró/],
    [409, ErrorDeConflicto, /cambió/],
  ];
  for (const [estado, clase, mensaje] of casos) {
    const { fetch } = fetchFalso({
      [`PUT /repos/yo/changuito-datos/contents/${LISTA}`]: { estado, cuerpo: { message: "x" } },
    });
    await assert.rejects(new GitHub("t", { fetch }).guardar("yo/changuito-datos", LISTA, {}, "a", "m"), (error) => {
      assert.ok(error instanceof clase, `${estado} → ${error.name}`);
      assert.match(error.message, mensaje);
      return true;
    });
  }
  const sinRed = new GitHub("t", { fetch: async () => { throw new TypeError("Failed to fetch"); } });
  await assert.rejects(sinRed.leer("yo/changuito-datos", LISTA), ErrorDeRed);
  // Pedir demasiado seguido no es un problema del token.
  for (const encabezados of [{ "x-ratelimit-remaining": "0" }, { "retry-after": "60" }]) {
    const limitado = fetchFalso({
      [`GET /repos/yo/changuito-datos/contents/${LISTA}`]: { estado: 403, encabezados },
    });
    await assert.rejects(new GitHub("t", limitado).leer("yo/changuito-datos", LISTA), /esperar un rato/);
  }
});

test("solo se aceptan repositorios y archivos conocidos", async () => {
  const github = new GitHub("t", { fetch: async () => assert.fail("no debería pedir nada") });
  await assert.rejects(github.leer("yo/../../user", LISTA), /Repositorio inválido/);
  await assert.rejects(github.leer("yo/changuito-datos", "../secreto"), /no permitido/);
  await assert.rejects(github.leer("yo/changuito-datos", ".github/workflows/precios.yml"), /no permitido/);
  await assert.rejects(github.leer("yo/changuito-datos", "listas/../datos.json"), /no permitido/);
  await assert.rejects(github.leer("yo/changuito-datos", "listas/l-ABC.json"), /no permitido/);
  assert.equal(rutaDeLista("l-abcdefgh12"), LISTA);
  assert.throws(() => rutaDeLista("../acceso"), /no permitido/);
});

test("borrar un archivo pide su sha", async () => {
  const { fetch, pedidos } = fetchFalso({
    [`DELETE /repos/yo/changuito-datos/contents/${LISTA}`]: { cuerpo: { commit: {} } },
  });
  await new GitHub("t", { fetch }).borrar("yo/changuito-datos", LISTA, "abc", "Lista borrada");
  assert.deepEqual(pedidos[0].body, { message: "Lista borrada", sha: "abc" });
});

test("pedir precios", async () => {
  const { fetch, pedidos } = fetchFalso({
    "GET /repos/yo/changuito-datos": { cuerpo: { default_branch: "main", private: true } },
    "POST /repos/yo/changuito-datos/actions/workflows/precios.yml/dispatches": {
      cuerpo: { workflow_run_id: 42, run_url: "u", html_url: "h" },
    },
  });
  const github = new GitHub("t", { fetch });
  const link = "https://www.carrefour.com.ar/arroz-gallo-1-kg/p";
  assert.equal(await github.pedirPrecios("yo/changuito-datos", link), 42);
  const disparo = pedidos.find((p) => p.method === "POST");
  assert.deepEqual(disparo.body, { ref: "main", inputs: { link }, return_run_details: true });
});

test("en qué va la corrida: termina cuando los precios ya están guardados", async () => {
  const guardar = (status, conclusion = null) => [
    { name: "Consultar las tiendas", status: "completed", conclusion: "success" },
    { name: "Guardar precios.json", status, conclusion },
  ];
  const casos = [
    [[], { fase: "en cola", terminada: false, exito: false }],
    [[{ status: "queued" }], { fase: "en cola", terminada: false, exito: false }],
    [[{ status: "in_progress", steps: guardar("pending") }], { fase: "consultando", terminada: false, exito: false }],
    [[{ status: "in_progress", steps: guardar("in_progress") }], { fase: "guardando", terminada: false, exito: false }],
    [[{ status: "in_progress", steps: guardar("completed", "success") }], { fase: "consultando", terminada: true, exito: true }],
    [[{ status: "completed", conclusion: "failure", steps: guardar("completed", "failure") }],
      { fase: "en cola", terminada: true, exito: false }],
  ];
  for (const [jobs, esperado] of casos) {
    const { fetch } = fetchFalso({ "GET /repos/yo/changuito-datos/actions/runs/42/jobs": { cuerpo: { jobs } } });
    assert.deepEqual(await new GitHub("t", { fetch }).estadoCorrida("yo/changuito-datos", 42), esperado);
  }
});

test("si GitHub no dice el número de corrida, se busca la última", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let consultas = 0;
  const fetch = async (direccion) => {
    if (direccion.endsWith("/dispatches")) return new Response(null, { status: 204 });
    if (direccion.includes("/runs?")) {
      consultas += 1;
      return Response.json({ workflow_runs: consultas < 3 ? [] : [{ id: 7 }] });
    }
    return Response.json({ default_branch: "main" });
  };
  const pedido = new GitHub("t", { fetch }).pedirPrecios("yo/changuito-datos");
  let id;
  pedido.then((valor) => {
    id = valor;
  });
  for (let vuelta = 0; id === undefined && vuelta < 50; vuelta += 1) {
    await new Promise(setImmediate);
    t.mock.timers.tick(2000);
  }
  assert.deepEqual([id, consultas], [7, 3]);
});

test("respuestas raras de GitHub", async () => {
  const leer = (respuesta) =>
    new GitHub("t", { fetch: async () => respuesta }).leer("yo/changuito-datos", LISTA);
  await assert.rejects(leer(new Response("{no es json")), /dañado/);
  await assert.rejects(leer(new Response("<html>", { status: 502 })), /GitHub tuvo un problema/);
  await assert.rejects(leer(Response.json({ message: "raro" }, { status: 418 })), /\(418\): raro/);
});
