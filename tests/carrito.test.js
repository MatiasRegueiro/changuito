import assert from "node:assert/strict";
import { test } from "node:test";

import { armarCarrito, cantidadValida, costoEnCarrito, limpiarCantidades } from "../docs/js/carrito.js";
import { resumir, validarPrecios } from "../docs/js/precios.js";

const LECHE = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p";
const YERBA = "https://www.carrefour.com.ar/yerba-mate-playadito-suave-1-kg/p";
const ARROZ = "https://www.carrefour.com.ar/arroz-largo-fino-gallo-oro-1-kg/p";
const IBU = "https://www.farmacity.com/actron-ibuprofeno-400-mg-x-20-caps/p";

const precios = validarPrecios({
  links: {
    [LECHE]: {
      tienda: "carrefour", precio: 3000, precio_lista: 3000, disponible: true,
      promos: [
        { etiqueta: "3x2", minimo: 3, factor: 2 / 3, condicion: "", maximo: 6 },
        { etiqueta: "15% off", minimo: 1, factor: 0.85, condicion: "pagando con tarjeta" },
      ],
    },
    [YERBA]: {
      tienda: "carrefour", precio: 5000, precio_lista: 5000, disponible: true,
      promos: [{ etiqueta: "2do al 50%", minimo: 2, factor: 0.75, condicion: "" }],
    },
    [ARROZ]: { tienda: "carrefour", precio: 2000, precio_lista: 2000, disponible: false, promos: [] },
    [IBU]: {
      tienda: "farmacity", precio: 7340, precio_lista: 7340, disponible: true,
      promos: [{ etiqueta: "40% off", minimo: 1, factor: 0.6, condicion: "con Tu Farmacity" }],
    },
  },
});
const resumen = (link) => resumir(precios.links.get(link));

test("promos por cantidad: grupos completos, el resto a precio normal y hasta el máximo", () => {
  const una = costoEnCarrito(resumen(LECHE), 1);
  assert.equal(una.total, 3000);
  assert.equal(una.promo, null);
  const tres = costoEnCarrito(resumen(LECHE), 3);
  assert.equal(tres.total, 6000);
  assert.equal(tres.ahorro, 3000);
  assert.equal(tres.promo.etiqueta, "3x2");
  assert.equal(costoEnCarrito(resumen(LECHE), 4).total, 9000, "3 con promo + 1 a precio normal");
  assert.equal(costoEnCarrito(resumen(LECHE), 9).total, 21000, "el 3x2 vale hasta 6 unidades");
  assert.equal(costoEnCarrito(resumen(YERBA), 2).total, 7500);
  assert.equal(costoEnCarrito(resumen(YERBA), 3).total, 12500);
});

test("las promos con tarjeta o programa solo cuentan si se eligen; gana la que más ahorra", () => {
  assert.equal(costoEnCarrito(resumen(LECHE), 1, { conCondicion: true }).total, 2550);
  assert.equal(costoEnCarrito(resumen(LECHE), 3, { conCondicion: true }).promo.etiqueta, "3x2");
  assert.equal(costoEnCarrito(resumen(IBU), 1).total, 7340);
  assert.equal(costoEnCarrito(resumen(IBU), 1, { conCondicion: true }).total, 4404);
});

test("sugerencia: cuántas unidades faltan para una promo por cantidad", () => {
  assert.deepEqual(costoEnCarrito(resumen(LECHE), 2).sugerencia.faltan, 1);
  assert.equal(costoEnCarrito(resumen(LECHE), 3).sugerencia, null, "ya se aplica");
  assert.equal(costoEnCarrito(resumen(LECHE), 6).sugerencia, null);
  assert.equal(costoEnCarrito(resumen(YERBA), 1).sugerencia.promo.etiqueta, "2do al 50%");
});

test("sin precio o sin stock no se suma", () => {
  assert.equal(costoEnCarrito(resumen(ARROZ), 2), null);
  assert.equal(costoEnCarrito(null, 1), null);
});

test("el carrito suma solo los marcados, con sus cantidades", () => {
  const productos = [
    { id: "p1", nombre: "Leche", estado: "falta", link: LECHE },
    { id: "p2", nombre: "Yerba", estado: "urgente", link: YERBA },
    { id: "p3", nombre: "Arroz", estado: "falta", link: ARROZ },
    { id: "p4", nombre: "Fideos", estado: "no_falta", link: "" },
    { id: "p5", nombre: "Pan", estado: "falta", link: "" },
  ];
  const carrito = armarCarrito(productos, precios, { p1: 3, p2: "2", p4: 5 });
  assert.deepEqual(carrito.items.map((i) => [i.producto.id, i.cantidad]), [["p1", 3], ["p2", 2], ["p3", 1], ["p5", 1]]);
  assert.equal(carrito.total, 6000 + 7500);
  assert.equal(carrito.sinPromo, 9000 + 10000);
  assert.equal(carrito.ahorro, 5500);
  assert.deepEqual(carrito.items.filter((i) => !i.costo).map((i) => i.producto.id), ["p3", "p5"], "sin precio");
  const urgentes = armarCarrito(productos, precios, { p1: 3, p2: 2 }, { soloUrgentes: true });
  assert.deepEqual(urgentes.items.map((i) => i.producto.id), ["p2"]);
  assert.equal(urgentes.total, 7500);
  assert.deepEqual(limpiarCantidades({ p1: 3, p4: 5, p9: 2, p2: 500 }, productos), { p1: 3, p2: 99 });
  assert.equal(cantidadValida("0"), 1);
  assert.equal(cantidadValida("abc"), 1);
});
