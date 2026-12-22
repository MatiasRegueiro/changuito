// Pedidos al lector de precios (GitHub Actions) y seguimiento hasta que terminan.
// Los pedidos en curso se recuerdan, así que recargar la página no los pierde.

import { depurar } from "./depurar.js";
import { ErrorDeGitHub, esperar } from "./github.js";
import { guardarPreferencia, leerPreferencia } from "./preferencias.js";

const INTERVALO = 3000;
const LIMITE = 12 * 60_000;
const CLAVE = "corridas";

export class LectorDePrecios extends EventTarget {
  #github;
  #repo;
  #precios;
  #enCurso = new Map(); // link ("" = todos) → promesa
  #corridas = new Map(); // link → { id, link, desde }, para retomar al recargar
  /** En qué va la actualización de todos los precios: "" | "en cola" | "consultando". */
  fase = "";

  constructor({ github, repo, precios }) {
    super();
    this.#github = github;
    this.#repo = repo;
    this.#precios = precios;
  }

  get actualizandoTodo() {
    return this.#enCurso.has("");
  }

  /** Actualiza los precios de todos los productos. */
  actualizarTodo() {
    return this.#pedir("");
  }

  /** Consulta un solo producto y devuelve su entrada de precios. */
  async traer(link) {
    await this.#pedir(link);
    return this.#precios.entrada(link);
  }

  /** Retoma los pedidos que quedaron en curso al recargar la página. */
  reanudar() {
    const guardadas = leerPreferencia(CLAVE, []);
    for (const corrida of Array.isArray(guardadas) ? guardadas : []) {
      const { id, link, desde } = corrida ?? {};
      if (Number.isSafeInteger(id) && typeof link === "string" && Date.now() - desde < LIMITE) {
        this.#seguir(link, id, desde).catch(() => {});
      }
    }
    this.#recordar(); // Descarta los pedidos viejos.
  }

  #pedir(link) {
    if (!this.#enCurso.has(link)) {
      const promesa = (async () => {
        const desde = Date.now();
        const id = await this.#github.pedirPrecios(this.#repo, link);
        depurar("Lector de precios: corrida", id, "para", link || "todos los productos");
        return this.#esperarCorrida(link, id, desde);
      })();
      this.#registrar(link, promesa);
    }
    return this.#enCurso.get(link);
  }

  #seguir(link, id, desde) {
    if (!this.#enCurso.has(link)) this.#registrar(link, this.#esperarCorrida(link, id, desde));
    return this.#enCurso.get(link);
  }

  #registrar(link, promesa) {
    if (link === "") this.fase = "en cola";
    const seguida = promesa.finally(() => {
      if (link === "") this.fase = "";
      this.#enCurso.delete(link);
      this.#corridas.delete(link);
      this.#recordar();
      this.#avisar();
    });
    seguida.catch(() => {});
    this.#enCurso.set(link, seguida);
    this.#avisar();
  }

  async #esperarCorrida(link, id, desde) {
    if (id === null) {
      // GitHub no informó la corrida: se espera un tiempo prudente.
      await esperar(60_000);
    } else {
      this.#corridas.set(link, { id, link, desde });
      this.#recordar();
      for (;;) {
        await esperar(INTERVALO);
        const { enCola, terminada, exito } = await this.#github.estadoCorrida(this.#repo, id);
        if (link === "" && !enCola && this.fase === "en cola") {
          this.fase = "consultando";
          this.#avisar();
        }
        depurar("Lector de precios: corrida", id, terminada ? (exito ? "terminó bien" : "falló") : "en curso");
        if (terminada) {
          await this.#precios.cargar();
          this.dispatchEvent(new CustomEvent("precios"));
          if (!exito) throw new ErrorDeGitHub("El lector de precios terminó con un error.");
          return;
        }
        if (Date.now() - desde > LIMITE) {
          throw new ErrorDeGitHub("La consulta de precios está tardando demasiado. Probá más tarde.");
        }
      }
    }
    await this.#precios.cargar();
    this.dispatchEvent(new CustomEvent("precios"));
  }

  #recordar() {
    guardarPreferencia(CLAVE, [...this.#corridas.values()]);
  }

  #avisar() {
    this.dispatchEvent(new CustomEvent("estado"));
  }
}
