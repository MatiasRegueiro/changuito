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

const SVG = "http://www.w3.org/2000/svg";

/** Un ícono de los que están dibujados en index.html. */
export function icono(simbolo) {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "icono");
  svg.setAttribute("aria-hidden", "true");
  const uso = document.createElementNS(SVG, "use");
  uso.setAttribute("href", `#${simbolo}`);
  svg.append(uso);
  return svg;
}

/** Muestra (o esconde, con texto vacío) un mensaje de error de un formulario. */
export function mostrarError(contenedor, texto) {
  const caja = contenedor.querySelector(".error");
  caja.textContent = texto;
  caja.hidden = !texto;
  if (texto) caja.scrollIntoView({ block: "nearest" }); // Está arriba: puede no verse.
}

/** Señala un elemento que se agregó o cambió: lo muestra y lo resalta un momento. */
export function senalar(elemento) {
  elemento.classList.remove("recien-movido");
  void elemento.offsetWidth; // Reinicia la animación.
  elemento.classList.add("recien-movido");
  elemento.scrollIntoView({ block: "nearest", behavior: "smooth" });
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

// --- Globos (elementos con el atributo popover) -----------------------------------

const MARGEN = 8; // px entre el globo y el borde de la pantalla

/** Muestra `globo` debajo de `referencia` (o arriba, si abajo no entra), sin salirse de la pantalla. */
export function mostrarGlobo(globo, referencia) {
  globo.showPopover();
  const caja = referencia.getBoundingClientRect();
  const { offsetWidth: ancho, offsetHeight: alto } = globo;
  const maximo = document.documentElement.clientWidth - ancho - MARGEN;
  const izquierda = Math.max(MARGEN, Math.min(caja.right - ancho, maximo));
  const entraAbajo = caja.bottom + alto + MARGEN <= window.innerHeight;
  globo.style.left = `${izquierda}px`;
  globo.style.top = `${entraAbajo ? caja.bottom : Math.max(MARGEN, caja.top - alto)}px`;
}

/** Los globos quedan fijos en la pantalla: si la página se desliza, se cierran. */
export function cerrarAlDeslizar(globo) {
  window.addEventListener("scroll", () => globo.matches(":popover-open") && globo.hidePopover(), { passive: true });
}

// --- Diálogos ----------------------------------------------------------------------

/** Conecta los botones [data-cerrar] de un diálogo. */
export function prepararDialogo(dialogo) {
  for (const boton of $$("[data-cerrar]", dialogo)) {
    boton.addEventListener("click", () => dialogo.close());
  }
  // Clic fuera del recuadro: cierra. Tiene que empezar afuera: al seleccionar un
  // texto y soltar el mouse afuera, no.
  let empezoAfuera = false;
  dialogo.addEventListener("pointerdown", ({ target }) => {
    empezoAfuera = target === dialogo;
  });
  dialogo.addEventListener("click", ({ target }) => {
    if (target === dialogo && empezoAfuera) dialogo.close();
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
