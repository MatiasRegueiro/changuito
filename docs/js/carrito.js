// Carrito: cuánto cuesta comprar los productos marcados de una pestaña, con
// las promos de la tienda. Las promos por cantidad (3x2, 2do al 50%...) y las
// rebajas valen siempre; las que piden pagar con una tarjeta o tener el
// programa de la tienda (Tu Farmacity, Mi Carrefour...), solo si se eligen.
//
// Las cantidades son unidades enteras o, para lo que se vende por kilo, kilos (de a
// los que vende la tienda). No son parte de la lista: las guarda cada dispositivo
// (ver app.js) hasta que el producto se desmarca.

import { resumir } from "./precios.js";
import { redondear } from "./utiles.js";

const VECES_COMO_MUCHO = 99;

/**
 * La cantidad que se puede comprar más parecida a `valor` ("2", "0,9"): de a una
 * unidad o, por kilo, de a `paso`. Si no se entiende, la más parecida a 1.
 */
export function cantidadValida(valor, paso = 1) {
  const cantidad = Number(String(valor).replace(",", "."));
  const veces = Math.round((Number.isFinite(cantidad) ? cantidad : 1) / paso);
  return Number((Math.min(Math.max(veces, 1), VECES_COMO_MUCHO) * paso).toFixed(3));
}

export function cantidadMaxima(paso = 1) {
  return cantidadValida(Number.MAX_SAFE_INTEGER, paso);
}

/** Lo que cuesta `cantidad` con una promo (respeta su mínimo y su máximo). */
function costoConPromo(precio, cantidad, { minimo, factor, maximo }) {
  const alcanzadas = maximo ? Math.min(cantidad, maximo) : cantidad;
  const conPromo = minimo > 1 ? Math.floor(alcanzadas / minimo) * minimo : alcanzadas;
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
  if (!mejor.promo && !resumen.paso) {
    // La promo por cantidad más cercana que todavía no alcanza (sin pasar su máximo).
    for (const promo of usables) {
      if (promo.minimo <= 1) continue;
      const faltan = promo.minimo - (cantidad % promo.minimo);
      const conMas = cantidad + faltan;
      if (promo.maximo && conMas > promo.maximo) continue;
      if (conMas > cantidadMaxima() || (sugerencia && sugerencia.faltan <= faltan)) continue;
      sugerencia = { faltan, promo };
    }
  }
  const total = redondear(mejor.total);
  return { sinPromo: redondear(sinPromo), total, ahorro: redondear(sinPromo - total), promo: mejor.promo, sugerencia };
}

/**
 * El carrito de una pestaña: los productos marcados de `productos` (en el
 * orden en que se ven), o solo los urgentes, con su cantidad y su costo.
 * { items: [{ producto, cantidad, paso, costo }], total, sinPromo, ahorro };
 * `costo` es null si no hay precio o stock (no se suma), y `paso`, si no se vende
 * por kilo. `opciones`: { conCondicion, soloUrgentes, programas (ver resumir) }.
 */
export function armarCarrito(productos, precios, cantidades, opciones = {}) {
  const items = [];
  let total = 0;
  let sinPromo = 0;
  for (const producto of productos) {
    if (producto.estado === "no_falta" || (opciones.soloUrgentes && producto.estado !== "urgente")) continue;
    const resumen = resumir(precios.links.get(producto.link), opciones);
    const paso = resumen?.paso ?? null;
    const cantidad = cantidadValida(cantidades[producto.id] ?? 1, paso ?? 1);
    const costo = costoEnCarrito(resumen, cantidad, opciones);
    items.push({ producto, cantidad, paso, costo });
    if (costo) {
      total += costo.total;
      sinPromo += costo.sinPromo;
    }
  }
  return { items, total: redondear(total), sinPromo: redondear(sinPromo), ahorro: redondear(sinPromo - total) };
}

/** Deja solo las cantidades de productos que siguen marcados (al desmarcar, se olvida). */
export function limpiarCantidades(cantidades, productos) {
  const marcados = new Set(productos.filter((p) => p.estado !== "no_falta").map((p) => p.id));
  return Object.fromEntries(
    Object.entries(cantidades ?? {}).filter(([id, cantidad]) => marcados.has(id) && Number.isFinite(cantidad)),
  );
}
