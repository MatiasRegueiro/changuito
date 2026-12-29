// La celda de precio de un producto: el precio (con link a la tienda) y, si
// hay rebajas, promos o un aviso, un ícono que abre el detalle en un globo.

import { NOMBRE_TIENDA } from "../enlaces.js";
import { nombreCortoDePromo, precioElegido, precioPorMedida } from "../precios.js";
import {
  diaYMes,
  enumerar,
  formatearFechaCon,
  formatearPorMedida,
  formatearPrecio,
  formatearPrecioRedondo,
} from "../texto.js";
import { $, cerrarAlDeslizar, crear, icono, mostrarGlobo } from "./dom.js";

const DEMORA = 300; // ms con el mouse encima antes de mostrar el detalle

const detalles = new WeakMap(); // Celda → líneas de su detalle.

const DIAS = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábados", "domingos"];

/** "3x2: llevando 3, $ 1.987 c/u (máximo 24, hasta el 7/1)". */
function lineaDePromo(promo) {
  const cual = promo.condicion ? `${promo.etiqueta.replace(/ off$/, "")} ${promo.condicion}` : promo.etiqueta;
  const precio = formatearPrecioRedondo(promo.porUnidad);
  const cuanto = promo.minimo > 1 ? `llevando ${promo.minimo}, ${precio} c/u` : precio;
  const limites = [
    promo.maximo ? `máximo ${promo.maximo}` : "",
    promo.dias.length ? `solo los ${enumerar(promo.dias.map((dia) => DIAS[dia - 1]))}` : "",
    promo.hasta ? `hasta el ${diaYMes(promo.hasta)}` : "",
  ].filter(Boolean);
  return `${cual}: ${cuanto}${limites.length ? ` (${limites.join(", ")})` : ""}`;
}

/**
 * Lo que dice el detalle de un precio, una línea por dato: la rebaja, la mejor
 * promo que vale para todos, la mejor con tarjeta o programa (solo si conviene
 * más) y si no se pudo actualizar.
 */
export function lineasDeDetalle(resumen, { conDescuento = false } = {}) {
  const lineas = [];
  if (resumen.disponible) {
    if (resumen.descuento) {
      const condicion = resumen.condicion && ` ${resumen.condicion}`;
      lineas.push(`${resumen.descuento}% de rebaja${condicion}: antes ${formatearPrecio(resumen.precioLista)}`);
    }
    if (conDescuento && resumen.conDescuento.promo) lineas.push(`Sin promos: ${formatearPrecio(resumen.precio)}`);
    const { general, conCondicion } = resumen.mejoresPromos;
    for (const promo of [general, conCondicion]) if (promo) lineas.push(lineaDePromo(promo));
  }
  if (resumen.error) {
    const desde = resumen.ultimoOk ? `: es el precio ${formatearFechaCon(resumen.ultimoOk)}` : "";
    lineas.push(`No se pudo actualizar${desde}`);
  }
  return lineas;
}

/**
 * Dibuja el precio en `celda` (recién creada). `opciones`: { link, resumen,
 * tienda, esMasBarata, porMedida (mostrar el precio por kilo o litro),
 * conDescuento, cambio (el precio cambió en la última actualización) }.
 */
export function pintarPrecio(celda, opciones) {
  const { link, resumen, tienda, esMasBarata, porMedida, conDescuento, cambio } = opciones;
  if (!link) return;
  const nombreTienda = NOMBRE_TIENDA[tienda];
  const elegido = precioElegido(resumen, conDescuento);
  const promo = conDescuento ? resumen?.conDescuento?.promo : null;
  let texto = "sin precio"; // Todavía no se consultó, o nunca se pudo.
  // El precio con promo es un cálculo: sin centavos.
  if (elegido) texto = promo ? formatearPrecioRedondo(elegido) : formatearPrecio(elegido);
  else if (resumen?.ultimoOk) texto = "sin stock";

  const monto = crear("a", {
    clase: "monto",
    texto,
    atributos: {
      href: link,
      target: "_blank",
      rel: "noopener noreferrer",
      "aria-label": `${nombreTienda}: ${texto}${esMasBarata ? " (más barato)" : ""}`,
    },
  });
  const renglon = crear("span", { clase: "monto-renglon" });
  renglon.append(monto);
  celda.append(renglon);
  celda.classList.toggle("sin-precio", !elegido);
  celda.classList.toggle("mas-barato", esMasBarata);
  celda.classList.toggle("con-descuento", Boolean(promo));
  celda.classList.toggle("cambio", cambio);

  const medida = porMedida && elegido ? precioPorMedida(elegido, resumen) : null;
  if (medida) celda.append(crear("span", { clase: "nota-precio", texto: formatearPorMedida(medida) }));
  if (promo) celda.append(crear("span", { clase: "nota-precio", texto: nombreCortoDePromo(promo) }));
  if (resumen?.viejo) {
    celda.classList.add("precio-viejo");
    celda.append(crear("span", { clase: "nota-precio", texto: formatearFechaCon(resumen.ultimoOk) }));
  }

  const lineas = resumen ? lineasDeDetalle(resumen, { conDescuento }) : [];
  if (!lineas.length) return;
  detalles.set(celda, lineas);
  const ver = crear("button", {
    clase: "ver-precio",
    atributos: { type: "button", "aria-label": `${nombreTienda}. ${lineas.join(". ")}.` },
  });
  ver.append(icono(resumen.error ? "i-aviso" : "i-etiqueta"));
  renglon.append(ver);
}

/** Muestra el detalle de los precios de `hoja`: al pasar el mouse o al tocar el ícono. */
export function conectarDetalles(hoja) {
  const globo = $("#detalle-precio");
  let espera = 0;

  function mostrar(celda) {
    clearTimeout(espera);
    globo.replaceChildren(...detalles.get(celda).map((texto) => crear("span", { texto })));
    mostrarGlobo(globo, celda);
  }

  hoja.addEventListener("click", (evento) => {
    const boton = evento.target.closest(".ver-precio");
    if (boton) mostrar(boton.closest(".precio"));
  });
  hoja.addEventListener("pointerover", (evento) => {
    if (evento.pointerType !== "mouse") return;
    const celda = evento.target.closest(".precio");
    if (!detalles.has(celda) || celda.contains(evento.relatedTarget)) return;
    clearTimeout(espera);
    espera = setTimeout(mostrar, DEMORA, celda);
  });
  hoja.addEventListener("pointerout", (evento) => {
    if (evento.pointerType !== "mouse" || evento.target.closest(".precio")?.contains(evento.relatedTarget)) return;
    clearTimeout(espera);
    globo.hidePopover();
  });
  cerrarAlDeslizar(globo);
}
