// Animaciones cortas que muestran qué cambió. Con «reducir movimiento» en el
// dispositivo, los cambios se ven de una.

const DURACION = 180; // ms

/** true si una caja (de getBoundingClientRect) está, aunque sea en parte, en la pantalla. */
export const seVe = ({ bottom, top, height }) => height > 0 && bottom > 0 && top < window.innerHeight;

/**
 * Hace `cambio()` y desliza cada elemento que estaba a la vista desde su lugar
 * anterior hasta el nuevo; los que aparecen, se funden. `elementos()` los
 * devuelve antes y después (se reconocen por su id).
 */
export function deslizarCambio(elementos, cambio) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) {
    cambio();
    return;
  }
  const antes = new Map();
  for (const elemento of elementos()) {
    const caja = elemento.getBoundingClientRect();
    if (seVe(caja)) antes.set(elemento.id, caja);
  }
  cambio();
  // Primero se miden todos y después se animan: así el navegador acomoda la página una sola vez.
  const despues = elementos()
    .map((elemento) => [elemento, elemento.getBoundingClientRect()])
    .filter(([, caja]) => seVe(caja));
  for (const [elemento, caja] of despues) {
    const previa = antes.get(elemento.id);
    if (!previa) {
      elemento.animate({ opacity: [0, 1] }, { duration: DURACION, easing: "ease-out" });
      continue;
    }
    const [x, y] = [previa.left - caja.left, previa.top - caja.top];
    if (x || y) {
      elemento.animate({ translate: [`${x}px ${y}px`, "0 0"] }, { duration: DURACION, easing: "ease-out" });
    }
  }
}
