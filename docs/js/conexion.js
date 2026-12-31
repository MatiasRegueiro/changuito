// La conexión con GitHub: avisa en una banda, arriba de la lista, cuando algo
// falla (sin Internet, token vencido, GitHub caído) y mantiene la página al día.

import { ErrorDeRed, ErrorDeToken } from "./github.js";
import { $ } from "./ui/dom.js";

const CADA = 2 * 60_000;
const COMO_MUCHO_CADA = 5000;

/** Qué se estaba haciendo cuando falló: "cargar", "guardar" o "precios". */
export class Conexion {
  #banda = $("#banda");
  #fallo = "";
  #al;

  /**
   * `al`: hayLista(), sesion(), cargarToken(), salir() y, para reintentar,
   * cargar(), guardar() y precios().
   */
  constructor(al) {
    this.#al = al;
  }

  fallo(error, origen) {
    const mensaje = $("p", this.#banda);
    const boton = $("button", this.#banda);
    const seSigue = error instanceof ErrorDeRed && this.#al.hayLista();
    this.#fallo = seSigue ? "conexión" : origen;
    boton.hidden = seSigue; // Se reintenta solo.
    if (seSigue) {
      mensaje.textContent =
        "Sin conexión: podés seguir usando la lista. Los cambios se guardan cuando vuelva Internet.";
    } else if (error instanceof ErrorDeToken) {
      // Quizás ya hay uno nuevo: se lee al volver a entrar.
      const { admin, adminNombre } = this.#al.sesion();
      mensaje.textContent = admin
        ? `${error.message} Creá uno nuevo (paso 3 de la guía) y cargalo. Si ya lo cargaste en otro dispositivo, salí y volvé a entrar.`
        : `${error.message} Salí y volvé a entrar; si sigue igual, avisale a ${adminNombre || "quien administra Changuito"}.`;
      boton.textContent = admin ? "Cargar token nuevo" : "Salir";
      boton.onclick = admin ? this.#al.cargarToken : this.#al.salir;
    } else {
      const prefijo = origen === "guardar" ? "No se pudieron guardar los últimos cambios. " : "";
      mensaje.textContent = `${prefijo}${error.message}`;
      boton.textContent = "Reintentar";
      boton.onclick = () => {
        this.anduvo(origen);
        this.#al[origen]();
      };
    }
    this.#banda.hidden = false;
  }

  /** Esconde la banda si era por `origen` o por falta de conexión (si algo anduvo, hay). */
  anduvo(origen = this.#fallo) {
    if ([origen, "conexión"].includes(this.#fallo)) this.#banda.hidden = true;
  }
}

/**
 * Llama a `refrescar({ volvio })` cada tanto, al volver a la página y cuando vuelve
 * Internet (en esos dos casos, `volvio` es true); y a `guardar()` cuando se la deja
 * de ver (puede estar cerrándose).
 */
export function mantenerAlDia({ refrescar, guardar }) {
  let ultimo = Date.now();
  const intentar = (evento) => {
    const recien = Date.now() - ultimo < COMO_MUCHO_CADA;
    if (document.hidden || (recien && evento?.type !== "online")) return;
    ultimo = Date.now();
    refrescar({ volvio: Boolean(evento) });
  };
  window.addEventListener("focus", intentar);
  window.addEventListener("online", intentar);
  document.addEventListener("visibilitychange", () => (document.hidden ? guardar() : intentar()));
  setInterval(() => intentar(), CADA);
}
