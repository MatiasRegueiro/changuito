// Lo común a todos los diálogos: abrirlos, cerrarlos y preguntar.

import { acomodarAviso } from "./avisos.js";
import { $, $$ } from "./dom.js";

/**
 * Conecta un diálogo: el botón [data-cerrar], Escape y el clic afuera.
 * `antesDeCerrar()` (opcional) se consulta con Escape o un clic afuera, que
 * pueden ser sin querer: si devuelve false, el diálogo sigue abierto.
 */
export function prepararDialogo(dialogo, { antesDeCerrar = null } = {}) {
  for (const boton of $$("[data-cerrar]", dialogo)) {
    boton.addEventListener("click", () => dialogo.close());
  }
  const intentarCerrar = async () => {
    if (!antesDeCerrar || (await antesDeCerrar())) dialogo.close();
  };
  dialogo.addEventListener("cancel", (evento) => {
    if (evento.target !== dialogo || !antesDeCerrar) return;
    evento.preventDefault();
    intentarCerrar();
  });
  // Clic afuera: tiene que empezar afuera. Al seleccionar un texto y soltar el
  // mouse afuera, no.
  let empezoAfuera = false;
  dialogo.addEventListener("pointerdown", ({ target }) => {
    empezoAfuera = target === dialogo;
  });
  dialogo.addEventListener("click", ({ target }) => {
    if (target === dialogo && empezoAfuera) intentarCerrar();
  });
  dialogo.addEventListener("close", acomodarAviso);
}

export function abrirDialogo(dialogo) {
  dialogo.showModal();
  acomodarAviso();
}

/** Pregunta antes de algo que no se puede deshacer. Devuelve true si se confirma. */
export function confirmar(texto, etiqueta = "Eliminar") {
  const dialogo = $("#dialogo-confirmar");
  $("#confirmar-texto", dialogo).textContent = texto;
  $('[data-valor="si"]', dialogo).textContent = etiqueta;
  return new Promise((resolver) => {
    const responder = (evento) => {
      const boton = evento.target.closest("[data-valor]");
      if (boton) dialogo.close(boton.dataset.valor);
    };
    dialogo.addEventListener("click", responder);
    dialogo.addEventListener(
      "close",
      () => {
        dialogo.removeEventListener("click", responder);
        acomodarAviso();
        resolver(dialogo.returnValue === "si");
      },
      { once: true },
    );
    dialogo.returnValue = "";
    abrirDialogo(dialogo);
  });
}

/** Muestra (o esconde, con texto vacío) un mensaje de error de un formulario. */
export function mostrarError(contenedor, texto) {
  const caja = $(".error", contenedor);
  caja.textContent = texto;
  caja.hidden = !texto;
  if (texto) caja.scrollIntoView({ block: "nearest" }); // Está arriba: puede no verse.
}
