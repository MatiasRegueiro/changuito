// Carrito: cuánto cuesta comprar los productos marcados de una pestaña, con
// las promos de la tienda. Las promos por cantidad (3x2, 2do al 50%...) y las
// rebajas valen siempre; las que piden pagar con una tarjeta o tener el
// programa de la tienda (Tu Farmacity, Mi Carrefour...), solo si se eligen.
//
// Las cantidades no son parte de la lista: las guarda cada compu (ver
// app.js) hasta que el producto se desmarca.

import { resumir } from "./precios.js";

export const CANTIDAD_MAXIMA = 99;

export function cantidadValida(valor) {
  const numero = Number.parseInt(valor, 10);
  return Number.isInteger(numero) ? Math.min(Math.max(numero, 1), CANTIDAD_MAXIMA) : 1;
}

function redondear(valor) {
  return Math.round(valor * 100) / 100;
}

/** Lo que cuestan `cantidad` unidades con una promo (respeta su mínimo y su máximo). */
function costoConPromo(precio, cantidad, { minimo, factor, maximo }) {
  const alcanzadas = maximo ? Math.min(cantidad, maximo) : cantidad;
  const conPromo = Math.floor(alcanzadas / minimo) * minimo;
  return conPromo * precio * factor + (cantidad - conPromo) * precio;
}

/**
 * Lo que cuestan `cantidad` unidades con la promo que más conviene:
 * { sinPromo, total, ahorro, promo, sugerencia } o null si no hay precio
 * (o no hay stock). `sugerencia` = { faltan, promo }: cuántas unidades más
 * hacen falta para una promo por cantidad que todavía no se aplica.
 */
export function costoEnCarrito(resumen, cantidad, { conCondicion = false } = {}) {
  if (!resumen?.disponible || !resumen.precio) return null;
  const { precio } = resumen;
  const sinPromo = precio * cantidad;
  const usables = resumen.promos.filter((promo) => !promo.aplicada && (conCondicion || !promo.condicion));
  let mejor = { total: sinPromo, promo: null };
  for (const promo of usables) {
    const total = costoConPromo(precio, cantidad, promo);
    if (total < mejor.total - 0.005) mejor = { total, promo };
  }
  let sugerencia = null;
  if (!mejor.promo) {
    // La promo por cantidad más cercana que todavía no alcanza (sin pasar su máximo).
    for (const promo of usables) {
      if (promo.minimo <= 1) continue;
      const faltan = promo.minimo - (cantidad % promo.minimo);
      const conMas = cantidad + faltan;
      if (promo.maximo && conMas > promo.maximo) continue;
      if (conMas > CANTIDAD_MAXIMA || (sugerencia && sugerencia.faltan <= faltan)) continue;
      sugerencia = { faltan, promo };
    }
  }
  const total = redondear(mejor.total);
  return { sinPromo: redondear(sinPromo), total, ahorro: redondear(sinPromo - total), promo: mejor.promo, sugerencia };
}

/**
 * El carrito de una pestaña: los productos marcados de `productos` (en el
 * orden en que se ven), o solo los urgentes, con su cantidad y su costo.
 * { items: [{ producto, cantidad, costo }], total, sinPromo, ahorro, sinPrecio }.
 * `opciones`: { conCondicion, soloUrgentes }.
 */
export function armarCarrito(productos, precios, cantidades, opciones = {}) {
  const items = [];
  let total = 0;
  let sinPromo = 0;
  let sinPrecio = 0;
  for (const producto of productos) {
    if (producto.estado === "no_falta" || (opciones.soloUrgentes && producto.estado !== "urgente")) continue;
    const cantidad = cantidadValida(cantidades[producto.id] ?? 1);
    const entrada = producto.link ? precios.links.get(producto.link) ?? null : null;
    const costo = costoEnCarrito(resumir(entrada), cantidad, opciones);
    items.push({ producto, cantidad, costo });
    if (costo) {
      total += costo.total;
      sinPromo += costo.sinPromo;
    } else {
      sinPrecio += 1;
    }
  }
  return { items, total: redondear(total), sinPromo: redondear(sinPromo), ahorro: redondear(sinPromo - total), sinPrecio };
}

/** Deja solo las cantidades de productos que siguen marcados (al desmarcar, se olvida). */
export function limpiarCantidades(cantidades, productos) {
  const marcados = new Set(productos.filter((p) => p.estado !== "no_falta").map((p) => p.id));
  return Object.fromEntries(
    Object.entries(cantidades ?? {})
      .filter(([id]) => marcados.has(id))
      .map(([id, cantidad]) => [id, cantidadValida(cantidad)]),
  );
}
