// Los avisos del pie: un texto breve y, a veces, un botón («Deshacer»).
//
// Se ven por encima de todo: si hay un diálogo abierto van adentro de él, porque
// lo que queda afuera de un diálogo no se puede tocar.

import { $, $$ } from "./dom.js";

const DURACION = 6000;
const AL_SOLTARLO = 2500; // Lo que queda a la vista después de señalarlo.

const caja = () => $("#notificacion");
const abierto = () => caja().matches(":popover-open");

let temporizador = 0;
let conectado = false;

/** Muestra un aviso; con `accion` agrega un botón (por omisión, «Deshacer»). */
export function avisar(texto, { accion = null, etiqueta = "Deshacer", duracion = DURACION } = {}) {
  const elemento = caja();
  if (!conectado) conectar(elemento);
  const boton = $("button", elemento);
  $("span", elemento).textContent = texto;
  boton.hidden = !accion;
  boton.textContent = etiqueta;
  boton.onclick = () => {
    cerrarAviso();
    accion?.();
  };
  acomodarAviso();
  if (!abierto()) elemento.showPopover();
  contar(duracion);
}

export function cerrarAviso() {
  clearTimeout(temporizador);
  if (abierto()) caja().hidePopover();
}

/** Pasa el aviso al diálogo de más arriba (al abrir uno) o lo saca (al cerrarlo). */
export function acomodarAviso() {
  const elemento = caja();
  const lugar = $$("dialog[open]").at(-1) ?? document.body;
  if (elemento.parentElement === lugar) return;
  const seguia = abierto();
  lugar.append(elemento); // Al cambiarlo de lugar, el navegador lo cierra.
  if (seguia) elemento.showPopover();
}

function contar(duracion) {
  clearTimeout(temporizador);
  temporizador = setTimeout(cerrarAviso, duracion);
}

/** Mientras se lo señala o tiene el foco, no se va. */
function conectar(elemento) {
  conectado = true;
  const seguir = () => {
    if (!elemento.matches(":hover, :focus-within")) contar(AL_SOLTARLO);
  };
  elemento.addEventListener("pointerenter", () => clearTimeout(temporizador));
  elemento.addEventListener("focusin", () => clearTimeout(temporizador));
  elemento.addEventListener("pointerleave", seguir);
  elemento.addEventListener("focusout", () => setTimeout(seguir));
}
