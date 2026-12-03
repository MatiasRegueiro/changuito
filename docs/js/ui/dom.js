// Ayudas para la pantalla. Los textos se ponen siempre con textContent
// (nunca como HTML), así nada de lo que venga de afuera se ejecuta.

export function $(selector, raiz = document) {
  const elemento = raiz.querySelector(selector);
  if (!elemento) throw new Error(`Falta el elemento ${selector}`);
  return elemento;
}

export function $$(selector, raiz = document) {
  return [...raiz.querySelectorAll(selector)];
}

/** Copia el contenido de un <template>. */
export function clonar(id) {
  return document.getElementById(id).content.firstElementChild.cloneNode(true);
}

export function crear(etiqueta, { clase = "", texto = "", atributos = {} } = {}) {
  const elemento = document.createElement(etiqueta);
  if (clase) elemento.className = clase;
  if (texto) elemento.textContent = texto;
  for (const [nombre, valor] of Object.entries(atributos)) elemento.setAttribute(nombre, valor);
  return elemento;
}

/** Muestra (o esconde, con texto vacío) un mensaje de error de un formulario. */
export function mostrarError(contenedor, texto) {
  const caja = contenedor.querySelector(".error");
  caja.textContent = texto;
  caja.hidden = !texto;
}

// --- Notificación al pie ---------------------------------------------------------

let temporizador = 0;

/** Muestra un aviso breve; con `accion` agrega un botón (por ejemplo, "Deshacer"). */
export function avisar(texto, { accion = null, etiqueta = "Deshacer", duracion = 6000 } = {}) {
  const caja = document.getElementById("notificacion");
  const [mensaje, boton] = [caja.querySelector("span"), caja.querySelector("button")];
  mensaje.textContent = texto;
  boton.hidden = !accion;
  boton.textContent = etiqueta;
  boton.onclick = accion
    ? () => {
        caja.hidden = true;
        accion();
      }
    : null;
  caja.hidden = false;
  clearTimeout(temporizador);
  temporizador = setTimeout(() => {
    caja.hidden = true;
  }, duracion);
}

// --- Diálogos ----------------------------------------------------------------------

/** Conecta los botones [data-cerrar] de un diálogo. */
export function prepararDialogo(dialogo) {
  for (const boton of $$("[data-cerrar]", dialogo)) {
    boton.addEventListener("click", () => dialogo.close());
  }
  // Clic fuera del recuadro: cierra.
  dialogo.addEventListener("click", (evento) => {
    if (evento.target === dialogo) dialogo.close();
  });
}

/** Pregunta antes de algo que no se puede deshacer. Devuelve true si se confirma. */
export function confirmar(texto, etiqueta = "Eliminar") {
  const dialogo = document.getElementById("dialogo-confirmar");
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
        resolver(dialogo.returnValue === "si");
      },
      { once: true },
    );
    dialogo.returnValue = "";
    dialogo.showModal();
  });
}

/** Deshabilita un botón mientras dura una tarea y cambia su texto. */
export async function mientras(boton, texto, tarea) {
  const original = boton.textContent;
  boton.disabled = true;
  boton.textContent = texto;
  try {
    return await tarea();
  } finally {
    boton.disabled = false;
    boton.textContent = original;
  }
}
