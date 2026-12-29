// Animaciones cortas que muestran qué cambió. Con «reducir movimiento» en el
// dispositivo, los cambios se ven de una.

const DURACION = 180; // ms
const FUNDIDOS_COMO_MUCHO = 40; // Más elementos yéndose a la vez no se distinguen, y cuestan.

const quieto = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const animar = (elemento, cuadros, duracion = DURACION) =>
  elemento.animate(cuadros, { duration: duracion, easing: "ease-out" });

/** true si una caja (de getBoundingClientRect) está, aunque sea en parte, en la pantalla. */
export const seVe = ({ bottom, top, height }) => height > 0 && bottom > 0 && top < window.innerHeight;

/**
 * Hace `cambio()` y desliza cada elemento que estaba a la vista desde su lugar
 * anterior hasta el nuevo; los que aparecen y los que se van, se funden.
 * `elementos()` los devuelve antes y después (se reconocen por su id) y `hoja` es
 * donde están.
 */
export function deslizarCambio(hoja, elementos, cambio) {
  if (quieto()) {
    cambio();
    return;
  }
  const antes = new Map();
  for (const elemento of elementos()) {
    const caja = elemento.getBoundingClientRect();
    if (seVe(caja)) antes.set(elemento.id, { elemento, caja });
  }
  cambio();
  // Primero se miden todos y después se animan: así el navegador acomoda la página una sola vez.
  const despues = elementos().map((elemento) => [elemento, elemento.getBoundingClientRect()]);
  const siguen = new Set(despues.filter(([, { height }]) => height > 0).map(([{ id }]) => id));
  for (const [elemento, caja] of despues) {
    if (!seVe(caja)) continue;
    const previa = antes.get(elemento.id)?.caja;
    if (!previa) {
      animar(elemento, { opacity: [0, 1] });
      continue;
    }
    const [x, y] = [previa.left - caja.left, previa.top - caja.top];
    if (x || y) animar(elemento, { translate: [`${x}px ${y}px`, "0 0"] });
  }
  const seFueron = [...antes].filter(([id]) => !siguen.has(id)).map(([, previo]) => previo);
  if (seFueron.length <= FUNDIDOS_COMO_MUCHO) for (const previo of seFueron) fundir(hoja, previo);
}

/** Deja un momento, donde estaba, la imagen de un elemento que ya no se ve. */
function fundir(hoja, { elemento, caja }) {
  const imagen = elemento.cloneNode(true);
  imagen.removeAttribute("id");
  imagen.hidden = false;
  imagen.inert = true;
  imagen.classList.add("yendose");
  Object.assign(imagen.style, { left: `${caja.left}px`, top: `${caja.top}px`, width: `${caja.width}px` });
  hoja.append(imagen);
  animar(imagen, { opacity: [1, 0] }).onfinish = () => imagen.remove();
}

/** Al pasar de una pestaña a otra, la hoja entra desde ese lado (1: derecha, -1: izquierda). */
export function entrarDesde(hoja, lado) {
  if (!quieto()) animar(hoja, { opacity: [0.2, 1], translate: [`${lado * 1.5}rem 0`, "0 0"] });
}

/** Un trazo de resaltador que se va: este valor cambió. */
export function resaltarCambio(elemento) {
  if (!quieto()) animar(elemento, { backgroundColor: ["var(--resaltador)", "transparent"] }, 900);
}
