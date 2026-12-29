// Precios: lectura de precios.json (lo escribe el lector de precios en
// GitHub Actions con datos de las tiendas) y cálculo de lo que se paga con
// cada promoción. Todo lo que viene de las tiendas se valida acá antes de
// mostrarlo, y en la pantalla se muestra siempre como texto.

import { tiendaDe } from "./enlaces.js";
import { fechaLocal, limpiar, UNIDADES } from "./texto.js";
import { redondear, UN_DIA } from "./utiles.js";

const PRECIO_MAXIMO = 100_000_000;
const RUBRO = /^\d+(?:\/\d+)*$/;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const LARGO_TEXTO = 200;
// Tarjetas y programas de las tiendas que piden algunas promos. En las promos aparecen
// como condición, con un «con» adelante (ver promos.py en el repositorio de datos).
export const PROGRAMAS = Object.freeze({
  "Tarjeta Carrefour": "carrefour",
  "Mi Carrefour": "carrefour",
  "Tu Farmacity": "farmacity",
  "ClubDía": "dia",
});

/** Los de una tienda que tiene la persona (todos, si no los eligió). */
export function programasDe(tienda, programas) {
  return Object.keys(PROGRAMAS).filter((programa) =>
    PROGRAMAS[programa] === tienda && (!programas || programas.includes(programa)));
}

// Diferencia mínima para decir que una tienda es más barata que la otra.
const DIFERENCIA_MINIMA = 0.01;
// Desde cuándo un precio se muestra como viejo (con su fecha).
const DIAS_PRECIO_VIEJO = 3;

/** Valida precios.json y devuelve { actualizado, links: Map<link, entrada> }. */
export function validarPrecios(crudo) {
  const fuente = crudo && typeof crudo === "object" ? crudo : {};
  const actualizado = fecha(fuente.actualizado);
  const links = new Map();
  const entradas = fuente.links && typeof fuente.links === "object" ? fuente.links : {};
  for (const [link, entrada] of Object.entries(entradas)) {
    const tienda = tiendaDe(link);
    if (tienda && entrada && typeof entrada === "object") {
      links.set(link, entradaValida(entrada, tienda, actualizado));
    }
  }
  return { actualizado, links };
}

/** El lector no escribe lo que se puede deducir: por ejemplo, la fecha si es la de `actualizado`. */
function entradaValida(entrada, tienda, actualizado) {
  const precio = numero(entrada.precio);
  const consultado = fecha(entrada.consultado) || actualizado;
  return {
    tienda,
    nombre: texto(entrada.nombre),
    marca: texto(entrada.marca),
    cantidad: numero(entrada.cantidad) || null,
    unidad: UNIDADES.includes(entrada.unidad) ? entrada.unidad : null,
    // Lo que se vende por kilo: de a cuántos (el precio es el de un kilo).
    paso: numero(entrada.paso) || null,
    // Dónde está en la tienda, de lo general a lo particular: "1/7/70".
    rubro: RUBRO.test(entrada.rubro) ? entrada.rubro : "",
    precio,
    precioLista: Math.max(numero(entrada.precio_lista), precio),
    disponible: entrada.disponible === true && precio > 0,
    promos: (Array.isArray(entrada.promos) ? entrada.promos : []).map(promoValida).filter(Boolean),
    consultado,
    ultimoOk: "ultimo_ok" in entrada ? fecha(entrada.ultimo_ok) : consultado,
    error: entrada.error ? texto(entrada.error) || "Error desconocido." : "",
    // Si la tienda movió el producto, su dirección nueva (mismo código de barras).
    reemplazo: linkValido(entrada.reemplazo, tienda),
    // Solo Carrefour: el mismo producto en Día (por código de barras). null: no
    // se buscó; "": Día no lo tiene.
    equivalenteDia: typeof entrada.equivalente_dia === "string" ? linkValido(entrada.equivalente_dia, "dia") : null,
    parecidosDia: parecidosValidos(entrada.parecidos_dia),
  };
}

function linkValido(link, tienda) {
  return typeof link === "string" && tiendaDe(link) === tienda ? link : "";
}

/** Productos de Día parecidos a uno de Carrefour, del más al menos parecido. */
function parecidosValidos(parecidos) {
  return (Array.isArray(parecidos) ? parecidos : [])
    .slice(0, 5)
    .map((crudo) => ({
      link: linkValido(crudo?.link, "dia"),
      nombre: texto(crudo?.nombre),
      marca: texto(crudo?.marca),
      cantidad: numero(crudo?.cantidad) || null,
      unidad: UNIDADES.includes(crudo?.unidad) ? crudo.unidad : null,
      precio: numero(crudo?.precio),
    }))
    .filter(({ link, nombre }) => link && nombre);
}

/**
 * Links que el lector encontró para `productos` y se pueden cargar solos, como
 * cambios de la operación "enlaces": el mismo producto (mismo código de
 * barras) en Día, para los de Carrefour que no lo tienen, y la dirección nueva
 * de los que la tienda movió. `comparables`: ids de los que comparan con Día.
 */
export function linksEncontrados(productos, precios, comparables) {
  const cambios = [];
  for (const { id, link, dia, noDia = [] } of productos) {
    for (const [campo, de] of [["link", link], ["dia", dia]]) {
      const a = precios.links.get(de)?.reemplazo;
      if (a) cambios.push({ id, campo, de, a });
    }
    const equivalente = precios.links.get(link)?.equivalenteDia;
    if (!dia && equivalente && comparables.has(id) && !noDia.includes(equivalente)) {
      cambios.push({ id, campo: "dia", de: "", a: equivalente });
    }
  }
  return cambios;
}

/**
 * Los productos sin link de Día que tienen un parecido para confirmar:
 * [{ producto, parecido }] con el más parecido que no se haya descartado.
 */
export function parecidosPorRevisar(productos, precios) {
  return productos.flatMap((producto) => {
    if (producto.dia || !producto.link) return [];
    const descartados = producto.noDia ?? [];
    const parecido = precios.links.get(producto.link)?.parecidosDia
      .find(({ link }) => !descartados.includes(link));
    return parecido ? [{ producto, parecido }] : [];
  });
}

function promoValida(promo) {
  const minimo = Number(promo?.minimo);
  const factor = Number(promo?.factor);
  const etiqueta = texto(promo?.etiqueta).slice(0, 30);
  if (!etiqueta || !Number.isInteger(minimo) || minimo < 1 || minimo > 99) return null;
  if (!(factor > 0 && factor <= 1)) return null;
  return {
    etiqueta,
    minimo,
    factor,
    condicion: texto(promo.condicion).slice(0, 40),
    maximo: Number.isInteger(promo.maximo) && promo.maximo >= minimo && promo.maximo <= 999 ? promo.maximo : null,
    aplicada: promo.aplicada === true,
    // Cuándo vale: qué días (1 = lunes) y entre qué fechas ("2026-01-07"); vacío = siempre.
    dias: (Array.isArray(promo.dias) ? promo.dias : []).filter((dia) => Number.isInteger(dia) && dia >= 1 && dia <= 7),
    desde: FECHA.test(promo.desde) ? promo.desde : "",
    hasta: FECHA.test(promo.hasta) ? promo.hasta : "",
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

/** true si la promo vale en ese momento (hay de ciertos días o entre ciertas fechas). */
function vale({ dias, desde, hasta }, ahora) {
  const momento = new Date(ahora);
  const hoy = fechaLocal(momento);
  const esElDia = !dias.length || dias.includes(momento.getDay() || 7);
  return esElDia && (!desde || desde <= hoy) && (!hasta || hoy <= hasta);
}

/**
 * Resume una entrada para mostrarla, con las promos que valen ahora y que la
 * persona puede usar: `programas` son las tarjetas y los programas que tiene
 * (ver PROGRAMAS); si no los eligió, se cuentan todas.
 * - `descuento`: % de rebaja directa (el precio publicado ya la incluye), y
 *   `condicion`, lo que hay que tener para esa rebaja ("" si es para todos).
 * - `promos`: promociones por cantidad o con condición, con lo que se paga por
 *   unidad llevando la cantidad mínima (`porUnidad`).
 * - `mejor`: el precio de una unidad sin promos (dependen de cuánto se lleve o
 *   de cómo se pague), para comparar tiendas; null sin stock.
 * - `mejoresPromos`: { general, conCondicion }: la que deja el menor precio por
 *   unidad para cualquiera y la que pide una tarjeta o un programa, si le gana.
 * - `conDescuento`: { precio, promo } con la promo que deja el menor precio
 *   por unidad (promo null si ninguna baja el precio); null sin stock.
 * - `viejo`: hace más de DIAS_PRECIO_VIEJO días que no se puede actualizar.
 */
export function resumir(entrada, { ahora = Date.now(), programas = null } = {}) {
  if (!entrada) return null;
  const laTiene = ({ condicion }) =>
    !condicion || !programas || programas.some((programa) => condicion === `con ${programa}`);
  // Si el precio publicado es solo para quienes tienen un programa, sin él se paga el de lista.
  const incluida = entrada.promos.find((promo) => promo.aplicada && promo.condicion);
  const { precioLista } = entrada;
  const precio = incluida && !laTiene(incluida) ? precioLista : entrada.precio;
  const descuento = precio > 0 && precioLista > precio
    ? Math.round((1 - precio / precioLista) * 100)
    : 0;
  const promos = entrada.promos
    .filter((promo) => laTiene(promo) && vale(promo, ahora))
    .map((promo) => {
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
  const convenientes = promos.filter((p) => p.porUnidad !== null && p.porUnidad < precio);
  const general = laMejor(convenientes.filter((p) => !p.condicion));
  const promo = laMejor(convenientes);
  return {
    precio,
    precioLista,
    descuento,
    condicion: descuento ? incluida?.condicion ?? "" : "",
    disponible: entrada.disponible,
    promos,
    mejor: entrada.disponible ? precio : null,
    mejoresPromos: { general, conCondicion: promo?.condicion ? promo : null },
    conDescuento: entrada.disponible ? { precio: promo?.porUnidad ?? precio, promo } : null,
    error: entrada.error,
    consultado: entrada.consultado,
    ultimoOk: entrada.ultimoOk,
    viejo: ahora - Date.parse(entrada.ultimoOk) > DIAS_PRECIO_VIEJO * UN_DIA,
    cantidad: entrada.cantidad,
    unidad: entrada.unidad,
    paso: entrada.paso,
  };
}

/** La promo que deja el menor precio por unidad (la primera, si empatan). */
function laMejor(promos) {
  return promos.reduce((menor, p) => (menor && menor.porUnidad <= p.porUnidad ? menor : p), null);
}

const MEDIDAS = { g: ["kg", 1000], kg: ["kg", 1], mL: ["L", 1000], L: ["L", 1], u: ["u", 1] };

/**
 * Precio por kilo, litro o unidad: { valor, medida }, o null si no se sabe el
 * tamaño (o es una sola unidad, que no aporta nada).
 */
export function precioPorMedida(precio, { cantidad, unidad }) {
  if (!precio || !cantidad || !MEDIDAS[unidad] || (unidad === "u" && cantidad === 1)) return null;
  const [medida, factor] = MEDIDAS[unidad];
  return { valor: (precio / cantidad) * factor, medida };
}

/** El precio que se compara o se muestra: el de una unidad o, si se pide, con la mejor promo. */
export function precioElegido(resumen, conDescuento) {
  return (conDescuento ? resumen?.conDescuento?.precio : resumen?.mejor) ?? null;
}

/**
 * "principal", "dia" o null si no se puede comparar o salen casi lo mismo.
 * Compara por kilo, litro o unidad si se sabe el tamaño en las dos tiendas (los
 * envases pueden ser distintos); si no, el precio. Con `conDescuento`, usa el
 * precio con la mejor promo de cada tienda.
 */
export function masBarata(principal, dia, { conDescuento = false } = {}) {
  let [a, b] = [principal, dia].map((resumen) => precioElegido(resumen, conDescuento));
  if (!a || !b) return null;
  const [medidaA, medidaB] = [precioPorMedida(a, principal), precioPorMedida(b, dia)];
  if (medidaA && medidaA.medida === medidaB?.medida) [a, b] = [medidaA.valor, medidaB.valor];
  const diferencia = (a - b) / Math.max(a, b);
  if (Math.abs(diferencia) < DIFERENCIA_MINIMA) return null;
  return diferencia < 0 ? "principal" : "dia";
}

/** true si las dos tiendas venden tamaños distintos: conviene ver el precio por medida. */
export function tamaniosDistintos(principal, dia) {
  const [a, b] = [principal, dia].map((resumen) => resumen && precioPorMedida(1, resumen));
  return Boolean(a && b) && a.medida === b.medida && Math.abs(a.valor - b.valor) > a.valor * DIFERENCIA_MINIMA;
}

/** Los links de los productos (sin repetir): los que consulta el lector. */
export function linksDe(productos) {
  return new Set(productos.flatMap(({ link, dia }) => [link, dia].filter(Boolean)));
}

/** Los precios que no se pudieron actualizar: [{ producto, tienda, error }]. */
export function preciosConError(productos, precios) {
  return productos.flatMap((producto) =>
    [producto.link, producto.dia].flatMap((link) => {
      const entrada = precios.links.get(link);
      return entrada?.error ? [{ producto, tienda: entrada.tienda, error: entrada.error }] : [];
    }));
}

/** "3x2", "2do al 50%", "15% con tarjeta", "40% Tu Farmacity". */
export function nombreCortoDePromo(promo) {
  if (!promo.condicion) return promo.etiqueta;
  const condicion = promo.condicion.replace(/^pagando /, "").replace(/^con (?=\p{Lu})/u, "");
  return `${promo.etiqueta.replace(/ off$/, "")} ${condicion}`;
}
