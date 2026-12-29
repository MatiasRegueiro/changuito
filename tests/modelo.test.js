import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";

import {
  agrupar,
  aplicarOperacion,
  aplicarOperaciones,
  armarCategoria,
  armarPestania,
  armarProducto,
  categoriasDePestania,
  comparaConDia,
  contar,
  copiaDesmarcada,
  datosVacios,
  descripcion,
  detalle,
  nuevoId,
  pestaniaDeProducto,
  productosDePestania,
  siguienteCategoria,
  siguienteProducto,
  sugerirCategoria,
  sugerirNombre,
  validarDatos,
} from "../docs/js/modelo.js";

const LECHE = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p";
const LECHE_DIA = "https://diaonline.supermercadosdia.com.ar/leche-descremada-las-3-ninas-larga-vida-1-lt-58462/p";
const IBUPIRAC = "https://www.farmacity.com/ibupirac-400-mg-x-12-comp/p";

function datosDePrueba() {
  return validarDatos({
    version: 3,
    pestanias: [
      { id: "t-carrefour", nombre: "Carrefour", tienda: "carrefour" },
      { id: "t-farmacity", nombre: "Farmacity", tienda: "farmacity" },
      { id: "t-verduleria", nombre: "Verdulería", tienda: "" },
    ],
    categorias: [
      { id: "c1", nombre: "Lácteos", pestania: "t-carrefour" },
      { id: "c2", nombre: "Almacén", pestania: "t-carrefour" },
      { id: "c3", nombre: "Vacía", pestania: "t-carrefour" },
      { id: "c4", nombre: "Remedios", pestania: "t-farmacity" },
    ],
    productos: [
      { id: "p1", nombre: "Leche descremada", marca: "Marca blanca", cantidad: 1, unidad: "L", categoria: "c1", estado: "falta", link: LECHE, dia: LECHE_DIA },
      { id: "p2", nombre: "Arroz", marca: "Gallo Oro", cantidad: 1, unidad: "kg", categoria: "c2", estado: "no_falta", link: "", dia: "" },
      { id: "p3", nombre: "Azúcar", marca: "", cantidad: null, unidad: null, categoria: "c2", estado: "urgente", link: "", dia: "" },
      { id: "p4", nombre: "Ibuprofeno", marca: "Ibupirac", cantidad: 12, unidad: "u", categoria: "c4", estado: "falta", link: IBUPIRAC, dia: "" },
    ],
  }).datos;
}

// Solo cuando el repositorio de datos está al lado (en la compu de desarrollo).
const LISTAS = new URL("../../changuito-datos/listas/", import.meta.url);

test("las listas guardadas pasan la validación tal cual", { skip: !existsSync(LISTAS) }, () => {
  for (const archivo of readdirSync(LISTAS).filter((nombre) => nombre.endsWith(".json"))) {
    const crudo = JSON.parse(readFileSync(new URL(archivo, LISTAS), "utf8"));
    const { datos, descartados } = validarDatos(crudo);
    assert.equal(descartados, 0, archivo);
    // Si faltan los ajustes, se usa el orden alfabético.
    assert.deepEqual(datos, { ajustes: { orden: "alfabetico" }, ...crudo }, archivo);
  }
});

test("una lista nueva trae las pestañas Carrefour y Farmacity", () => {
  const datos = datosVacios();
  assert.deepEqual(datos.pestanias, [
    { id: "t-carrefour", nombre: "Carrefour", tienda: "carrefour" },
    { id: "t-farmacity", nombre: "Farmacity", tienda: "farmacity" },
  ]);
  assert.deepEqual(validarDatos(datos), { datos, descartados: 0 });
  assert.deepEqual(validarDatos(null).datos, datos, "un archivo vacío o dañado empieza de cero");
});

test("copiaDesmarcada copia todo con los productos desmarcados", () => {
  const original = datosDePrueba();
  const copia = copiaDesmarcada(original);
  assert.equal(copia.productos.length, original.productos.length);
  assert.ok(copia.productos.every((p) => p.estado === "no_falta"));
  assert.equal(copia.productos[0].link, LECHE);
  assert.equal(original.productos[0].estado, "falta", "no modifica el original");
});

test("validarDatos arregla lo arreglable y descarta lo dañado", () => {
  const { datos, descartados } = validarDatos({
    pestanias: [{ id: "t1", nombre: "Súper", tienda: "carrefour" }, { id: "t2", nombre: "Rara", tienda: "amazon" }],
    categorias: [
      { id: "c1", nombre: "Almacén", pestania: "t1" },
      { id: "c1", nombre: "Repetida", pestania: "t1" },
      { id: "MAL ID", nombre: "x", pestania: "t1" },
      { id: "c2", nombre: "Perdida", pestania: "no-existe" },
    ],
    productos: [
      { id: "p1", nombre: "Arroz", categoria: "c1", estado: "rarísimo", cantidad: -3, unidad: "kg", link: "https://evil.com/x/p", extra: "<script>" },
      { id: "p2", nombre: "Huérfano", categoria: "no-existe" },
      { id: "p3", nombre: "" },
      "basura",
    ],
  });
  assert.equal(descartados, 4);
  assert.equal(datos.pestanias[1].tienda, "", "una tienda desconocida se quita");
  assert.equal(datos.categorias.find((c) => c.id === "c2").pestania, "t1", "va a la primera pestaña");
  assert.deepEqual(datos.productos[0], {
    id: "p1", nombre: "Arroz", marca: "", cantidad: null, unidad: null,
    categoria: "c1", estado: "no_falta", link: "", dia: "",
  });
  assert.equal(datos.productos[1].categoria, "sin-categoria");
  assert.ok(datos.categorias.some((c) => c.nombre === "Sin categoría" && c.pestania === "t1"));
});

test("validarDatos deja solo los links que corresponden a cada pestaña", () => {
  const { datos } = validarDatos({
    pestanias: [
      { id: "t-carrefour", nombre: "Carrefour", tienda: "carrefour" },
      { id: "t-farmacity", nombre: "Farmacity", tienda: "farmacity" },
      { id: "t-feria", nombre: "Feria", tienda: "" },
    ],
    categorias: [
      { id: "c1", nombre: "A", pestania: "t-carrefour" },
      { id: "c2", nombre: "B", pestania: "t-farmacity" },
      { id: "c3", nombre: "C", pestania: "t-feria" },
    ],
    productos: [
      { id: "p1", nombre: "Uno", categoria: "c1", link: LECHE, dia: LECHE_DIA },
      { id: "p2", nombre: "Dos", categoria: "c2", link: LECHE, dia: LECHE_DIA },
      { id: "p3", nombre: "Tres", categoria: "c2", link: IBUPIRAC },
      { id: "p4", nombre: "Cuatro", categoria: "c3", link: LECHE },
    ],
  });
  const links = datos.productos.map(({ link, dia }) => [link, dia]);
  assert.deepEqual(links, [[LECHE, LECHE_DIA], ["", ""], [IBUPIRAC, ""], ["", ""]]);
});

test("consultas por pestaña", () => {
  const datos = datosDePrueba();
  assert.equal(pestaniaDeProducto(datos, datos.productos[3]).nombre, "Farmacity");
  assert.deepEqual(productosDePestania(datos, "t-farmacity").map((p) => p.id), ["p4"]);
  assert.ok(comparaConDia(datos.pestanias[0]));
  assert.ok(!comparaConDia(datos.pestanias[1]));
  assert.ok(!comparaConDia(null));
});

test("armarProducto valida y normaliza lo escrito", () => {
  const datos = datosDePrueba();
  const producto = armarProducto(
    { nombre: " Yerba  mate ", marca: "Playadito", cantidad: "1,5", unidad: "kg", categoria: "c2", estado: "falta", link: "", dia: "" },
    datos,
    "p9",
  );
  assert.deepEqual(producto, {
    id: "p9", nombre: "Yerba mate", marca: "Playadito", cantidad: 1.5, unidad: "kg",
    categoria: "c2", estado: "falta", link: "", dia: "",
  });
  const base = { nombre: "Fideos", marca: "", cantidad: "", unidad: "", categoria: "c2", estado: "falta", link: "", dia: "" };
  assert.equal(armarProducto({ ...base, link: `${LECHE}?a=1` }, datos).link, LECHE);
  assert.throws(() => armarProducto({ ...base, nombre: "" }, datos), /Completá el nombre/);
  assert.throws(() => armarProducto({ ...base, cantidad: "500" }, datos), /unidad/);
  assert.throws(() => armarProducto({ ...base, categoria: "zzz" }, datos), /categoría/);
  assert.throws(() => armarProducto({ ...base, dia: LECHE }, datos), /es de Carrefour/);
  assert.throws(() => armarProducto({ ...base, link: IBUPIRAC }, datos), /Farmacity/);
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

test("en Farmacity se usa su link y no hay comparación con Día", () => {
  const datos = datosDePrueba();
  const base = { nombre: "Ibuprofeno", marca: "", cantidad: "", unidad: "", categoria: "c4", estado: "falta", link: "", dia: "" };
  const producto = armarProducto({ ...base, link: `${IBUPIRAC}?skuId=1`, dia: LECHE_DIA }, datos);
  assert.equal(producto.link, IBUPIRAC);
  assert.equal(producto.dia, "", "Día solo se compara en Carrefour");
  assert.throws(() => armarProducto({ ...base, link: LECHE }, datos), /es de Carrefour/);
  // El mismo producto puede estar en dos pestañas distintas.
  const enCarrefour = armarProducto({ ...base, nombre: "Ibuprofeno", marca: "Ibupirac", cantidad: "12", unidad: "u", categoria: "c2" }, datos);
  assert.equal(enCarrefour.categoria, "c2");
});

test("armarPestania y armarCategoria", () => {
  const datos = datosDePrueba();
  assert.deepEqual(armarPestania({ nombre: " Dietética ", tienda: "" }, datos, "t-nueva"), {
    id: "t-nueva", nombre: "Dietética", tienda: "",
  });
  assert.equal(armarPestania({ nombre: "Otra", tienda: "amazon" }, datos).tienda, "");
  assert.throws(() => armarPestania({ nombre: "FARMACITY", tienda: "" }, datos), /Ya hay una pestaña/);
  // Al renombrar, la tienda no cambia.
  assert.equal(armarPestania({ nombre: "Farmacia", tienda: "dia" }, datos, "t-farmacity").tienda, "farmacity");
  assert.throws(() => armarPestania({ nombre: "  ", tienda: "" }, datos), /nombre de la pestaña/);

  assert.throws(() => armarCategoria("lácteos", datos, "t-carrefour"), /Ya existe/);
  assert.equal(armarCategoria("Lácteos", datos, "t-farmacity").pestania, "t-farmacity", "en otra pestaña sí");
  assert.equal(armarCategoria("Lácteos frescos", datos, "t-carrefour", "c1").nombre, "Lácteos frescos");
});

test("operaciones sobre la lista", () => {
  const datos = datosDePrueba();
  let paso = aplicarOperacion(datos, { tipo: "estado", id: "p2", estado: "urgente" });
  assert.ok(paso.aplicada);
  assert.equal(paso.datos.productos[1].estado, "urgente");
  assert.equal(datos.productos[1].estado, "no_falta", "no modifica el original");

  paso = aplicarOperacion(datos, { tipo: "mover", id: "p1", categoria: "c3" });
  const movida = paso.datos.productos.find((p) => p.id === "p1");
  assert.equal(movida.categoria, "c3");
  assert.equal(movida.link, LECHE, "en la misma pestaña conserva los links");

  paso = aplicarOperacion(datos, { tipo: "borrarCategoria", id: "c2" });
  assert.ok(!paso.aplicada);
  assert.match(paso.motivo, /tiene productos/);
  assert.ok(aplicarOperacion(datos, { tipo: "borrarCategoria", id: "c3" }).aplicada);

  paso = aplicarOperacion(datos, { tipo: "categoria", categoria: { id: "c9", nombre: "LACTEOS", pestania: "t-carrefour" } });
  assert.ok(!paso.aplicada);
  paso = aplicarOperacion(datos, { tipo: "categoria", categoria: { id: "c1", nombre: "Lácteos", pestania: "t-farmacity" } });
  assert.equal(paso.datos.categorias[0].pestania, "t-carrefour", "renombrar no la cambia de pestaña");

  assert.ok(!aplicarOperacion(datos, { tipo: "desconocida" }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "estado", id: "p2", estado: "regalado" }).aplicada);
});

test("las operaciones solo guardan campos conocidos y válidos", () => {
  const datos = datosDePrueba();
  const producto = { ...datos.productos[1], nombre: "Arroz largo", admin: true, link: ["javascript", "alert(1)"].join(":") };
  const paso = aplicarOperacion(datos, { tipo: "producto", producto });
  assert.ok(paso.aplicada);
  assert.ok(!("admin" in paso.datos.productos[1]));
  assert.equal(paso.datos.productos[1].link, "");
  assert.ok(!aplicarOperacion(datos, { tipo: "producto", producto: { id: "../x", nombre: "x" } }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "producto", producto: null }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "categoria", categoria: { id: "c9", nombre: "" , pestania: "t-carrefour" } }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "pestania", pestania: { id: "MAL", nombre: "x" } }).aplicada);
});

test("pestañas: agregar, renombrar y eliminar", () => {
  const datos = datosDePrueba();
  let paso = aplicarOperacion(datos, { tipo: "pestania", pestania: { id: "t-feria", nombre: "Feria", tienda: "" } });
  assert.ok(paso.aplicada);
  assert.equal(paso.datos.pestanias.length, 4);
  paso = aplicarOperacion(datos, { tipo: "pestania", pestania: { id: "t-farmacity", nombre: "Farmacia", tienda: "dia" } });
  assert.deepEqual(paso.datos.pestanias[1], { id: "t-farmacity", nombre: "Farmacia", tienda: "farmacity" });

  paso = aplicarOperacion(datos, { tipo: "borrarPestania", id: "t-farmacity" });
  assert.ok(!paso.aplicada);
  assert.match(paso.motivo, /tiene productos/);
  const sinIbuprofeno = aplicarOperacion(datos, { tipo: "borrarProducto", id: "p4" }).datos;
  paso = aplicarOperacion(sinIbuprofeno, { tipo: "borrarPestania", id: "t-farmacity" });
  assert.ok(paso.aplicada);
  assert.ok(!paso.datos.categorias.some((c) => c.id === "c4"), "se van sus categorías vacías");

  const unaSola = { ...datosVacios(), pestanias: [datosVacios().pestanias[0]] };
  assert.match(aplicarOperacion(unaSola, { tipo: "borrarPestania", id: "t-carrefour" }).motivo, /al menos una/);
});

test("mover a otra pestaña: misma categoría (o una nueva) y sin links de otra tienda", () => {
  const datos = datosDePrueba();
  // Leche (Lácteos, Carrefour) → Farmacity: no hay Lácteos allá, se crea.
  let paso = aplicarOperacion(datos, { tipo: "moverAPestania", id: "p1", pestania: "t-farmacity", categoriaNueva: { id: "c-nueva" } });
  assert.ok(paso.aplicada);
  assert.deepEqual(paso.datos.categorias.at(-1), { id: "c-nueva", nombre: "Lácteos", pestania: "t-farmacity" });
  const leche = paso.datos.productos.find((p) => p.id === "p1");
  assert.equal(leche.categoria, "c-nueva");
  assert.equal(leche.link, "");
  assert.equal(leche.dia, "");
  assert.equal(paso.sinLinks, 1, "un producto, aunque haya perdido los dos links");

  // Si ya existe una categoría con ese nombre, va ahí.
  const conLacteos = aplicarOperacion(datos, {
    tipo: "categoria", categoria: { id: "c-lac", nombre: "lácteos", pestania: "t-farmacity" },
  }).datos;
  paso = aplicarOperacion(conLacteos, { tipo: "moverAPestania", id: "p1", pestania: "t-farmacity", categoriaNueva: { id: "c-otra" } });
  assert.equal(paso.datos.productos.find((p) => p.id === "p1").categoria, "c-lac");
  assert.ok(!paso.datos.categorias.some((c) => c.id === "c-otra"));

  assert.ok(!aplicarOperacion(datos, { tipo: "moverAPestania", id: "p1", pestania: "t-no", categoriaNueva: { id: "c-x" } }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "moverAPestania", id: "p1", pestania: "t-farmacity", categoriaNueva: { id: "../x" } }).aplicada);
});

test("orden alfabético o libre", () => {
  const datos = datosDePrueba();
  assert.equal(datos.ajustes.orden, "alfabetico");
  assert.equal(validarDatos({ ...datos, ajustes: { orden: "raro" } }).datos.ajustes.orden, "alfabetico");
  // En orden alfabético, agrupar ordena aunque el archivo esté desordenado.
  assert.deepEqual(agrupar(datos, "t-carrefour").map((g) => g.categoria.nombre), ["Almacén", "Lácteos", "Vacía"]);
  // Al pasar a libre, el orden guardado es el que se veía (alfabético).
  let libre = aplicarOperacion(datos, { tipo: "orden", orden: "libre" }).datos;
  assert.equal(libre.ajustes.orden, "libre");
  assert.deepEqual(categoriasDePestania(libre, "t-carrefour").map((c) => c.nombre), ["Almacén", "Lácteos", "Vacía"]);
  // Mover una categoría antes de otra.
  libre = aplicarOperacion(libre, { tipo: "moverCategoria", id: "c3", pestania: "t-carrefour", antesDe: "c2" }).datos;
  assert.deepEqual(categoriasDePestania(libre, "t-carrefour").map((c) => c.nombre), ["Vacía", "Almacén", "Lácteos"]);
  assert.equal(siguienteCategoria(libre, "c3"), "c2");
  // Mover un producto a otro lugar de su categoría, y a otra categoría en un lugar dado.
  libre = aplicarOperacion(libre, { tipo: "mover", id: "p3", categoria: "c2", antesDe: "p2" }).datos;
  assert.deepEqual(agrupar(libre, "t-carrefour")[1].productos.map((p) => p.nombre), ["Azúcar", "Arroz"]);
  assert.equal(siguienteProducto(libre, "p3"), "p2");
  assert.equal(siguienteProducto(libre, "p2"), null);
  libre = aplicarOperacion(libre, { tipo: "mover", id: "p1", categoria: "c2", antesDe: "p2" }).datos;
  assert.deepEqual(agrupar(libre, "t-carrefour")[1].productos.map((p) => p.nombre), ["Azúcar", "Leche descremada", "Arroz"]);
  // Un producto nuevo, o que cambia de categoría al editarlo, va al final.
  const yerba = { id: "p9", nombre: "Yerba", marca: "", cantidad: null, unidad: null, categoria: "c2", estado: "falta", link: "", dia: "" };
  libre = aplicarOperacion(libre, { tipo: "producto", producto: yerba }).datos;
  assert.equal(agrupar(libre, "t-carrefour")[1].productos.at(-1).nombre, "Yerba");
  const azucar = libre.productos.find((p) => p.id === "p3");
  libre = aplicarOperacion(libre, { tipo: "producto", producto: { ...azucar, nombre: "Azúcar común" } }).datos;
  assert.equal(agrupar(libre, "t-carrefour")[1].productos[0].nombre, "Azúcar común", "editar sin cambiar de categoría no lo mueve");
  // Volver a alfabético ordena todo.
  const alfabetico = aplicarOperacion(libre, { tipo: "orden", orden: "alfabetico" }).datos;
  assert.deepEqual(agrupar(alfabetico, "t-carrefour")[0].productos.map((p) => p.nombre), ["Arroz", "Azúcar común", "Leche descremada", "Yerba"]);
  assert.ok(!aplicarOperacion(datos, { tipo: "orden", orden: "otro" }).aplicada);
  // Una copia para otra persona conserva el ajuste.
  assert.equal(copiaDesmarcada(libre).ajustes.orden, "libre");
});

test("mover una categoría entera a otra pestaña", () => {
  const datos = datosDePrueba();
  // Lácteos (con la leche, que tiene links de Carrefour y Día) → Farmacity.
  let paso = aplicarOperacion(datos, { tipo: "moverCategoria", id: "c1", pestania: "t-farmacity" });
  assert.ok(paso.aplicada);
  assert.equal(paso.datos.categorias.find((c) => c.id === "c1").pestania, "t-farmacity");
  assert.deepEqual(productosDePestania(paso.datos, "t-farmacity").map((p) => p.id).sort(), ["p1", "p4"]);
  const leche = paso.datos.productos.find((p) => p.id === "p1");
  assert.equal(leche.link, "");
  assert.equal(leche.dia, "");
  assert.equal(paso.sinLinks, 1);

  // Al deshacer, sus productos recuperan la categoría y los links.
  const vuelta = aplicarOperaciones(paso.datos, [
    { tipo: "moverCategoria", id: "c1", pestania: "t-carrefour" },
    { tipo: "productos", productos: datos.productos.filter((p) => p.categoria === "c1") },
  ]);
  assert.deepEqual(vuelta.rechazadas, []);
  assert.deepEqual(vuelta.datos.productos.find((p) => p.id === "p1"), datos.productos.find((p) => p.id === "p1"));

  // Si la otra pestaña tiene una categoría con el mismo nombre, se juntan.
  const conAlmacen = aplicarOperacion(datos, {
    tipo: "categoria", categoria: { id: "c9", nombre: "almacén", pestania: "t-farmacity" },
  }).datos;
  paso = aplicarOperacion(conAlmacen, { tipo: "moverCategoria", id: "c2", pestania: "t-farmacity" });
  assert.ok(paso.aplicada);
  assert.ok(!paso.datos.categorias.some((c) => c.id === "c2"), "la de origen desaparece");
  assert.deepEqual(paso.datos.productos.filter((p) => p.categoria === "c9").map((p) => p.nombre), ["Arroz", "Azúcar"]);

  // Si un producto ya está en la otra pestaña, no se mueve nada.
  const ibuEnCarrefour = { ...datos.productos[3], id: "p8", categoria: "c3", link: "" };
  const conRepetido = aplicarOperacion(datos, { tipo: "producto", producto: ibuEnCarrefour }).datos;
  paso = aplicarOperacion(conRepetido, { tipo: "moverCategoria", id: "c3", pestania: "t-farmacity" });
  assert.ok(!paso.aplicada);
  assert.match(paso.motivo, /ya está en Farmacity/);

  assert.ok(!aplicarOperacion(datos, { tipo: "moverCategoria", id: "zz", pestania: "t-farmacity" }).aplicada);
  assert.ok(!aplicarOperacion(datos, { tipo: "moverCategoria", id: "c1", pestania: "t-zz" }).aplicada);
});

test("varios estados a la vez (desmarcar todo y deshacer)", () => {
  const datos = datosDePrueba();
  const marcados = productosDePestania(datos, "t-carrefour").filter((p) => p.estado !== "no_falta");
  const desmarcar = { tipo: "estados", cambios: marcados.map(({ id }) => ({ id, estado: "no_falta" })) };
  const paso = aplicarOperacion(datos, desmarcar);
  assert.ok(paso.aplicada);
  assert.deepEqual(contar(productosDePestania(paso.datos, "t-carrefour")), { todo: 3, faltan: 0, urgentes: 0 });
  assert.equal(contar(productosDePestania(paso.datos, "t-farmacity")).faltan, 1, "las otras pestañas no cambian");
  const deshacer = { tipo: "estados", cambios: marcados.map(({ id, estado }) => ({ id, estado })) };
  assert.deepEqual(aplicarOperacion(paso.datos, deshacer).datos, datos);
  // Si la otra compu eliminó uno, el resto se aplica igual.
  const sinLeche = aplicarOperacion(datos, { tipo: "borrarProducto", id: "p1" }).datos;
  assert.equal(contar(productosDePestania(aplicarOperacion(sinLeche, desmarcar).datos, "t-carrefour")).faltan, 0);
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
  assert.equal(datos.productos.length, 3);
  assert.equal(datos.productos.find((p) => p.id === "p2").estado, "falta");
  assert.equal(datos.productos.find((p) => p.id === "p1").categoria, "c3");
  assert.equal(rechazadas.length, 1);
  assert.match(rechazadas[0].motivo, /ya no existe/);
});

test("agrupar ordena las categorías de una pestaña y sus productos", () => {
  const datos = aplicarOperacion(datosDePrueba(), { tipo: "mover", id: "p1", categoria: "c2" }).datos;
  const grupos = agrupar(datos, "t-carrefour");
  assert.deepEqual(grupos.map((g) => g.categoria.nombre), ["Almacén", "Lácteos", "Vacía"]);
  assert.deepEqual(grupos[0].productos.map((p) => p.nombre), ["Arroz", "Azúcar", "Leche descremada"]);
  assert.deepEqual(agrupar(datos, "t-farmacity").map((g) => g.categoria.nombre), ["Remedios"]);
  assert.deepEqual(agrupar(datos, "t-verduleria"), []);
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
  assert.equal(sugerirNombre("Actron Ibuprofeno 400 mg x 20 Cáps", "Actron"), "Ibuprofeno 400 mg");
});

const ARROZ = "https://www.carrefour.com.ar/arroz-largo-fino-gallo-oro-1-kg/p";
const ARROZ_DIA = "https://diaonline.supermercadosdia.com.ar/arroz-largo-fino-gallo-oro-1-kg-123/p";

/** Los datos de prueba, con el link de Carrefour del arroz (p2). */
function conArroz() {
  const inicial = datosDePrueba();
  return aplicarOperacion(inicial, { tipo: "producto", producto: { ...inicial.productos[1], link: ARROZ } }).datos;
}

const aplicar = (datos, operacion) => {
  const resultado = aplicarOperacion(datos, operacion);
  assert.ok(resultado.aplicada, resultado.motivo);
  return resultado.datos;
};
const elArroz = (datos) => datos.productos.find((p) => p.id === "p2");

test("enlaces: carga los links encontrados sin pisar los que cargó la persona", () => {
  const inicial = conArroz();
  const cambios = [
    { id: "p1", campo: "dia", de: "", a: ARROZ_DIA }, // Ya tiene link de Día: no se pisa.
    { id: "p2", campo: "dia", de: "", a: ARROZ_DIA },
    { id: "p4", campo: "dia", de: "", a: ARROZ_DIA }, // Farmacity no compara con Día.
    { id: "p3", campo: "dia", de: "", a: "https://evil.example.com/x/p" }, // No es de Día.
    { id: "p1", campo: "link", de: LECHE, a: "https://www.carrefour.com.ar/leche-nueva-1-l/p" }, // La tienda lo movió.
    { id: "p2", campo: "nombre", de: "Arroz", a: "Otro" }, // Campo que no es un link.
    { id: "no-existe", campo: "dia", de: "", a: ARROZ_DIA },
    null,
  ];
  const datos = aplicar(inicial, { tipo: "enlaces", cambios });
  assert.deepEqual(datos.productos.map((p) => p.dia), [LECHE_DIA, ARROZ_DIA, "", ""]);
  assert.equal(datos.productos[0].link, "https://www.carrefour.com.ar/leche-nueva-1-l/p");
  assert.equal(elArroz(datos).nombre, "Arroz");
  assert.equal(elArroz(inicial).dia, "", "no cambia los datos originales");
  assert.equal(aplicarOperacion(datos, { tipo: "enlaces", cambios: "basura" }).aplicada, false);
});

test("un link de Día que se quita queda descartado; si se vuelve a poner, no", () => {
  const conDia = aplicar(conArroz(), { tipo: "enlaces", cambios: [{ id: "p2", campo: "dia", de: "", a: ARROZ_DIA }] });
  assert.equal(elArroz(conDia).noDia, undefined);
  // Al deshacer.
  const sinDia = aplicar(conDia, { tipo: "enlaces", cambios: [{ id: "p2", campo: "dia", de: ARROZ_DIA, a: "" }] });
  assert.deepEqual([elArroz(sinDia).dia, elArroz(sinDia).noDia], ["", [ARROZ_DIA]]);
  // Al borrarlo en el formulario (que no conoce `noDia`), y se conserva al leer el archivo.
  const delFormulario = { ...elArroz(conDia), dia: "" };
  const borrado = aplicar(conDia, { tipo: "producto", producto: delFormulario });
  assert.deepEqual(elArroz(validarDatos(borrado).datos).noDia, [ARROZ_DIA]);
  const renombrado = aplicar(borrado, { tipo: "producto", producto: { ...delFormulario, nombre: "Arroz fino" } });
  assert.deepEqual(elArroz(renombrado).noDia, [ARROZ_DIA]);
  // Si la persona lo pone a mano, deja de estar descartado.
  const repuesto = aplicar(renombrado, { tipo: "producto", producto: { ...delFormulario, dia: ARROZ_DIA } });
  assert.deepEqual([elArroz(repuesto).dia, elArroz(repuesto).noDia], [ARROZ_DIA, undefined]);
});

test("descartar un parecido de Día", () => {
  const datos = aplicar(conArroz(), { tipo: "descartarDia", id: "p2", link: ARROZ_DIA });
  assert.deepEqual(elArroz(datos).noDia, [ARROZ_DIA]);
  assert.equal(aplicarOperacion(datos, { tipo: "descartarDia", id: "p2", link: "https://evil.example.com/x/p" }).aplicada, false);
  assert.equal(aplicarOperacion(datos, { tipo: "descartarDia", id: "p99", link: ARROZ_DIA }).aplicada, false);
});

test("las tarjetas y los programas que tiene la persona", () => {
  const datos = datosDePrueba();
  assert.equal(datos.ajustes.programas, undefined, "todavía no los eligió");
  const elegir = (programas) => aplicarOperacion(datos, { tipo: "programas", programas });
  const { datos: con } = elegir(["Tu Farmacity", "Tarjeta Carrefour", "Otra"]);
  assert.deepEqual(con.ajustes, { orden: "alfabetico", programas: ["Tarjeta Carrefour", "Tu Farmacity"] });
  assert.deepEqual(validarDatos(con).datos.ajustes, con.ajustes, "se guardan con la lista");
  assert.deepEqual(elegir([]).datos.ajustes.programas, []);
  assert.ok(!elegir("todas").aplicada);
  assert.equal(copiaDesmarcada(con).ajustes.programas, undefined, "la copia es para otra persona");
});

test("la categoría que se sugiere: donde están los productos del rubro más parecido", () => {
  const conocidos = [
    { rubro: "1/7/70", categoria: "lacteos" },
    { rubro: "1/7/70", categoria: "lacteos" },
    { rubro: "1/7/71", categoria: "lacteos" },
    { rubro: "1/8/80", categoria: "congelados" },
    { rubro: "2/20", categoria: "almacen" },
  ];
  assert.equal(sugerirCategoria("1/7/70", conocidos), "lacteos");
  assert.equal(sugerirCategoria("1/7/79", conocidos), "lacteos");
  assert.equal(sugerirCategoria("2/21/210", conocidos), "almacen");
  assert.equal(sugerirCategoria("1/9", conocidos), "lacteos", "tres de cuatro");
  assert.equal(sugerirCategoria("1/9", conocidos.slice(1)), "", "están repartidos");
  assert.equal(sugerirCategoria("3/30", conocidos), "", "ninguno se parece");
  assert.equal(sugerirCategoria("", conocidos), "");
  assert.equal(sugerirCategoria("1/7", []), "");
});
