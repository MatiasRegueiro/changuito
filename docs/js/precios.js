// Precios: lectura de precios.json (lo escribe el lector de precios en
// GitHub Actions) y cálculo de lo que se paga con cada promoción.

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
    conTarjeta: promo.con_tarjeta === true,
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
 * - `promos`: promociones por cantidad o con tarjeta, con lo que se paga por
 *   unidad llevando la cantidad mínima (`porUnidad`).
 * - `mejor`: el menor precio por unidad sin tarjeta, para comparar tiendas.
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
      (!promo.conTarjeta && promo.minimo === 1 && descuento > 0 &&
        Math.abs((1 - promo.factor) * 100 - descuento) <= 1);
    return {
      ...promo,
      aplicada: yaIncluida,
      porUnidad: yaIncluida || precio <= 0 ? null : redondear(precio * promo.factor),
    };
  });
  const candidatos = [precio, ...promos.filter((p) => !p.conTarjeta && p.porUnidad).map((p) => p.porUnidad)];
  return {
    precio,
    precioLista,
    descuento,
    disponible: entrada.disponible,
    promos,
    mejor: entrada.disponible ? Math.min(...candidatos) : null,
    error: entrada.error,
    consultado: entrada.consultado,
    ultimoOk: entrada.ultimoOk,
  };
}

function redondear(valor) {
  return Math.round(valor * 100) / 100;
}

/** "carrefour", "dia" o null si no se puede comparar o salen casi lo mismo. */
export function masBarata(carrefour, dia) {
  if (!carrefour?.mejor || !dia?.mejor) return null;
  const diferencia = (carrefour.mejor - dia.mejor) / Math.max(carrefour.mejor, dia.mejor);
  if (Math.abs(diferencia) < DIFERENCIA_MINIMA) return null;
  return diferencia < 0 ? "carrefour" : "dia";
}

/** Cuántos productos tienen link y cuántos no se pudieron actualizar. */
export function estadoDePrecios(datos, precios) {
  let conLink = 0;
  let conError = 0;
  for (const producto of datos.productos) {
    for (const link of [producto.carrefour, producto.dia]) {
      if (!link) continue;
      conLink += 1;
      if (precios.links.get(link)?.error) conError += 1;
    }
  }
  return { conLink, conError };
}
