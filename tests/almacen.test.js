import assert from "node:assert/strict";
import { test } from "node:test";

import { Lista, Precios } from "../docs/js/almacen.js";
import { ErrorDeConflicto, ErrorDeRed, NoEncontrado } from "../docs/js/github.js";

/** "GitHub" en memoria, con control de versiones por sha como el real. */
class GitHubFalso {
  archivos = new Map();
  guardados = 0;
  fallarProximo = null;

  poner(ruta, contenido) {
    const sha = `sha${Math.random()}`;
    this.archivos.set(ruta, { contenido: structuredClone(contenido), sha });
    return sha;
  }

  async leer(_repo, ruta, sha = null) {
    const archivo = this.archivos.get(ruta);
    if (!archivo) throw new NoEncontrado("No se encontró.");
    if (sha === archivo.sha) return { sinCambios: true };
    return { sinCambios: false, contenido: structuredClone(archivo.contenido), sha: archivo.sha };
  }

  async guardar(_repo, ruta, contenido, sha) {
    if (this.fallarProximo) {
      const error = this.fallarProximo;
      this.fallarProximo = null;
      throw error;
    }
    if ((this.archivos.get(ruta)?.sha ?? null) !== sha) throw new ErrorDeConflicto("Conflicto");
    this.guardados += 1;
    return this.poner(ruta, contenido);
  }
}

const RUTA = "listas/l-abcdefgh12.json";
const DATOS = {
  version: 3,
  pestanias: [{ id: "t-carrefour", nombre: "Carrefour", tienda: "carrefour" }],
  categorias: [
    { id: "c1", nombre: "Almacén", pestania: "t-carrefour" },
    { id: "c2", nombre: "Lácteos", pestania: "t-carrefour" },
  ],
  productos: [
    { id: "p1", nombre: "Arroz", marca: "", cantidad: null, unidad: null, categoria: "c1", estado: "no_falta", link: "", dia: "" },
    { id: "p2", nombre: "Leche", marca: "", cantidad: null, unidad: null, categoria: "c2", estado: "no_falta", link: "", dia: "" },
  ],
};

function nuevaLista(github) {
  return new Lista({ github, repo: "yo/changuito-datos", ruta: RUTA, usuario: "Matías" });
}

async function preparar() {
  const github = new GitHubFalso();
  github.poner(RUTA, DATOS);
  const lista = nuevaLista(github);
  await lista.cargar();
  return { github, lista };
}

const estadoEnGitHub = (github, id) =>
  github.archivos.get(RUTA).contenido.productos.find((p) => p.id === id)?.estado;

test("una lista que todavía no existe empieza vacía y se crea al guardar", async () => {
  const github = new GitHubFalso();
  const lista = nuevaLista(github);
  assert.deepEqual(await lista.cargar(), { descartados: 0, cambio: true });
  assert.deepEqual(lista.datos.pestanias.map((p) => p.nombre), ["Carrefour", "Farmacity"]);
  assert.equal(await lista.refrescar(), false);
  lista.hacer({ tipo: "categoria", categoria: { id: "c1", nombre: "Remedios", pestania: "t-farmacity" } });
  await lista.guardarAhora();
  assert.equal(github.guardados, 1);
  assert.equal(github.archivos.get(RUTA).contenido.categorias[0].nombre, "Remedios");
});

test("los cambios se ven al instante y se guardan juntos", async () => {
  const { github, lista } = await preparar();
  lista.hacer({ tipo: "estado", id: "p1", estado: "falta" });
  lista.hacer({ tipo: "estado", id: "p2", estado: "urgente" });
  assert.equal(lista.datos.productos[0].estado, "falta");
  assert.ok(lista.hayCambiosSinGuardar);
  await lista.guardarAhora();
  assert.equal(github.guardados, 1);
  assert.equal(estadoEnGitHub(github, "p1"), "falta");
  assert.equal(estadoEnGitHub(github, "p2"), "urgente");
  assert.ok(!lista.hayCambiosSinGuardar);
});

test("si la otra compu guardó antes, se combinan los cambios", async () => {
  const { github, lista } = await preparar();
  // La otra compu marca la leche y elimina... nada más.
  const otra = structuredClone(DATOS);
  otra.productos[1].estado = "falta";
  github.poner(RUTA, otra);

  lista.hacer({ tipo: "estado", id: "p1", estado: "urgente" });
  await lista.guardarAhora();
  assert.equal(estadoEnGitHub(github, "p1"), "urgente");
  assert.equal(estadoEnGitHub(github, "p2"), "falta", "no se pisa el cambio de la otra compu");
  assert.equal(lista.datos.productos[1].estado, "falta");
});

test("un cambio sobre un producto eliminado en la otra compu se descarta y se avisa", async () => {
  const { github, lista } = await preparar();
  const otra = structuredClone(DATOS);
  otra.productos.shift();
  github.poner(RUTA, otra);
  const avisos = [];
  lista.addEventListener("rechazadas", (evento) => avisos.push(...evento.detail.rechazadas));

  lista.hacer({ tipo: "estado", id: "p1", estado: "falta" });
  lista.hacer({ tipo: "estado", id: "p2", estado: "falta" });
  await lista.guardarAhora();
  assert.equal(avisos.length, 1);
  assert.match(avisos[0].motivo, /ya no existe/);
  assert.equal(estadoEnGitHub(github, "p2"), "falta");
  assert.equal(lista.datos.productos.length, 1);
});

test("sin conexión se conserva lo pendiente y se reintenta", async () => {
  const { github, lista } = await preparar();
  const errores = [];
  lista.addEventListener("error", (evento) => errores.push(evento.detail.error));
  github.fallarProximo = new ErrorDeRed("Sin Internet");
  lista.hacer({ tipo: "estado", id: "p1", estado: "falta" });
  await lista.guardarAhora();
  assert.equal(errores.length, 1);
  assert.ok(lista.hayCambiosSinGuardar);
  assert.equal(estadoEnGitHub(github, "p1"), "no_falta");
  await lista.reintentar();
  assert.equal(estadoEnGitHub(github, "p1"), "falta");
  assert.ok(!lista.hayCambiosSinGuardar);
});

test("refrescar trae los cambios de la otra compu", async () => {
  const { github, lista } = await preparar();
  assert.equal(await lista.refrescar(), false);
  const otra = structuredClone(DATOS);
  otra.productos[0].nombre = "Arroz integral";
  github.poner(RUTA, otra);
  const cambios = [];
  lista.addEventListener("cambio", (evento) => cambios.push(evento.detail.origen));
  assert.equal(await lista.refrescar(), true);
  assert.equal(lista.datos.productos[0].nombre, "Arroz integral");
  assert.deepEqual(cambios, ["remoto"]);
});

test("una lectura atrasada de GitHub no deshace lo recién guardado", async () => {
  const { github, lista } = await preparar();
  const vieja = { ...github.archivos.get(RUTA) };
  lista.hacer({ tipo: "estado", id: "p1", estado: "falta" });
  await lista.guardarAhora();
  github.archivos.set(RUTA, vieja); // GitHub devuelve la versión anterior un momento.
  assert.equal(await lista.refrescar(), false);
  assert.equal(lista.datos.productos[0].estado, "falta");
});

test("una operación inválida no se guarda", async () => {
  const { lista } = await preparar();
  assert.throws(() => lista.hacer({ tipo: "borrarCategoria", id: "c1" }), /tiene productos/);
  assert.ok(!lista.hayCambiosSinGuardar);
});

test("precios: sin archivo todavía, y sin releer lo que no cambió", async () => {
  const github = new GitHubFalso();
  const precios = new Precios({ github, repo: "yo/changuito-datos" });
  assert.equal(await precios.cargar(), false);
  assert.equal(precios.actual.links.size, 0);
  const link = "https://www.carrefour.com.ar/arroz-gallo-1-kg/p";
  github.poner("precios.json", { actualizado: "2026-12-02T10:00:00Z", links: { [link]: { tienda: "carrefour", precio: 1250 } } });
  assert.equal(await precios.cargar(), true);
  assert.equal(precios.entrada(link).precio, 1250);
  assert.equal(await precios.cargar(), false, "sin cambios");
  assert.equal(precios.entrada(""), null);
});

test("con una copia en la compu, se muestra al instante y GitHub solo se relee si cambió", async () => {
  const github = new GitHubFalso();
  github.poner(RUTA, DATOS);
  const guardadas = [];
  const memoria = { valor: null, leer() { return this.valor; }, guardar(v) { this.valor = v; guardadas.push(v); } };
  // Primera vez: sin copia, se lee y se guarda la copia.
  const primera = new Lista({ github, repo: "yo/changuito-datos", ruta: RUTA, usuario: "Matías", memoria });
  assert.equal(primera.usarCopia(), false);
  assert.deepEqual(await primera.cargar(), { descartados: 0, cambio: true });
  assert.equal(guardadas.length, 1);
  // Segunda vez: la copia se ve sin esperar; GitHub dice que no cambió.
  const segunda = new Lista({ github, repo: "yo/changuito-datos", ruta: RUTA, usuario: "Matías", memoria });
  assert.equal(segunda.usarCopia(), true);
  assert.equal(segunda.datos.productos.length, 2);
  assert.deepEqual(await segunda.cargar(), { descartados: 0, cambio: false });
  // Si cambió en otra compu, se trae lo nuevo.
  const otra = structuredClone(DATOS);
  otra.productos[0].estado = "urgente";
  github.poner(RUTA, otra);
  const tercera = new Lista({ github, repo: "yo/changuito-datos", ruta: RUTA, usuario: "Matías", memoria });
  tercera.usarCopia();
  assert.equal(tercera.datos.productos[0].estado, "no_falta");
  assert.deepEqual(await tercera.cargar(), { descartados: 0, cambio: true });
  assert.equal(tercera.datos.productos[0].estado, "urgente");
  // Una copia dañada se valida como cualquier dato.
  memoria.valor = { datos: { productos: "basura" }, sha: 5 };
  const cuarta = new Lista({ github, repo: "yo/changuito-datos", ruta: RUTA, usuario: "Matías", memoria });
  assert.equal(cuarta.usarCopia(), true);
  assert.equal(cuarta.datos.productos.length, 0);
});

test("los cambios que no se llegaron a guardar sobreviven a cerrar la página", async () => {
  const github = new GitHubFalso();
  github.poner(RUTA, DATOS);
  const caja = () => ({ valor: undefined, leer() { return this.valor; }, guardar(v) { this.valor = structuredClone(v); } });
  const [memoria, memoriaDePendientes] = [caja(), caja()];
  const abrir = () => new Lista({ github, repo: "yo/changuito-datos", ruta: RUTA, usuario: "Matías", memoria, memoriaDePendientes });
  const primera = abrir();
  await primera.cargar();
  github.fallarProximo = new ErrorDeRed("Sin Internet");
  primera.hacer({ tipo: "estado", id: "p1", estado: "falta" });
  await primera.guardarAhora();
  assert.equal(memoriaDePendientes.valor.length, 1);

  // Se cerró la página; mientras tanto, otro dispositivo marcó la leche.
  const otra = structuredClone(DATOS);
  otra.productos[1].estado = "urgente";
  github.poner(RUTA, otra);
  const segunda = abrir();
  assert.ok(segunda.usarCopia());
  assert.equal(segunda.datos.productos[0].estado, "falta", "el cambio se ve aunque no se haya guardado");
  await segunda.cargar();
  await segunda.guardarAhora();
  assert.equal(estadoEnGitHub(github, "p1"), "falta");
  assert.equal(estadoEnGitHub(github, "p2"), "urgente");
  assert.equal(memoriaDePendientes.valor, undefined, "ya no queda nada pendiente");

  memoriaDePendientes.valor = [{ sin: "tipo" }, null, "basura"];
  const tercera = abrir();
  tercera.usarCopia();
  assert.ok(!tercera.hayCambiosSinGuardar);
});

test("si al reabrir lo pendiente ya estaba guardado, no se guarda de nuevo", async () => {
  const github = new GitHubFalso();
  const yaGuardada = structuredClone(DATOS);
  yaGuardada.productos[0].estado = "falta";
  github.poner(RUTA, yaGuardada);
  const memoria = { leer: () => ({ datos: DATOS, sha: "vieja" }), guardar() {} };
  const memoriaDePendientes = {
    valor: [{ tipo: "estado", id: "p1", estado: "falta" }],
    leer() { return this.valor; },
    guardar(valor) { this.valor = valor; },
  };
  const lista = new Lista({ github, repo: "yo/changuito-datos", ruta: RUTA, usuario: "Matías", memoria, memoriaDePendientes });
  lista.usarCopia();
  await lista.cargar();
  await lista.guardarAhora();
  assert.equal(github.guardados, 0);
  assert.equal(memoriaDePendientes.valor, undefined);
  assert.equal(lista.datos.productos[0].estado, "falta");
});

test("precios: cuáles cambiaron en la última lectura", async () => {
  const github = new GitHubFalso();
  const [arroz, leche] = ["arroz-1-kg", "leche-1-l"].map((slug) => `https://www.carrefour.com.ar/${slug}/p`);
  const con = (precioArroz, precioLeche) => ({
    links: { [arroz]: { tienda: "carrefour", precio: precioArroz }, [leche]: { tienda: "carrefour", precio: precioLeche } },
  });
  const precios = new Precios({ github, repo: "yo/changuito-datos" });
  github.poner("precios.json", con(1000, 2000));
  await precios.cargar();
  assert.equal(precios.cambiados.size, 0, "la primera vez no hay con qué comparar");
  github.poner("precios.json", con(1100, 2000));
  await precios.cargar();
  assert.deepEqual([...precios.cambiados], [arroz]);
});
