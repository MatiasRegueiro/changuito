// Carrito de la pestaña actual: el botón de arriba a la derecha (con el
// total) y el diálogo con cada producto marcado, su cantidad y su costo con
// las promos de la tienda.

import { armarCarrito, cantidadMaxima, cantidadValida, limpiarCantidades } from "../carrito.js";
import { NOMBRE_TIENDA } from "../enlaces.js";
import { agrupar, contar, descripcion, detalle } from "../modelo.js";
import { nombreCortoDePromo, programasDe } from "../precios.js";
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import {
  enumerar,
  escribirCantidad,
  formatearFechaCon,
  formatearPorMedida,
  formatearPrecio,
  formatearPrecioRedondo,
  plural,
} from "../texto.js";
import { resaltarCambio } from "./animar.js";
import { abrirDialogo, prepararDialogo } from "./dialogos.js";
import { $, $$, clonar, crear } from "./dom.js";

export class DialogoCarrito {
  #dialogo = $("#dialogo-carrito");
  #boton = $("#abrir-carrito");
  #obtener;
  #cantidades;
  #soloUrgentes = leerPreferencia("carritoSoloUrgentes", false) === true;
  #ultimo = {}; // { pestania, total }, para mostrar cuándo cambia el total.
  #dibujado = "";

  /**
   * `obtener()` devuelve { datos, pestania, precios } de lo que se está viendo
   * (o null mientras la lista carga). `cantidades` = { leer(), guardar(valores) }
   * para la lista que se está viendo.
   */
  constructor({ obtener, cantidades }) {
    this.#obtener = obtener;
    this.#cantidades = cantidades;
    prepararDialogo(this.#dialogo);
    this.#boton.addEventListener("click", () => this.abrir());
    const lista = $("#lista-carrito");
    lista.addEventListener("click", (evento) => {
      const boton = evento.target.closest("[data-suma]");
      if (!boton) return;
      const { id, paso } = boton.closest(".item-carrito").dataset;
      const actual = this.#cantidad(id, paso);
      this.#ponerCantidad(id, actual + Number(boton.dataset.suma) * paso, paso);
    });
    lista.addEventListener("change", ({ target }) => {
      const { id, paso } = target.closest(".item-carrito").dataset;
      this.#ponerCantidad(id, target.value, paso);
    });
    for (const boton of $$("[data-cuales]", this.#dialogo)) {
      boton.addEventListener("click", () => {
        this.#soloUrgentes = boton.dataset.cuales === "urgentes";
        guardarPreferencia("carritoSoloUrgentes", this.#soloUrgentes);
        this.actualizar();
      });
    }
    $("#carrito-condicion").addEventListener("change", ({ target }) => {
      guardarPreferencia("carritoCondicion", target.checked);
      this.actualizar();
    });
  }

  abrir() {
    if (!this.#obtener()) return;
    this.#dibujado = "";
    abrirDialogo(this.#dialogo);
    this.actualizar(); // Con el diálogo abierto, también dibuja su contenido.
  }

  #cantidad(id, paso) {
    return cantidadValida(this.#cantidades.leer()[id] ?? 1, paso);
  }

  #ponerCantidad(id, valor, paso) {
    this.#cantidades.guardar({ ...this.#cantidades.leer(), [id]: cantidadValida(valor, paso) });
    this.#dibujado = ""; // Lo escrito («0,7») puede no ser la cantidad que quedó («0,5»).
    this.actualizar();
  }

  /** Si se cuentan las promos con tarjeta o programa: por omisión, cuando la persona dijo cuáles tiene. */
  #conCondicion(programas) {
    return leerPreferencia("carritoCondicion", Boolean(programas)) === true;
  }

  /** Recalcula el total del botón y, si está abierto, el diálogo. */
  actualizar() {
    const actual = this.#obtener();
    if (!actual?.pestania?.tienda) {
      this.#boton.hidden = true;
      if (this.#dialogo.open) this.#dialogo.close();
      return;
    }
    const { datos, pestania, precios } = actual;
    const { programas } = datos.ajustes;
    // Las cantidades de productos que ya no están marcados se olvidan.
    const guardadas = this.#cantidades.leer();
    const cantidades = limpiarCantidades(guardadas, datos.productos);
    if (JSON.stringify(cantidades) !== JSON.stringify(guardadas)) this.#cantidades.guardar(cantidades);

    const productos = agrupar(datos, pestania.id).flatMap((grupo) => grupo.productos);
    const carrito = armarCarrito(productos, precios, cantidades, {
      conCondicion: this.#conCondicion(programas),
      soloUrgentes: this.#soloUrgentes,
      programas,
    });
    const cuales = this.#soloUrgentes ? " (solo urgentes)" : "";
    this.#boton.hidden = false;
    $("#total-carrito").textContent = formatearPrecioRedondo(carrito.total);
    const cambio = this.#ultimo.pestania === pestania.id && this.#ultimo.total !== carrito.total;
    this.#ultimo = { pestania: pestania.id, total: carrito.total };
    if (cambio) for (const id of ["#total-carrito", "#carrito-total"]) resaltarCambio($(id));
    this.#boton.setAttribute(
      "aria-label",
      `Carrito de ${pestania.nombre}${cuales}: ${plural(carrito.items.length, "producto")}, ` +
        formatearPrecioRedondo(carrito.total),
    );
    this.#boton.title = `Carrito de ${pestania.nombre}${cuales}`;
    if (!this.#dialogo.open) return;
    this.#dibujar(carrito, pestania, contar(productos));
    const propios = programasDe(pestania.tienda, programas);
    $("#carrito-programas").hidden = propios.length === 0;
    $("#carrito-condicion").checked = this.#conCondicion(programas);
    $("#carrito-cuales").textContent = `${enumerar(propios)}. Se eligen en Ajustes.`;
    const { actualizado } = precios;
    $("#carrito-fecha").textContent = actualizado ? `Precios ${formatearFechaCon(actualizado)}.` : "";
  }

  #dibujar(carrito, pestania, cuentas) {
    $("#titulo-carrito").textContent = `Carrito de ${pestania.nombre}`;
    $('[data-cuenta-carrito="todos"]', this.#dialogo).textContent = String(cuentas.faltan);
    $('[data-cuenta-carrito="urgentes"]', this.#dialogo).textContent = String(cuentas.urgentes);
    for (const boton of $$("[data-cuales]", this.#dialogo)) {
      boton.setAttribute("aria-pressed", String((boton.dataset.cuales === "urgentes") === this.#soloUrgentes));
    }
    const vacio = $("#carrito-vacio");
    vacio.hidden = carrito.items.length > 0;
    vacio.textContent = this.#soloUrgentes
      ? `No hay productos urgentes en ${pestania.nombre}.`
      : "Marcá lo que falta y acá vas a ver cuánto suma, con las promos de la tienda.";
    $("#pie-carrito").hidden = carrito.items.length === 0;
    const [conPrecio, sinPrecio] = [true, false].map((tiene) => carrito.items.filter(({ costo }) => Boolean(costo) === tiene));
    this.#dibujarProductos(conPrecio);
    this.#dibujarSinPrecio(sinPrecio, NOMBRE_TIENDA[pestania.tienda]);
    $("#carrito-cuantos").textContent = `Total de ${plural(conPrecio.length, "producto")}`;
    $("#carrito-faltantes").textContent = sinPrecio.length ? `${sinPrecio.length} sin precio.` : "";
    for (const renglon of $$(".con-ahorro", this.#dialogo)) renglon.hidden = !carrito.ahorro;
    $("#carrito-sin-promo").textContent = formatearPrecio(carrito.sinPromo);
    $("#carrito-ahorro").textContent = `− ${formatearPrecio(carrito.ahorro)}`;
    $("#carrito-ahorro-corto").textContent = formatearPrecio(carrito.ahorro);
    $("#carrito-total").textContent = formatearPrecio(carrito.total);
  }

  #dibujarProductos(items) {
    // Si no cambió nada no se toca: puede haber una cantidad a medio escribir.
    const firma = JSON.stringify(items);
    if (firma === this.#dibujado) return;
    this.#dibujado = firma;
    // Se recuerda qué tenía el foco para devolvérselo después de redibujar.
    const activo = document.activeElement;
    const conFoco = activo?.closest?.(".item-carrito")?.dataset.id;
    const claseConFoco = ["menos", "mas"].find((clase) => activo?.classList.contains(clase));
    $("#lista-carrito").replaceChildren(...items.map(filaDeProducto));
    if (!conFoco) return;
    const fila = $("#lista-carrito").querySelector(`[data-id="${CSS.escape(conFoco)}"]`);
    const boton = claseConFoco && fila?.querySelector(`.${claseConFoco}:not(:disabled)`);
    (boton || fila?.querySelector("input"))?.focus();
  }

  /** Los que no se pueden sumar, al final y plegados. */
  #dibujarSinPrecio(items, tienda) {
    const caja = $("#carrito-sin-precio");
    caja.hidden = items.length === 0;
    const aclaracion = items.length === 1 ? "no se suma" : "no se suman";
    $("summary", caja).textContent = `${plural(items.length, "producto")} sin precio (${aclaracion})`;
    $("ul", caja).replaceChildren(...items.map(({ producto }) => {
      const fila = crear("li", { texto: `${descripcion(producto)}: ` });
      fila.append(crear("span", { texto: producto.link ? "sin stock o sin precio" : `sin link de ${tienda}` }));
      return fila;
    }));
  }
}

function filaDeProducto({ producto, cantidad, paso, costo }) {
  const fila = clonar("plantilla-item-carrito");
  fila.dataset.id = producto.id;
  fila.dataset.paso = String(paso ?? 1);
  $(".principal", fila).textContent = producto.nombre;
  $(".detalle", fila).textContent = detalle(producto);
  const campo = $("input", fila);
  campo.value = escribirCantidad(cantidad);
  campo.inputMode = paso ? "decimal" : "numeric";
  campo.setAttribute("aria-label", `Cantidad de ${producto.nombre}${paso ? ", en kilos" : ""}`);
  $(".en-kilos", fila).hidden = !paso;
  const deACuanto = paso ? `${escribirCantidad(paso)} kg` : "Uno";
  $(".menos .oculto", fila).textContent = `${deACuanto} menos de ${producto.nombre}`;
  $(".mas .oculto", fila).textContent = `${deACuanto} más de ${producto.nombre}`;
  $(".menos", fila).disabled = cantidad <= (paso ?? 1);
  $(".mas", fila).disabled = cantidad >= cantidadMaxima(paso ?? 1);
  const unidad = costo.sinPromo / cantidad;
  $(".unitario", fila).textContent = paso
    ? formatearPorMedida({ valor: unidad, medida: "kg" })
    : `${formatearPrecio(unidad)} c/u`;
  $(".item-subtotal", fila).textContent = formatearPrecio(costo.total);
  const promo = $(".item-promo", fila);
  if (costo.promo) {
    promo.textContent = `${nombreCortoDePromo(costo.promo)}: ahorrás ${formatearPrecio(costo.ahorro)}`;
  } else if (costo.sugerencia) {
    promo.textContent = `Llevando ${costo.sugerencia.faltan} más: ${nombreCortoDePromo(costo.sugerencia.promo)}`;
    promo.classList.add("item-sugerencia");
  }
  return fila;
}
