// Diálogo para revisar los productos de Día parecidos a los de Carrefour (de la
// misma marca, con otro código de barras). Nada se carga sin confirmarlo.

import { descripcion } from "../modelo.js";
import { formatearPrecio } from "../texto.js";
import { abrirDialogo, prepararDialogo } from "./dialogos.js";
import { $, clonar } from "./dom.js";

export class DialogoParecidos {
  #dialogo = $("#dialogo-parecidos");
  #lista = $("#lista-parecidos");
  #obtener;

  /**
   * `obtener()` devuelve lo que falta revisar: [{ producto, parecido }].
   * `al` tiene aceptar(id, link) y descartar(id, link).
   */
  constructor({ obtener, al }) {
    this.#obtener = obtener;
    prepararDialogo(this.#dialogo);
    this.#lista.addEventListener("click", (evento) => {
      const boton = evento.target.closest("[data-respuesta]");
      if (!boton) return;
      const { id, link } = boton.closest("li").dataset;
      al[boton.dataset.respuesta](id, link);
      this.#dibujar();
      $("button", this.#lista.firstElementChild ? this.#lista : this.#dialogo).focus();
    });
  }

  abrir() {
    this.#dibujar();
    abrirDialogo(this.#dialogo);
  }

  #dibujar() {
    const pendientes = this.#obtener();
    $("#parecidos-listo").hidden = pendientes.length > 0;
    this.#lista.replaceChildren(...pendientes.map(({ producto, parecido }) => {
      const fila = clonar("plantilla-parecido");
      fila.dataset.id = producto.id;
      fila.dataset.link = parecido.link;
      $(".parecido-tuyo", fila).textContent = descripcion(producto);
      const enlace = $("a", fila);
      enlace.href = parecido.link;
      enlace.textContent = parecido.nombre;
      $(".parecido-precio", fila).textContent = parecido.precio ? formatearPrecio(parecido.precio) : "";
      return fila;
    }));
  }
}
