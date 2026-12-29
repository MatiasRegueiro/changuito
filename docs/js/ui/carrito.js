// Carrito de la pestaña actual: el botón de arriba a la derecha (con el
// total) y el diálogo con cada producto marcado, su cantidad y su costo con
// las promos de la tienda.

import { armarCarrito, CANTIDAD_MAXIMA, cantidadValida, limpiarCantidades } from "../carrito.js";
import { NOMBRE_TIENDA } from "../enlaces.js";
import { agrupar, contar, descripcion, detalle } from "../modelo.js";
import { nombreCortoDePromo } from "../precios.js";
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import { formatearFechaCon, formatearPrecio, formatearPrecioRedondo, plural } from "../texto.js";
import { abrirDialogo, prepararDialogo } from "./dialogos.js";
import { $, $$, clonar, crear } from "./dom.js";

export class DialogoCarrito {
  #dialogo = $("#dialogo-carrito");
  #boton = $("#abrir-carrito");
  #obtener;
  #cantidades;
  #soloUrgentes = leerPreferencia("carritoSoloUrgentes", false) === true;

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
      const boton = evento.target.closest("[data-paso]");
      if (!boton) return;
      const item = boton.closest(".item-carrito");
      const actual = cantidadValida($("input", item).value);
      this.#ponerCantidad(item.dataset.id, actual + Number(boton.dataset.paso));
    });
    lista.addEventListener("change", (evento) => {
      const item = evento.target.closest(".item-carrito");
      if (item && evento.target.matches("input")) this.#ponerCantidad(item.dataset.id, evento.target.value);
    });
    for (const boton of $$("[data-cuales]", this.#dialogo)) {
      boton.addEventListener("click", () => {
        this.#soloUrgentes = boton.dataset.cuales === "urgentes";
        guardarPreferencia("carritoSoloUrgentes", this.#soloUrgentes);
        this.actualizar();
      });
    }
    const condicion = $("#carrito-condicion");
    condicion.checked = leerPreferencia("carritoCondicion", false) === true;
    condicion.addEventListener("change", () => {
      guardarPreferencia("carritoCondicion", condicion.checked);
      this.actualizar();
    });
  }

  abrir() {
    if (!this.#obtener()) return;
    abrirDialogo(this.#dialogo);
    this.actualizar(); // Con el diálogo abierto, también dibuja su contenido.
  }

  #ponerCantidad(id, valor) {
    const cantidades = { ...this.#cantidades.leer(), [id]: cantidadValida(valor) };
    this.#cantidades.guardar(cantidades);
    this.actualizar();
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
    // Las cantidades de productos que ya no están marcados se olvidan.
    const guardadas = this.#cantidades.leer();
    const cantidades = limpiarCantidades(guardadas, datos.productos);
    if (JSON.stringify(cantidades) !== JSON.stringify(guardadas)) this.#cantidades.guardar(cantidades);

    const productos = agrupar(datos, pestania.id).flatMap((grupo) => grupo.productos);
    const carrito = armarCarrito(productos, precios, cantidades, {
      conCondicion: $("#carrito-condicion").checked,
      soloUrgentes: this.#soloUrgentes,
    });
    const cuales = this.#soloUrgentes ? " (solo urgentes)" : "";
    this.#boton.hidden = false;
    $("#total-carrito").textContent = formatearPrecioRedondo(carrito.total);
    this.#boton.setAttribute(
      "aria-label",
      `Carrito de ${pestania.nombre}${cuales}: ${plural(carrito.items.length, "producto")}, ` +
        formatearPrecioRedondo(carrito.total),
    );
    this.#boton.title = `Carrito de ${pestania.nombre}${cuales}`;
    if (!this.#dialogo.open) return;
    this.#dibujar(carrito, pestania, contar(productos));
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
    this.#dibujarProductos(carrito.items.filter(({ costo }) => costo));
    this.#dibujarSinPrecio(carrito.items.filter(({ costo }) => !costo), NOMBRE_TIENDA[pestania.tienda]);
    for (const renglon of $$(".con-ahorro", this.#dialogo)) renglon.hidden = !carrito.ahorro;
    $("#carrito-sin-promo").textContent = formatearPrecio(carrito.sinPromo);
    $("#carrito-ahorro").textContent = `− ${formatearPrecio(carrito.ahorro)}`;
    $("#carrito-total").textContent = formatearPrecio(carrito.total);
  }

  #dibujarProductos(items) {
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

function filaDeProducto({ producto, cantidad, costo }) {
  const fila = clonar("plantilla-item-carrito");
  fila.dataset.id = producto.id;
  $(".principal", fila).textContent = producto.nombre;
  $(".detalle", fila).textContent = detalle(producto);
  const campo = $("input", fila);
  campo.value = String(cantidad);
  campo.max = String(CANTIDAD_MAXIMA);
  campo.setAttribute("aria-label", `Cantidad de ${producto.nombre}`);
  $(".menos .oculto", fila).textContent = `Uno menos de ${producto.nombre}`;
  $(".mas .oculto", fila).textContent = `Uno más de ${producto.nombre}`;
  $(".menos", fila).disabled = cantidad <= 1;
  $(".mas", fila).disabled = cantidad >= CANTIDAD_MAXIMA;
  $(".unitario", fila).textContent = `${formatearPrecio(costo.sinPromo / cantidad)} c/u`;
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
