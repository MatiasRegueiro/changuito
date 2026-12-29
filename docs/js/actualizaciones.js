// La página publicada queda guardada en el dispositivo por un "service worker"
// (herramientas/sw.js): abre al instante y sin conexión. Las versiones nuevas se
// bajan solas y se usan la próxima vez que se abre o se recarga la página.

import { programaPropio } from "./confiable.js";
import { anotar } from "./registro.js";

const REVISAR_CADA = 60 * 60_000;

/** `alHaberNueva()` se llama cuando se bajó una versión nueva: al recargar, se usa. */
export async function guardarPagina(alHaberNueva) {
  if (!navigator.serviceWorker) return; // Algunos navegadores no lo permiten en modo privado.
  navigator.serviceWorker.addEventListener("controllerchange", alHaberNueva);
  try {
    const registro = await navigator.serviceWorker.register(programaPropio("sw.js"));
    setInterval(() => registro.update().catch(() => {}), REVISAR_CADA);
  } catch (error) {
    anotar(`No se pudo guardar la página en el dispositivo: ${error}`, error);
  }
}
