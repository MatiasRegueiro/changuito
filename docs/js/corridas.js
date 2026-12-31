// Pedidos al lector de precios (GitHub Actions) y seguimiento hasta que terminan.
// Los pedidos en curso se recuerdan, así que recargar la página no los pierde.

import { ErrorDeGitHub, ErrorDeRed, esperar } from "./github.js";
import { guardarPreferencia, leerPreferencia } from "./preferencias.js";
import { anotar } from "./registro.js";

const INTERVALO = 1500;
const FALLAS_SEGUIDAS = 20; // Unos 30 segundos sin poder preguntar.
const LIMITE = 12 * 60_000;
const CLAVE = "corridas";

export class LectorDePrecios extends EventTarget {
  #github;
  #repo;
  #precios;
  #enCurso = new Map(); // link ("" = todos) → { promesa, fase }
  #corridas = new Map(); // link → { id, link, desde }, para retomar al recargar

  constructor({ github, repo, precios }) {
    super();
    this.#github = github;
    this.#repo = repo;
    this.#precios = precios;
  }

  /**
   * En qué va la consulta de esos links (sin ninguno, la de todos): "en cola",
   * "consultando", "guardando" o "" si no hay ninguna.
   */
  fase(links = []) {
    return this.#enCurso.get(links.join(" "))?.fase ?? "";
  }

  get actualizandoTodo() {
    return this.#enCurso.has("");
  }

  /** Actualiza los precios de todos los productos. */
  actualizarTodo() {
    return this.#pedir("");
  }

  /** Consulta solo esos links, todos en la misma corrida. */
  traer(links) {
    return this.#pedir(links.join(" "));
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
        anotar(`Lector de precios: corrida ${id}, ${link ? "de un producto" : "de todos los productos"}`, link);
        return this.#esperarCorrida(link, id, desde);
      })();
      this.#registrar(link, promesa);
    }
    return this.#enCurso.get(link).promesa;
  }

  #seguir(link, id, desde) {
    if (!this.#enCurso.has(link)) this.#registrar(link, this.#esperarCorrida(link, id, desde));
    return this.#enCurso.get(link).promesa;
  }

  #registrar(link, promesa) {
    const seguida = promesa.finally(() => {
      this.#enCurso.delete(link);
      this.#corridas.delete(link);
      this.#recordar();
      this.#avisar();
    });
    seguida.catch(() => {});
    this.#enCurso.set(link, { promesa: seguida, fase: "en cola" });
    this.#avisar();
  }

  /** Espera a que se guarden los precios y los lee (también si falló: pudo consultar algunos). */
  async #esperarCorrida(link, id, desde) {
    const exito = await this.#hastaQueSeGuarden(link, id, desde);
    await this.#precios.cargar();
    this.dispatchEvent(new CustomEvent("precios"));
    if (!exito) throw new ErrorDeGitHub("El lector de precios terminó con un error.");
  }

  /** Consulta cada tanto en qué va la corrida, hasta que guarda los precios o falla. Devuelve si salió bien. */
  async #hastaQueSeGuarden(link, id, desde) {
    this.#corridas.set(link, { id, link, desde });
    this.#recordar();
    for (;;) {
      const { fase, terminada, exito } = await this.#preguntar(id);
      if (terminada) {
        const segundos = Math.round((Date.now() - desde) / 1000);
        anotar(`Lector de precios: corrida ${id} ${exito ? "lista" : "con error"} a los ${segundos} s`);
        return exito;
      }
      const enCurso = this.#enCurso.get(link);
      if (enCurso.fase !== fase) {
        enCurso.fase = fase;
        this.#avisar();
      }
      if (Date.now() - desde > LIMITE) {
        throw new ErrorDeGitHub("La consulta de precios está tardando demasiado. Probá más tarde.");
      }
    }
  }

  /**
   * Espera un poco y pregunta en qué va la corrida. Un corte breve (el celular que
   * se bloqueó, GitHub que no contesta) no la abandona: el lector sigue trabajando.
   */
  async #preguntar(id) {
    for (let falla = 1; ; falla += 1) {
      await esperar(INTERVALO);
      try {
        return await this.#github.estadoCorrida(this.#repo, id);
      } catch (error) {
        const pasajera = error instanceof ErrorDeRed || error.estado >= 500;
        if (!pasajera || falla >= FALLAS_SEGUIDAS) throw error;
      }
    }
  }

  #recordar() {
    guardarPreferencia(CLAVE, [...this.#corridas.values()]);
  }

  #avisar() {
    this.dispatchEvent(new CustomEvent("estado"));
  }
}
