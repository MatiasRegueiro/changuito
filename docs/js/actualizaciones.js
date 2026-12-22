// La página publicada (ver herramientas/construir.mjs) queda guardada en el
// dispositivo por un "service worker" (sw.js): abre al instante y sin
// conexión. Cuando hay una versión nueva, se baja sola y se ofrece usarla.

import { programaPropio } from "./confiable.js";
import { depurar } from "./depurar.js";

const REVISAR_CADA = 60 * 60_000;

/** `alHaberNueva(usar)` se llama cuando hay una versión nueva lista; `usar()` recarga con ella. */
export async function guardarPagina(alHaberNueva) {
  // En desarrollo (docs/ sin construir) no hay versión: no se guarda nada.
  if (!document.documentElement.dataset.version || !navigator.serviceWorker) return;
  try {
    const registro = await navigator.serviceWorker.register(programaPropio("sw.js"));
    const ofrecer = (nueva) => {
      // La primera vez no hay una versión anterior que reemplazar.
      if (!nueva || !navigator.serviceWorker.controller) return;
      alHaberNueva(() => {
        navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
        nueva.postMessage("usar");
      });
    };
    ofrecer(registro.waiting);
    registro.addEventListener("updatefound", () => {
      const nueva = registro.installing;
      nueva.addEventListener("statechange", () => nueva.state === "installed" && ofrecer(nueva));
    });
    setInterval(() => registro.update().catch(() => {}), REVISAR_CADA);
  } catch (error) {
    depurar("No se pudo guardar la página en el dispositivo:", error);
  }
}
