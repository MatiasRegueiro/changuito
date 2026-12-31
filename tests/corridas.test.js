import assert from "node:assert/strict";
import { afterEach, beforeEach, mock, test } from "node:test";

import { LectorDePrecios } from "../docs/js/corridas.js";
import { ErrorDeGitHub, ErrorDeRed, ErrorDeToken } from "../docs/js/github.js";
import { leerPreferencia } from "../docs/js/preferencias.js";
import { almacenamiento } from "./memoria.js";

beforeEach(() => {
  globalThis.localStorage = almacenamiento(); // Las corridas en curso se recuerdan ahí.
  mock.timers.enable({ apis: ["setTimeout", "Date"], now: Date.parse("2026-12-19T12:00:00Z") });
});

afterEach(() => {
  mock.timers.reset();
  delete globalThis.localStorage;
});

/** GitHub simulado: cada corrida informa los estados de `estados` (o falla, si es un error), en orden. */
function githubSimulado(estados) {
  const pedidos = [];
  return {
    pedidos,
    async pedirPrecios(repo, link) {
      pedidos.push({ repo, link });
      return 77;
    },
    async estadoCorrida(repo, id) {
      assert.equal(id, 77);
      const estado = estados.shift();
      if (estado instanceof Error) throw estado;
      return estado;
    },
  };
}

function preciosSimulados() {
  return { cargas: 0, async cargar() { this.cargas += 1; }, entrada: (link) => ({ link }) };
}

/** Avanza el reloj de a poco hasta que la promesa termine. */
async function esperarConReloj(promesa) {
  let terminada = false;
  promesa.then(() => { terminada = true; }, () => { terminada = true; });
  for (let paso = 0; paso < 100 && !terminada; paso += 1) {
    await Promise.resolve();
    mock.timers.tick(1000);
    await new Promise((resolver) => setImmediate(resolver));
  }
  return promesa;
}

test("actualizar todo: pide la corrida, la sigue y recarga los precios", async () => {
  const github = githubSimulado([
    { fase: "en cola" }, { fase: "consultando" }, { fase: "guardando" }, { terminada: true, exito: true },
  ]);
  const precios = preciosSimulados();
  const lector = new LectorDePrecios({ github, repo: "matias/changuito-datos", precios });
  const eventos = [];
  lector.addEventListener("precios", () => eventos.push("precios"));
  const fases = [];
  lector.addEventListener("estado", () => fases.push(lector.fase()));
  const promesa = lector.actualizarTodo();
  assert.equal(lector.actualizandoTodo, true);
  assert.equal(lector.actualizarTodo(), promesa, "un segundo pedido espera al primero");
  await esperarConReloj(promesa);
  assert.deepEqual(github.pedidos, [{ repo: "matias/changuito-datos", link: "" }]);
  assert.equal(precios.cargas, 1);
  assert.deepEqual(eventos, ["precios"]);
  assert.deepEqual(fases, ["en cola", "consultando", "guardando", ""]);
  assert.equal(lector.actualizandoTodo, false);
  assert.deepEqual(leerPreferencia("corridas", null), [], "ya no queda nada en curso");
});

test("si el lector falla, avisa (y los precios se recargan igual)", async () => {
  const github = githubSimulado([{ terminada: true, exito: false }]);
  const precios = preciosSimulados();
  const lector = new LectorDePrecios({ github, repo: "matias/changuito-datos", precios });
  await assert.rejects(esperarConReloj(lector.actualizarTodo()), /terminó con un error/);
  assert.equal(precios.cargas, 1);
});

test("un corte breve no abandona la corrida; uno largo o un token vencido, sí", async () => {
  const sinRed = () => new ErrorDeRed("No hay conexión con GitHub.");
  const consultar = (estados) => {
    const precios = preciosSimulados();
    const lector = new LectorDePrecios({ github: githubSimulado(estados), repo: "matias/changuito-datos", precios });
    return esperarConReloj(lector.actualizarTodo()).then(() => precios.cargas);
  };
  const bien = { terminada: true, exito: true };
  assert.equal(await consultar([sinRed(), new ErrorDeGitHub("GitHub tuvo un problema.", 502), bien]), 1);
  await assert.rejects(consultar([...Array.from({ length: 20 }, sinRed), bien]), ErrorDeRed);
  await assert.rejects(consultar([new ErrorDeToken("Venció.", 401), bien]), ErrorDeToken);
});

test("los dos links de un producto se piden en la misma corrida", async () => {
  const github = githubSimulado([{ fase: "consultando" }, { terminada: true, exito: true }]);
  const precios = preciosSimulados();
  const lector = new LectorDePrecios({ github, repo: "matias/changuito-datos", precios });
  const links = ["https://www.carrefour.com.ar/yerba-1-kg/p", "https://diaonline.supermercadosdia.com.ar/yerba-1/p"];
  const promesa = lector.traer(links);
  assert.equal(lector.fase(links), "en cola");
  assert.equal(lector.fase(), "", "no se están actualizando todos");
  await esperarConReloj(promesa);
  assert.equal(lector.fase(links), "");
  assert.deepEqual(github.pedidos, [{ repo: "matias/changuito-datos", link: links.join(" ") }]);
  assert.equal(precios.cargas, 1);
});

test("al recargar la página se retoman las corridas en curso (no las viejas)", async () => {
  const ahora = Date.now();
  localStorage.setItem("changuito:corridas", JSON.stringify([
    { id: 77, link: "", desde: ahora - 60_000 },
    { id: 78, link: "https://www.carrefour.com.ar/x-1-kg/p", desde: ahora - 60 * 60_000 }, // Vieja.
    { id: "basura", link: 3, desde: 0 },
  ]));
  const github = githubSimulado([{ fase: "consultando" }, { terminada: true, exito: true }]);
  const precios = preciosSimulados();
  const lector = new LectorDePrecios({ github, repo: "matias/changuito-datos", precios });
  lector.reanudar();
  assert.equal(lector.actualizandoTodo, true);
  await esperarConReloj(lector.actualizarTodo());
  assert.deepEqual(github.pedidos, [], "no se pidió otra corrida");
  assert.equal(precios.cargas, 1);
});
