// Qué fue haciendo Changuito en esta visita: los últimos pedidos, guardados y
// errores, con su hora. Queda solo en la memoria de la página y sirve para el
// informe de Ajustes → Diagnóstico.
//
// No guarda nada privado: cada anotación es un texto propio, y por las dudas se le
// sacan los tokens, los links de las tiendas y los nombres (que van entre «»). El
// detalle, que sí puede tenerlos, se ve solo en la consola del navegador y solo si
// la persona lo prende (en Diagnóstico, o con «#depurar» al final de la dirección).

import { guardarPreferencia, leerPreferencia } from "./preferencias.js";

const COMO_MUCHO = 200;
const HORA = new Intl.DateTimeFormat("es-AR", { timeStyle: "medium", hourCycle: "h23" });
const PRIVADO = [
  [/github_pat_\w+|gh[a-z]_\w+/g, "[token]"],
  [/https?:\/\/[^\s/]*(?:carrefour|supermercadosdia|farmacity)\S*/g, "[link]"],
  [/«[^»]*»/g, "«…»"],
];

const anotaciones = [];
if (globalThis.location?.hash === "#depurar") ponerEnConsola(true);

export function enConsola() {
  return Boolean(leerPreferencia("depurar", false));
}

export function ponerEnConsola(activo) {
  guardarPreferencia("depurar", activo || undefined);
}

/** Anota algo que pasó; `detalle` va solo a la consola, si está prendida. */
export function anotar(texto, ...detalle) {
  const limpio = PRIVADO.reduce((t, [patron, reemplazo]) => t.replace(patron, reemplazo), String(texto));
  anotaciones.push(`${HORA.format(new Date())} ${limpio}`);
  if (anotaciones.length > COMO_MUCHO) anotaciones.shift();
  if (enConsola()) console.debug("[Changuito]", texto, ...detalle);
}

/** Anota también los errores que no se esperaban. */
export function anotarErrores() {
  const donde = (error) => {
    // Chrome repite el mensaje al principio de la pila; Firefox y Safari, no.
    const pila = String(error?.stack ?? "");
    const texto = pila.startsWith(String(error)) ? pila : `${error}\n${pila}`;
    return texto.split("\n").slice(0, 3).join(" ").replace(/\s+/g, " ").trim();
  };
  window.addEventListener("error", ({ error, message }) => anotar(`Error inesperado: ${error ? donde(error) : message}`));
  window.addEventListener("unhandledrejection", ({ reason }) => anotar(`Error sin atender: ${donde(reason)}`));
  document.addEventListener("securitypolicyviolation", ({ violatedDirective, blockedURI }) =>
    anotar(`Bloqueado por la política de seguridad: ${violatedDirective} ${blockedURI}`));
}

/** El informe: la versión, el dispositivo, `estado` (renglones sobre la lista y los precios) y lo anotado. */
export function informe(estado) {
  const { innerWidth, innerHeight, devicePixelRatio } = window;
  return [
    `Changuito ${document.documentElement.dataset.version ?? "sin publicar"}, ${new Date().toLocaleDateString("es-AR")} a las ${HORA.format(new Date())}`,
    navigator.userAgent,
    `Pantalla de ${innerWidth} × ${innerHeight} (${devicePixelRatio}x), ${navigator.onLine ? "con" : "sin"} conexión`,
    ...estado,
    "",
    ...anotaciones,
  ].join("\n");
}
