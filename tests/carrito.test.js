import assert from "node:assert/strict";
import { test } from "node:test";

import { armarCarrito, cantidadMaxima, cantidadValida, costoEnCarrito, limpiarCantidades } from "../docs/js/carrito.js";
import { resumir, validarPrecios } from "../docs/js/precios.js";

const LECHE = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p";
const YERBA = "https://www.carrefour.com.ar/yerba-mate-playadito-suave-1-kg/p";
const ARROZ = "https://www.carrefour.com.ar/arroz-largo-fino-gallo-oro-1-kg/p";
const IBU = "https://www.farmacity.com/actron-ibuprofeno-400-mg-x-20-caps/p";

const precios = validarPrecios({
  links: {
    [LECHE]: {
      precio: 3000, precio_lista: 3000, disponible: true,
      promos: [
        { etiqueta: "3x2", minimo: 3, factor: 2 / 3, maximo: 6 },
        { etiqueta: "15% off", minimo: 1, factor: 0.85, condicion: "pagando con tarjeta" },
      ],
    },
    [YERBA]: {
      precio: 5000, precio_lista: 5000, disponible: true,
      promos: [{ etiqueta: "2do al 50%", minimo: 2, factor: 0.75 }],
    },
    [ARROZ]: { precio: 2000, precio_lista: 2000, disponible: false, promos: [] },
    [IBU]: {
      precio: 7340, precio_lista: 7340, disponible: true,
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
  // Al desmarcar un producto, su cantidad se olvida.
  assert.deepEqual(limpiarCantidades({ p1: 3, p4: 5, p9: 2, p2: "basura" }, productos), { p1: 3 });
});

test("cantidades: unidades enteras o, por kilo, de a lo que vende la tienda", () => {
  assert.deepEqual(["2", 2.4, "0", "abc", -3, 500, null].map((v) => cantidadValida(v)), [2, 2, 1, 1, 1, 99, 1]);
  assert.deepEqual(["1", "0,9", "0.75", "0", "abc"].map((v) => cantidadValida(v, 0.2)), [1, 1, 0.8, 0.2, 1]);
  assert.equal(cantidadValida(1, 0.3), 0.9, "lo más parecido a un kilo");
  assert.equal(cantidadMaxima(0.2), 19.8);
});

test("lo que se vende por kilo", () => {
  const link = "https://www.carrefour.com.ar/banana-x-kg/p";
  const conBanana = validarPrecios({
    links: {
      [link]: {
        precio: 2000, disponible: true, cantidad: 1, unidad: "kg", paso: 0.3,
        promos: [
          { etiqueta: "20% off", minimo: 1, factor: 0.8, condicion: "con Tarjeta Carrefour" },
          { etiqueta: "2do al 50%", minimo: 2, factor: 0.75 },
        ],
      },
    },
  });
  const productos = [{ id: "p1", nombre: "Banana", estado: "falta", link }];
  const [item] = armarCarrito(productos, conBanana, {}, { conCondicion: true }).items;
  assert.deepEqual([item.cantidad, item.paso, item.costo.sinPromo, item.costo.total], [0.9, 0.3, 1800, 1440]);
  assert.equal(armarCarrito(productos, conBanana, { p1: 2.1 }).items[0].costo.total, 3200, "2 kg con promo y 100 g sin");
  assert.equal(armarCarrito(productos, conBanana, {}).items[0].costo.sugerencia, null);
});
