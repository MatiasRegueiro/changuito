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

/** Señala un elemento que se agregó o cambió: lo muestra y lo resalta un momento. */
export function senalar(elemento) {
  elemento.classList.remove("recien-movido");
  void elemento.offsetWidth; // Reinicia la animación.
  elemento.classList.add("recien-movido");
  elemento.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

// --- Globos (elementos con el atributo popover) -----------------------------------

const MARGEN = 8; // px hasta el borde de la pantalla

/** Dónde poner algo de ese `ancho` para que quede en `izquierda` o, si se sale de la pantalla, lo más cerca posible. */
export function sinSalirse(izquierda, ancho) {
  const maximo = document.documentElement.clientWidth - ancho - MARGEN;
  return Math.max(MARGEN, Math.min(izquierda, maximo));
}

/** Muestra `globo` debajo de `referencia` (o arriba, si abajo no entra), sin salirse de la pantalla. */
export function mostrarGlobo(globo, referencia) {
  globo.showPopover();
  const caja = referencia.getBoundingClientRect();
  const { offsetWidth: ancho, offsetHeight: alto } = globo;
  const entraAbajo = caja.bottom + alto + MARGEN <= window.innerHeight;
  globo.style.left = `${sinSalirse(caja.right - ancho, ancho)}px`;
  globo.style.top = `${entraAbajo ? caja.bottom : Math.max(MARGEN, caja.top - alto)}px`;
}

/** Los globos quedan fijos en la pantalla: si la página se desliza, se cierran. */
export function cerrarAlDeslizar(globo) {
  window.addEventListener("scroll", () => globo.matches(":popover-open") && globo.hidePopover(), { passive: true });
}
