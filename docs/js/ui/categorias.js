// Diálogo de categorías de la pestaña actual: agregar, renombrar y eliminar
// (solo si están vacías).

import { armarCategoria } from "../modelo.js";
import { compararTextos, plural } from "../texto.js";
import { $, avisar, clonar, confirmar, mostrarError, prepararDialogo } from "./dom.js";

export class DialogoCategorias {
  #dialogo = $("#dialogo-categorias");
  #lista;
  #pestania = "";

  constructor({ lista }) {
    this.#lista = lista;
    prepararDialogo(this.#dialogo);
    $("#form-nueva-categoria").addEventListener("submit", (evento) => {
      evento.preventDefault();
      const campo = $("#nueva-categoria");
      const nombre = campo.value.trim();
      if (this.#hacer(() => ({ tipo: "categoria", categoria: armarCategoria(nombre, this.#lista.datos, this.#pestania) }))) {
        avisar(`Se agregó la categoría «${nombre}».`);
        campo.value = "";
      }
    });
    $("#lista-categorias").addEventListener("submit", (evento) => {
      evento.preventDefault();
      const fila = evento.target.closest("li");
      const campo = $("input", fila);
      this.#hacer(() => ({
        tipo: "categoria",
        categoria: armarCategoria(campo.value, this.#lista.datos, this.#pestania, fila.dataset.id),
      }));
    });
    $("#lista-categorias").addEventListener("click", async (evento) => {
      const boton = evento.target.closest(".enlace-peligro");
      if (!boton) return;
      const fila = boton.closest("li");
      const categoria = this.#lista.datos.categorias.find((c) => c.id === fila.dataset.id);
      if (categoria && (await confirmar(`¿Eliminar la categoría «${categoria.nombre}»?`))) {
        this.#hacer(() => ({ tipo: "borrarCategoria", id: categoria.id }));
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
    mostrarError(this.#dialogo, "");
    this.actualizar();
    this.#dialogo.showModal();
    $("#nueva-categoria").focus();
  }

  /** Vuelve a dibujar la lista (por ejemplo, si cambió desde otra compu). */
  actualizar() {
    const { categorias, productos, pestanias } = this.#lista.datos;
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
    const filas = categorias
      .filter((categoria) => categoria.pestania === this.#pestania)
      .sort((a, b) => compararTextos(a.nombre, b.nombre))
      .map((categoria) => {
        const fila = clonar("plantilla-fila-categoria");
        const cantidad = cantidades.get(categoria.id) ?? 0;
        fila.dataset.id = categoria.id;
        const campo = $("input", fila);
        campo.id = `nombre-${categoria.id}`;
        campo.defaultValue = categoria.nombre;
        const etiqueta = $("label", fila);
        etiqueta.htmlFor = campo.id;
        etiqueta.textContent = `Nombre de la categoría ${categoria.nombre}`;
        $(".cantidad", fila).textContent = plural(cantidad, "producto");
        $(".enlace-peligro", fila).hidden = cantidad > 0;
        return fila;
      });
    $("#lista-categorias").replaceChildren(...filas);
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
