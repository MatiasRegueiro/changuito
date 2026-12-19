import assert from "node:assert/strict";
import { test } from "node:test";

import {
  estadoDePrecios,
  linksDeDiaEncontrados,
  masBarata,
  resumir,
  validarPrecios,
} from "../docs/js/precios.js";

const CARREFOUR = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p";
const DIA = "https://diaonline.supermercadosdia.com.ar/leche-descremada-las-3-ninas-larga-vida-1-lt-58462/p";

// Lo que escribe el lector de precios (ver changuito-datos/tests).
const PRECIOS = {
  version: 1,
  actualizado: "2026-12-02T10:00:00Z",
  links: {
    [CARREFOUR]: {
      tienda: "carrefour", nombre: "Leche descremada larga vida Las tres niñas 1 l.",
      marca: "Las Tres Niñas", cantidad: 1, unidad: "L", precio: 2980, precio_lista: 2980,
      disponible: true, consultado: "2026-12-02T10:00:00Z", ultimo_ok: "2026-12-02T10:00:00Z", error: null,
      promos: [
        { etiqueta: "15% off", detalle: "Tarjeta Carrefour 15%", minimo: 1, factor: 0.85, condicion: "con Mi Carrefour", maximo: null, aplicada: false },
        { etiqueta: "3x2", detalle: "PROMO-3x2 Max 24 unidades", minimo: 3, factor: 2 / 3, condicion: "", maximo: 24, aplicada: false },
      ],
    },
    [DIA]: {
      tienda: "dia", nombre: "Leche", marca: "", precio: 2235, precio_lista: 2979, disponible: true,
      consultado: "2026-12-02T10:00:00Z", error: null,
      promos: [{ etiqueta: "25% off", detalle: "25% off", minimo: 1, factor: 0.75, condicion: "" }],
    },
    "https://evil.example.com/x/p": { tienda: "carrefour", precio: 1 },
    [`${CARREFOUR}?x=1`]: { tienda: "carrefour", precio: 1 },
  },
};

test("validarPrecios descarta links ajenos o no normalizados", () => {
  const precios = validarPrecios(PRECIOS);
  assert.deepEqual([...precios.links.keys()], [CARREFOUR, DIA]);
  assert.equal(precios.actualizado, "2026-12-02T10:00:00Z");
  assert.deepEqual(validarPrecios("basura").links.size, 0);
});

test("resumen de Carrefour: 3x2 por unidad y promo con condición aparte", () => {
  const resumen = resumir(validarPrecios(PRECIOS).links.get(CARREFOUR));
  assert.equal(resumen.precio, 2980);
  assert.equal(resumen.descuento, 0);
  const [programa, tresPorDos] = resumen.promos;
  assert.equal(programa.condicion, "con Mi Carrefour");
  assert.equal(programa.porUnidad, 2533);
  assert.equal(tresPorDos.condicion, "");
  assert.equal(tresPorDos.maximo, 24);
  assert.equal(tresPorDos.porUnidad, 1986.67);
  assert.equal(resumen.mejor, 2980, "se compara el precio de una unidad, sin promos");
});

test("resumen de Día: la rebaja ya incluida no se descuenta dos veces", () => {
  const resumen = resumir(validarPrecios(PRECIOS).links.get(DIA));
  assert.equal(resumen.descuento, 25);
  assert.ok(resumen.promos[0].aplicada);
  assert.equal(resumen.promos[0].porUnidad, null);
  assert.equal(resumen.mejor, 2235);
});

test("comparar tiendas", () => {
  const precios = validarPrecios(PRECIOS);
  const carrefour = resumir(precios.links.get(CARREFOUR));
  const dia = resumir(precios.links.get(DIA));
  assert.equal(masBarata(carrefour, dia), "dia");
  assert.equal(masBarata(dia, carrefour), "principal", "el primero es la tienda de la pestaña");
  assert.equal(masBarata(carrefour, null), null);
  assert.equal(masBarata({ mejor: 100 }, { mejor: 100.5 }), null, "casi iguales");
  assert.equal(masBarata({ mejor: 120 }, { mejor: 100 }), "dia");
  // Con descuento: el 3x2 de Carrefour (1.986,67 c/u) le gana al precio de Día (2.235).
  assert.equal(masBarata(carrefour, dia, { conDescuento: true }), "principal");
});

test("precio con descuento: la promo que deja el menor precio por unidad", () => {
  const precios = validarPrecios(PRECIOS);
  const carrefour = resumir(precios.links.get(CARREFOUR));
  assert.equal(carrefour.conDescuento.precio, 1986.67);
  assert.equal(carrefour.conDescuento.promo.etiqueta, "3x2");
  // En Día la rebaja ya está en el precio: no hay otra promo que lo baje.
  const dia = resumir(precios.links.get(DIA));
  assert.deepEqual(dia.conDescuento, { precio: 2235, promo: null });
  const sinStock = resumir(validarPrecios({ links: { [CARREFOUR]: { tienda: "carrefour", precio: 0 } } }).links.get(CARREFOUR));
  assert.equal(sinStock.conDescuento, null);
});

test("sin stock, error y datos raros", () => {
  const precios = validarPrecios({
    links: {
      [CARREFOUR]: {
        tienda: "carrefour", precio: 0, precio_lista: 3000, disponible: true,
        error: "La tienda no respondió (timeout).", ultimo_ok: "2026-11-30T10:00:00Z",
        promos: [{ etiqueta: "x", minimo: 0, factor: 2 }, null, { etiqueta: "", minimo: 2, factor: 0.5 }],
        nombre: { malicioso: true },
      },
    },
  });
  const entrada = precios.links.get(CARREFOUR);
  assert.equal(entrada.disponible, false);
  assert.equal(entrada.nombre, "");
  assert.deepEqual(entrada.promos, []);
  const resumen = resumir(entrada);
  assert.equal(resumen.mejor, null);
  assert.match(resumen.error, /no respondió/);
  assert.equal(resumir(null), null);
});

test("promo de Farmacity con su programa de beneficios", () => {
  const link = "https://www.farmacity.com/ibupirac-400-mg-x-12-comp/p";
  const precios = validarPrecios({
    links: {
      [link]: {
        tienda: "farmacity", precio: 3953, precio_lista: 3953, disponible: true,
        promos: [{ etiqueta: "40% off", minimo: 1, factor: 0.6, condicion: "con Tu Farmacity" }],
      },
    },
  });
  const resumen = resumir(precios.links.get(link));
  assert.equal(resumen.mejor, 3953, "la promo con condición no cambia el precio a la vista");
  assert.equal(resumen.promos[0].porUnidad, 2371.8);
  assert.ok(!resumen.promos[0].aplicada);
});

test("estadoDePrecios cuenta links y errores", () => {
  const productos = [
    { link: CARREFOUR, dia: DIA },
    { link: "", dia: "" },
  ];
  const precios = validarPrecios({ links: { [DIA]: { tienda: "dia", precio: 1, error: "falló" } } });
  const estado = estadoDePrecios(productos, precios);
  assert.equal(estado.conLink, 2);
  assert.equal(estado.conError, 1);
  assert.deepEqual(estado.fallidos, [{ producto: productos[0], tienda: "dia", error: "falló" }]);
});

test("lo que encontró el lector en Día (por código de barras)", () => {
  const ARROZ = "https://www.carrefour.com.ar/arroz-largo-fino-gallo-oro-1-kg/p";
  const YERBA = "https://www.carrefour.com.ar/yerba-mate-playadito-suave-1-kg/p";
  const FIDEOS = "https://www.carrefour.com.ar/fideos-tirabuzon-matarazzo-500-g/p";
  const MALO = "https://www.carrefour.com.ar/malo-1-kg/p";
  const ficha = { tienda: "carrefour", precio: 100, disponible: true };
  const precios = validarPrecios({
    version: 1,
    links: {
      [CARREFOUR]: { ...ficha, equivalente_dia: DIA },
      [ARROZ]: { ...ficha, equivalente_dia: "" }, // Día no lo tiene.
      [YERBA]: { ...ficha }, // Todavía no se buscó (o la búsqueda falló).
      [FIDEOS]: { ...ficha, equivalente_dia: DIA },
      [MALO]: { ...ficha, equivalente_dia: "https://evil.example.com/x/p" },
    },
  });
  assert.equal(precios.links.get(CARREFOUR).equivalenteDia, DIA);
  assert.equal(precios.links.get(ARROZ).equivalenteDia, "");
  assert.equal(precios.links.get(YERBA).equivalenteDia, null);
  assert.equal(precios.links.get(MALO).equivalenteDia, "", "un link ajeno no se usa");

  const productos = [
    { id: "p1", link: CARREFOUR, dia: "" },
    { id: "p2", link: ARROZ, dia: "" },
    { id: "p3", link: YERBA, dia: "" },
    { id: "p4", link: FIDEOS, dia: "https://diaonline.supermercadosdia.com.ar/otro-1/p" }, // Ya tiene: no se toca.
    { id: "p5", link: "", dia: "" },
    { id: "p6", link: MALO, dia: "" },
  ];
  assert.deepEqual(linksDeDiaEncontrados(productos, precios), [{ id: "p1", dia: DIA }]);
  assert.deepEqual(linksDeDiaEncontrados(productos, validarPrecios(null)), []);
});
