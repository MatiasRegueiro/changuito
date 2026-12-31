// El botón «Actualizar precios», que cuenta en qué va la actualización, y el
// aviso de abajo, que aparece solo si hace falta: los precios tienen más de un
// día o alguno no se pudo actualizar (al tocar el ícono se ve cuáles).

import { NOMBRE_TIENDA } from "../enlaces.js";
import { descripcion, productosDePestania } from "../modelo.js";
import { linksDe, preciosConError } from "../precios.js";
import { formatearFechaCon, plural } from "../texto.js";
import { UN_DIA } from "../utiles.js";
import { $, cerrarAlDeslizar, crear, mostrarGlobo } from "./dom.js";

export class EstadoDePrecios {
  #boton = $("#actualizar-precios");
  #aviso = $("#estado-precios");
  #fallidos = $("#fallidos");
  #globo = $("#detalle-fallidos");

  /** `al` tiene actualizar() y elegir(id), para ver un producto que no se pudo actualizar. */
  constructor(al) {
    this.#boton.addEventListener("click", () => al.actualizar());
    this.#fallidos.addEventListener("click", (evento) => {
      const item = evento.target.closest(".fallido");
      if (!item) {
        mostrarGlobo(this.#globo, this.#fallidos);
        return;
      }
      this.#globo.hidePopover();
      al.elegir(item.dataset.id);
    });
    // Con el mouse, alcanza con pasar por encima.
    this.#fallidos.addEventListener("pointerenter", ({ pointerType }) => {
      if (pointerType === "mouse") mostrarGlobo(this.#globo, this.#fallidos);
    });
    this.#fallidos.addEventListener("pointerleave", ({ pointerType }) => {
      if (pointerType === "mouse") this.#globo.hidePopover();
    });
    cerrarAlDeslizar(this.#globo);
  }

  /** `fase`: en qué va la actualización (ver corridas.js). `datos` es null mientras la lista carga. */
  mostrar({ fase, precios, datos, pestania }) {
    const { actualizado } = precios;
    const textos = {
      "": ["Actualizar precios"],
      "en cola": ["En cola…"],
      consultando: ["Consultando", cuantos(datos?.productos ?? []), "…"],
      guardando: ["Guardando…"],
    };
    $("span", this.#boton).replaceChildren(...textos[fase]);
    this.#boton.disabled = fase !== "";
    this.#boton.classList.toggle("actualizando", fase !== "");
    this.#boton.title = actualizado ? `Precios ${formatearFechaCon(actualizado)}` : "";

    const conPrecios = Boolean(datos && pestania?.tienda) && fase === "";
    const fallidos = conPrecios ? preciosConError(productosDePestania(datos, pestania.id), precios) : [];
    const viejos = conPrecios && Date.now() - Date.parse(actualizado) > UN_DIA;
    this.#aviso.textContent = [
      viejos ? `Precios ${formatearFechaCon(actualizado)}` : "",
      fallidos.length ? `${fallidos.length} sin actualizar` : "",
    ].filter(Boolean).join(" · ");
    this.#fallidos.hidden = fallidos.length === 0;
    this.#globo.replaceChildren(crear("strong", { texto: "No se pudieron actualizar" }), ...fallidos.map(filaDeFallido));
  }
}

/** Cuántos precios se consultan. En el celular no entra al lado del carrito. */
function cuantos(productos) {
  return crear("span", { clase: "solo-compu", texto: ` ${plural(linksDe(productos).size, "precio")}` });
}

function filaDeFallido({ producto, tienda, error }) {
  const fila = crear("button", { clase: "fallido", atributos: { type: "button" } });
  fila.dataset.id = producto.id;
  fila.append(
    crear("strong", { texto: `${descripcion(producto)} (${NOMBRE_TIENDA[tienda]})` }),
    crear("span", { texto: error }),
  );
  return fila;
}
