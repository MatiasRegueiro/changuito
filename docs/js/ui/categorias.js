// Diálogo de categorías de la pestaña actual: agregar, renombrar y eliminar
// (solo si están vacías).

import { armarCategoria, categoriasDePestania, nuevoId } from "../modelo.js";
import { plural } from "../texto.js";
import { $, clonar, confirmar, mostrarError, prepararDialogo, senalar } from "./dom.js";

export class DialogoCategorias {
  #dialogo = $("#dialogo-categorias");
  #filas = $("#lista-categorias");
  #lista;
  #pestania = "";
  #dibujado = "";

  constructor({ lista }) {
    this.#lista = lista;
    prepararDialogo(this.#dialogo);
    $("#form-nueva-categoria").addEventListener("submit", (evento) => {
      evento.preventDefault();
      const campo = $("#nueva-categoria");
      if (this.#ponerNombre(campo.value)) campo.value = "";
      campo.focus({ preventScroll: true }); // Para seguir agregando.
    });
    this.#filas.addEventListener("submit", (evento) => {
      evento.preventDefault();
      const fila = evento.target.closest("li");
      this.#ponerNombre($("input", fila).value, fila.dataset.id);
    });
    this.#filas.addEventListener("input", ({ target }) => {
      $("button", target.form).hidden = target.value.trim() === target.defaultValue;
    });
    this.#filas.addEventListener("click", async (evento) => {
      const id = evento.target.closest(".enlace-peligro")?.closest("li").dataset.id;
      const categoria = id && this.#lista.datos.categorias.find((c) => c.id === id);
      if (categoria && (await confirmar(`¿Eliminar la categoría «${categoria.nombre}»?`))) {
        this.#hacer(() => ({ tipo: "borrarCategoria", id }));
      }
    });
  }

  get abierto() {
    return this.#dialogo.open;
  }

  /** Cambia la lista con la que trabaja (al ver la lista de otra persona). */
  ponerLista(lista) {
    this.#lista = lista;
  }

  /** Abre el diálogo con las categorías de la pestaña indicada. */
  abrir(idPestania) {
    this.#pestania = idPestania;
    this.#dibujado = "";
    mostrarError(this.#dialogo, "");
    this.actualizar();
    this.#dialogo.showModal();
    $("#nueva-categoria").focus();
  }

  /** Vuelve a dibujar la lista (por ejemplo, si cambió desde otro dispositivo). */
  actualizar() {
    const { productos, pestanias } = this.#lista.datos;
    const pestania = pestanias.find((p) => p.id === this.#pestania);
    if (!pestania) {
      this.#dialogo.close();
      return;
    }
    $("#titulo-categorias").textContent = `Categorías de ${pestania.nombre}`;
    const cantidades = new Map();
    for (const producto of productos) {
      cantidades.set(producto.categoria, (cantidades.get(producto.categoria) ?? 0) + 1);
    }
    const categorias = categoriasDePestania(this.#lista.datos, this.#pestania)
      .map(({ id, nombre }) => ({ id, nombre, cantidad: cantidades.get(id) ?? 0 }));
    // Si no cambió nada no se toca: puede haber un nombre a medio escribir.
    const firma = JSON.stringify(categorias);
    if (firma === this.#dibujado) return;
    this.#dibujado = firma;
    this.#filas.replaceChildren(...categorias.map(filaDeCategoria));
  }

  /** Agrega una categoría o, con `id`, la renombra. Devuelve true si se pudo. */
  #ponerNombre(nombre, id = nuevoId("c")) {
    const categoria = () => armarCategoria(nombre, this.#lista.datos, this.#pestania, id);
    if (!this.#hacer(() => ({ tipo: "categoria", categoria: categoria() }))) return false;
    senalar($(`[data-id="${CSS.escape(id)}"]`, this.#filas));
    return true;
  }

  #hacer(armarOperacion) {
    try {
      this.#lista.hacer(armarOperacion());
      mostrarError(this.#dialogo, "");
      return true;
    } catch (error) {
      mostrarError(this.#dialogo, error.message);
      return false;
    }
  }
}

function filaDeCategoria({ id, nombre, cantidad }) {
  const fila = clonar("plantilla-fila-categoria");
  fila.dataset.id = id;
  const campo = $("input", fila);
  campo.id = `nombre-${id}`;
  campo.defaultValue = nombre;
  const etiqueta = $("label", fila);
  etiqueta.htmlFor = campo.id;
  etiqueta.textContent = `Nombre de la categoría ${nombre}`;
  $(".cantidad", fila).textContent = plural(cantidad, "producto");
  $(".enlace-peligro", fila).hidden = cantidad > 0;
  return fila;
}
