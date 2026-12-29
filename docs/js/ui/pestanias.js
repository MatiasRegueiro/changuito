// Diálogo para agregar, renombrar o eliminar una pestaña (un comercio).

import { NOMBRE_TIENDA } from "../enlaces.js";
import { armarPestania, productosDePestania } from "../modelo.js";
import { plural } from "../texto.js";
import { abrirDialogo, confirmar, mostrarError, prepararDialogo } from "./dialogos.js";
import { $ } from "./dom.js";

export class DialogoPestania {
  #dialogo = $("#dialogo-pestania");
  #form = $("#dialogo-pestania form");
  #lista;
  #al;
  #id = null;

  /** `lista()` es la que se está viendo; `al.elegir(id)` muestra la pestaña recién creada. */
  constructor({ lista, al }) {
    this.#lista = lista;
    this.#al = al;
    prepararDialogo(this.#dialogo);
    this.#form.addEventListener("submit", (evento) => {
      evento.preventDefault();
      this.#guardar();
    });
    $("#eliminar-pestania").addEventListener("click", () => this.#eliminar());
  }

  /** Abre el diálogo: con `id` para editar esa pestaña; con null, para agregar una. */
  abrir(id = null) {
    const pestania = this.#lista().datos.pestanias.find((p) => p.id === id) ?? null;
    this.#id = pestania?.id ?? null;
    this.#form.reset();
    mostrarError(this.#form, "");
    $("#pestania-nombre").value = pestania?.nombre ?? "";
    $("#titulo-pestania").textContent = pestania ? "Editar pestaña" : "Agregar pestaña";
    $('button[type="submit"]', this.#form).textContent = pestania ? "Guardar cambios" : "Agregar pestaña";
    $("#campo-pestania-tienda").hidden = Boolean(pestania);
    const fija = $("#pestania-tienda-fija");
    fija.hidden = !pestania;
    fija.textContent = pestania?.tienda
      ? `Muestra los precios de ${NOMBRE_TIENDA[pestania.tienda]}.`
      : "No muestra precios.";
    $("#eliminar-pestania").hidden = !pestania || this.#lista().datos.pestanias.length < 2;
    abrirDialogo(this.#dialogo);
    $("#pestania-nombre").focus();
  }

  #guardar() {
    try {
      const pestania = armarPestania(
        { nombre: $("#pestania-nombre").value, tienda: $("#pestania-tienda").value },
        this.#lista().datos,
        this.#id ?? undefined,
      );
      this.#lista().hacer({ tipo: "pestania", pestania });
      this.#dialogo.close();
      if (!this.#id) this.#al.elegir(pestania.id);
    } catch (error) {
      mostrarError(this.#form, error.message);
    }
  }

  async #eliminar() {
    const datos = this.#lista().datos;
    const pestania = datos.pestanias.find((p) => p.id === this.#id);
    if (!pestania) return;
    const productos = productosDePestania(datos, pestania.id).length;
    if (productos) {
      mostrarError(
        this.#form,
        `${pestania.nombre} tiene ${plural(productos, "producto")}: movelos a otra pestaña ` +
          "(arrastrándolos hasta ella) o eliminalos antes.",
      );
      return;
    }
    if (!(await confirmar(`¿Eliminar la pestaña «${pestania.nombre}»?`))) return;
    try {
      this.#lista().hacer({ tipo: "borrarPestania", id: pestania.id });
      this.#dialogo.close();
    } catch (error) {
      mostrarError(this.#form, error.message);
    }
  }
}
