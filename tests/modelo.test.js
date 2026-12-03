import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  agrupar,
  aplicarOperacion,
  aplicarOperaciones,
  armarCategoria,
  armarProducto,
  contar,
  descripcion,
  detalle,
  nuevoId,
  sugerirNombre,
  validarDatos,
} from "../docs/js/modelo.js";

const LECHE = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p";

function datosDePrueba() {
  return validarDatos({
    version: 2,
    categorias: [
      { id: "c1", nombre: "Lácteos" },
      { id: "c2", nombre: "Almacén" },
      { id: "c3", nombre: "Vacía" },
    ],
    productos: [
      { id: "p1", nombre: "Leche descremada", marca: "Marca blanca", cantidad: 1, unidad: "L", categoria: "c1", estado: "falta", carrefour: LECHE, dia: "" },
      { id: "p2", nombre: "Arroz", marca: "Gallo Oro", cantidad: 1, unidad: "kg", categoria: "c2", estado: "no_falta", carrefour: "", dia: "" },
      { id: "p3", nombre: "Azúcar", marca: "", cantidad: null, unidad: null, categoria: "c2", estado: "urgente", carrefour: "", dia: "" },
    ],
  }).datos;
}

// Solo cuando el repositorio de datos está al lado (en la compu de desarrollo).
const SEMILLA = new URL("../../changuito-datos/datos.json", import.meta.url);

test("los 149 productos de la semilla pasan la validación tal cual", { skip: !existsSync(SEMILLA) }, () => {
  const crudo = JSON.parse(readFileSync(SEMILLA, "utf8"));
  const { datos, descartados } = validarDatos(crudo);
  assert.equal(descartados, 0);
  assert.equal(datos.categorias.length, 15);
  assert.equal(datos.productos.length, 149);
  assert.deepEqual(datos, crudo);
});

test("validarDatos arregla lo arreglable y descarta lo dañado", () => {
  const { datos, descartados } = validarDatos({
    categorias: [{ id: "c1", nombre: "Almacén" }, { id: "c1", nombre: "Repetida" }, { id: "MAL ID", nombre: "x" }],
    productos: [
      { id: "p1", nombre: "Arroz", categoria: "c1", estado: "rarísimo", cantidad: -3, unidad: "kg", carrefour: "https://evil.com/x/p" },
      { id: "p2", nombre: "Huérfano", categoria: "no-existe" },
      { id: "p3", nombre: "" },
      "basura",
    ],
  });
  assert.equal(descartados, 4);
  assert.deepEqual(datos.productos[0], {
    id: "p1", nombre: "Arroz", marca: "", cantidad: null, unidad: null,
    categoria: "c1", estado: "no_falta", carrefour: "", dia: "",
  });
  assert.equal(datos.productos[1].categoria, "sin-categoria");
  assert.ok(datos.categorias.some((c) => c.nombre === "Sin categoría"));
  assert.deepEqual(validarDatos(null).datos.productos, []);
});

test("armarProducto valida y normaliza lo escrito", () => {
  const datos = datosDePrueba();
  const producto = armarProducto(
    { nombre: " Yerba  mate ", marca: "Playadito", cantidad: "1,5", unidad: "kg", categoria: "c2", estado: "falta", carrefour: "", dia: "" },
    datos,
    "p9",
  );
  assert.deepEqual(producto, {
    id: "p9", nombre: "Yerba mate", marca: "Playadito", cantidad: 1.5, unidad: "kg",
    categoria: "c2", estado: "falta", carrefour: "", dia: "",
  });
  const base = { nombre: "Fideos", marca: "", cantidad: "", unidad: "", categoria: "c2", estado: "falta", carrefour: "", dia: "" };
  assert.equal(armarProducto({ ...base, carrefour: `${LECHE}?a=1` }, datos).carrefour, LECHE);
  assert.throws(() => armarProducto({ ...base, nombre: "" }, datos), /Completá el nombre/);
  assert.throws(() => armarProducto({ ...base, cantidad: "500" }, datos), /unidad/);
  assert.throws(() => armarProducto({ ...base, categoria: "zzz" }, datos), /categoría/);
  assert.throws(() => armarProducto({ ...base, dia: LECHE }, datos), /es de Carrefour/);
  assert.throws(
    () => armarProducto({ ...base, nombre: "arroz", marca: "GALLO ORO", cantidad: "1", unidad: "kg" }, datos),
    /Ya está en la lista: «Arroz Gallo Oro 1 kg» \(en Almacén\)/,
  );
  // Editar el mismo producto no cuenta como repetido.
  assert.equal(
    armarProducto({ ...base, nombre: "Arroz", marca: "Gallo Oro", cantidad: "1", unidad: "kg" }, datos, "p2").id,
    "p2",
  );
});

test("operaciones sobre la lista", () => {
  const datos = datosDePrueba();
  let paso = aplicarOperacion(datos, { tipo: "estado", id: "p2", estado: "urgente" });
  assert.ok(paso.aplicada);
  assert.equal(paso.datos.productos[1].estado, "urgente");
  assert.equal(datos.productos[1].estado, "no_falta", "no modifica el original");

  paso = aplicarOperacion(datos, { tipo: "mover", id: "p1", categoria: "c3" });
  assert.equal(paso.datos.productos[0].categoria, "c3");

  paso = aplicarOperacion(datos, { tipo: "borrarCategoria", id: "c2" });
  assert.ok(!paso.aplicada);
  assert.match(paso.motivo, /tiene productos/);
  assert.ok(aplicarOperacion(datos, { tipo: "borrarCategoria", id: "c3" }).aplicada);

  paso = aplicarOperacion(datos, { tipo: "categoria", categoria: { id: "c9", nombre: "LACTEOS" } });
  assert.ok(!paso.aplicada);
  assert.throws(() => armarCategoria("lácteos", datos), /Ya existe/);
  assert.equal(armarCategoria("Lácteos frescos", datos, "c1").nombre, "Lácteos frescos");

  assert.ok(!aplicarOperacion(datos, { tipo: "desconocida" }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "estado", id: "p2", estado: "regalado" }).aplicada);
});

test("varios estados a la vez (desmarcar todo y deshacer)", () => {
  const datos = datosDePrueba();
  const marcados = datos.productos.filter((p) => p.estado !== "no_falta");
  const desmarcar = { tipo: "estados", cambios: marcados.map(({ id }) => ({ id, estado: "no_falta" })) };
  const paso = aplicarOperacion(datos, desmarcar);
  assert.ok(paso.aplicada);
  assert.deepEqual(contar(paso.datos), { todo: 3, faltan: 0, urgentes: 0 });
  const deshacer = { tipo: "estados", cambios: marcados.map(({ id, estado }) => ({ id, estado })) };
  assert.deepEqual(aplicarOperacion(paso.datos, deshacer).datos, datos);
  // Si la otra compu eliminó uno, el resto se aplica igual.
  const sinLeche = aplicarOperacion(datos, { tipo: "borrarProducto", id: "p1" }).datos;
  assert.equal(contar(aplicarOperacion(sinLeche, desmarcar).datos).faltan, 0);
  assert.ok(!aplicarOperacion(datos, { tipo: "estados", cambios: [{ id: "p1", estado: "x" }] }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "estados", cambios: "todo" }).aplicada);
});

test("los cambios de dos compus se combinan", () => {
  const original = datosDePrueba();
  // Compu A marca el arroz; compu B, mientras tanto, eliminó el azúcar y movió la leche.
  const enOtraCompu = aplicarOperaciones(original, [
    { tipo: "borrarProducto", id: "p3" },
    { tipo: "mover", id: "p1", categoria: "c3" },
  ]).datos;
  const { datos, rechazadas } = aplicarOperaciones(enOtraCompu, [
    { tipo: "estado", id: "p2", estado: "falta" },
    { tipo: "estado", id: "p3", estado: "no_falta" },
  ]);
  assert.equal(datos.productos.length, 2);
  assert.equal(datos.productos.find((p) => p.id === "p2").estado, "falta");
  assert.equal(datos.productos.find((p) => p.id === "p1").categoria, "c3");
  assert.equal(rechazadas.length, 1);
  assert.match(rechazadas[0].motivo, /ya no existe/);
});

test("agrupar ordena categorías y productos alfabéticamente", () => {
  const datos = aplicarOperacion(datosDePrueba(), { tipo: "mover", id: "p1", categoria: "c2" }).datos;
  const grupos = agrupar(datos);
  assert.deepEqual(grupos.map((g) => g.categoria.nombre), ["Almacén", "Lácteos", "Vacía"]);
  assert.deepEqual(grupos[0].productos.map((p) => p.nombre), ["Arroz", "Azúcar", "Leche descremada"]);
  assert.deepEqual(contar(datos), { todo: 3, faltan: 2, urgentes: 1 });
});

test("descripciones", () => {
  const [leche, , azucar] = datosDePrueba().productos;
  assert.equal(detalle(leche), "Marca blanca · 1 L");
  assert.equal(descripcion(leche), "Leche descremada Marca blanca 1 L");
  assert.equal(detalle(azucar), "");
  assert.match(nuevoId("p"), /^p-[a-z0-9]{8}$/);
});

test("sugerirNombre quita la marca y el tamaño del nombre de la tienda", () => {
  assert.equal(
    sugerirNombre("Leche descremada larga vida Las tres niñas 1 l.", "Las Tres Niñas"),
    "Leche descremada larga vida",
  );
  assert.equal(sugerirNombre("Arroz largo fino Gallo Oro 1 Kg.", "GALLO"), "Arroz largo fino Oro");
  assert.equal(sugerirNombre("Gaseosa cola Pepsi Black 500ml", "Pepsi"), "Gaseosa cola Black");
  assert.equal(sugerirNombre("Pañuelos descartables x 6 un", ""), "Pañuelos descartables");
  assert.equal(sugerirNombre("aceite de girasol Natura 1,5 L", "Natura"), "Aceite de girasol");
});
