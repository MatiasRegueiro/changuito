// Precios: lectura de precios.json (lo escribe el lector de precios en
// GitHub Actions con datos de las tiendas) y cálculo de lo que se paga con
// cada promoción. Todo lo que viene de las tiendas se valida acá antes de
// mostrarlo, y en la pantalla se muestra siempre como texto.

import { esEnlaceNormalizado } from "./enlaces.js";
import { limpiar, UNIDADES } from "./texto.js";

const PRECIO_MAXIMO = 100_000_000;
const LARGO_TEXTO = 200;
// Diferencia mínima para decir que una tienda es más barata que la otra.
const DIFERENCIA_MINIMA = 0.01;

/** Valida precios.json y devuelve { actualizado, links: Map<link, entrada> }. */
export function validarPrecios(crudo) {
  const fuente = crudo && typeof crudo === "object" ? crudo : {};
  const links = new Map();
  const entradas = fuente.links && typeof fuente.links === "object" ? fuente.links : {};
  for (const [link, entrada] of Object.entries(entradas)) {
    const tienda = entrada?.tienda;
    if (!esEnlaceNormalizado(link, tienda)) continue;
    links.set(link, entradaValida(entrada, tienda));
  }
  return { actualizado: fecha(fuente.actualizado), links };
}

function entradaValida(entrada, tienda) {
  const precio = numero(entrada.precio);
  return {
    tienda,
    nombre: texto(entrada.nombre),
    marca: texto(entrada.marca),
    cantidad: numero(entrada.cantidad) || null,
    unidad: UNIDADES.includes(entrada.unidad) ? entrada.unidad : null,
    precio,
    precioLista: Math.max(numero(entrada.precio_lista), precio),
    disponible: entrada.disponible === true && precio > 0,
    promos: (Array.isArray(entrada.promos) ? entrada.promos : []).map(promoValida).filter(Boolean),
    consultado: fecha(entrada.consultado),
    ultimoOk: fecha(entrada.ultimo_ok),
    error: entrada.error ? texto(entrada.error) || "Error desconocido." : "",
  };
}

function promoValida(promo) {
  const minimo = Number(promo?.minimo);
  const factor = Number(promo?.factor);
  const etiqueta = texto(promo?.etiqueta).slice(0, 30);
  if (!etiqueta || !Number.isInteger(minimo) || minimo < 1 || minimo > 99) return null;
  if (!(factor > 0 && factor <= 1)) return null;
  return {
    etiqueta,
    detalle: texto(promo.detalle),
    minimo,
    factor,
    condicion: texto(promo.condicion).slice(0, 40),
    maximo: Number.isInteger(promo.maximo) && promo.maximo >= minimo && promo.maximo <= 999 ? promo.maximo : null,
    aplicada: promo.aplicada === true,
  };
}

function numero(valor) {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 && n < PRECIO_MAXIMO ? n : 0;
}

function texto(valor) {
  return typeof valor === "string" ? limpiar(valor).slice(0, LARGO_TEXTO) : "";
}

function fecha(valor) {
  return typeof valor === "string" && !Number.isNaN(Date.parse(valor)) ? valor : "";
}

/**
 * Resume una entrada para mostrarla:
 * - `descuento`: % de rebaja directa (el precio publicado ya la incluye).
 * - `promos`: promociones por cantidad o con condición (tarjeta, programa de
 *   la tienda), con lo que se paga por unidad llevando la cantidad mínima
 *   (`porUnidad`).
 * - `mejor`: el precio de una unidad (el que se muestra), para comparar
 *   tiendas. Las promos por cantidad o con condición no cuentan: dependen de
 *   cuánto se lleve o de cómo se pague.
 */
export function resumir(entrada) {
  if (!entrada) return null;
  const { precio, precioLista } = entrada;
  const descuento = precio > 0 && precioLista > precio
    ? Math.round((1 - precio / precioLista) * 100)
    : 0;
  const promos = entrada.promos.map((promo) => {
    const yaIncluida =
      promo.aplicada ||
      (!promo.condicion && promo.minimo === 1 && descuento > 0 &&
        Math.abs((1 - promo.factor) * 100 - descuento) <= 1);
    return {
      ...promo,
      aplicada: yaIncluida,
      porUnidad: yaIncluida || precio <= 0 ? null : redondear(precio * promo.factor),
    };
  });
  return {
    precio,
    precioLista,
    descuento,
    disponible: entrada.disponible,
    promos,
    mejor: entrada.disponible ? precio : null,
    error: entrada.error,
    consultado: entrada.consultado,
    ultimoOk: entrada.ultimoOk,
  };
}

function redondear(valor) {
  return Math.round(valor * 100) / 100;
}

/** "principal", "dia" o null si no se puede comparar o salen casi lo mismo. */
export function masBarata(principal, dia) {
  if (!principal?.mejor || !dia?.mejor) return null;
  const diferencia = (principal.mejor - dia.mejor) / Math.max(principal.mejor, dia.mejor);
  if (Math.abs(diferencia) < DIFERENCIA_MINIMA) return null;
  return diferencia < 0 ? "principal" : "dia";
}

/** Cuántos links tienen los productos y cuántos no se pudieron actualizar. */
export function estadoDePrecios(productos, precios) {
  let conLink = 0;
  let conError = 0;
  for (const producto of productos) {
    for (const link of [producto.link, producto.dia]) {
      if (!link) continue;
      conLink += 1;
      if (precios.links.get(link)?.error) conError += 1;
    }
  }
  return { conLink, conError };
}
