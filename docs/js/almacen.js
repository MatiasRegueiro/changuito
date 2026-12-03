// Sincronización con GitHub.
//
// `Lista` mantiene datos.json: los cambios se ven al instante y se guardan
// agrupados (cada ESPERA ms). Si la otra compu guardó antes, se relee el
// archivo y se vuelven a aplicar los cambios pendientes encima.
//
// `Precios` lee precios.json, que solo escribe el lector de precios.

import { ErrorDeConflicto } from "./github.js";
import { aplicarOperacion, aplicarOperaciones, validarDatos } from "./modelo.js";
import { validarPrecios } from "./precios.js";
import { ErrorDeValidacion } from "./texto.js";

const ESPERA = 700;
const INTENTOS_POR_CONFLICTO = 5;

export class Lista extends EventTarget {
  #github;
  #repo;
  #usuario;
  #servidor = null; // { datos, sha, etag }
  #pendientes = [];
  #shasVistos = new Set(); // Versiones ya conocidas: una lectura con una de estas está atrasada.
  #guardando = null;
  #temporizador = 0;
  error = null;
  datos = null;

  constructor({ github, repo, usuario }) {
    super();
    this.#github = github;
    this.#repo = repo;
    this.#usuario = usuario;
  }

  get hayCambiosSinGuardar() {
    return this.#pendientes.length > 0 || this.#guardando !== null;
  }

  async cargar() {
    const leido = await this.#github.leer(this.#repo, "datos.json");
    const { datos, descartados } = validarDatos(leido.contenido);
    this.#ponerServidor(datos, leido.sha, leido.etag);
    this.#recalcular();
    return { descartados };
  }

  /** Aplica una operación (se ve enseguida) y programa el guardado. */
  hacer(operacion) {
    const resultado = aplicarOperacion(this.datos, operacion);
    if (!resultado.aplicada) throw new ErrorDeValidacion(resultado.motivo);
    this.#pendientes.push(operacion);
    this.datos = resultado.datos;
    this.#avisar("cambio", { origen: "local" });
    this.#programar();
  }

  /** Guarda ya lo pendiente (al cerrar la pestaña o cambiar de ventana). */
  guardarAhora() {
    clearTimeout(this.#temporizador);
    return this.#guardar();
  }

  #programar() {
    clearTimeout(this.#temporizador);
    this.#temporizador = setTimeout(() => this.#guardar(), ESPERA);
  }

  async #guardar() {
    if (this.#guardando) {
      await this.#guardando;
      if (this.#pendientes.length) return this.#guardar();
      return undefined;
    }
    if (!this.#pendientes.length) return undefined;
    this.#guardando = this.#guardarPendientes();
    try {
      await this.#guardando;
    } finally {
      this.#guardando = null;
    }
    if (this.#pendientes.length && !this.error) this.#programar();
    return undefined;
  }

  async #guardarPendientes() {
    this.#avisar("guardando");
    try {
      for (let intento = 1; ; intento += 1) {
        const enviadas = this.#pendientes.slice();
        const { datos, rechazadas } = aplicarOperaciones(this.#servidor.datos, enviadas);
        try {
          const sha = await this.#github.guardar(
            this.#repo,
            "datos.json",
            datos,
            this.#servidor.sha,
            `Cambios de ${this.#usuario} desde Changuito`,
          );
          this.#ponerServidor(datos, sha, null);
          this.#pendientes.splice(0, enviadas.length);
          this.error = null;
          this.#recalcular();
          if (rechazadas.length) this.#avisar("rechazadas", { rechazadas });
          this.#avisar("cambio", { origen: "guardado" });
          this.#avisar("guardado");
          return;
        } catch (error) {
          if (!(error instanceof ErrorDeConflicto) || intento >= INTENTOS_POR_CONFLICTO) throw error;
          await this.#releer();
        }
      }
    } catch (error) {
      this.error = error;
      this.#avisar("error", { error });
    }
  }

  async #releer() {
    const leido = await this.#github.leer(this.#repo, "datos.json");
    this.#ponerServidor(validarDatos(leido.contenido).datos, leido.sha, leido.etag);
  }

  #ponerServidor(datos, sha, etag) {
    this.#servidor = { datos, sha, etag };
    if (sha) this.#shasVistos.add(sha);
  }

  /** Trae los cambios hechos desde la otra compu. Devuelve true si hubo cambios. */
  async refrescar() {
    if (this.#guardando || this.#pendientes.length) return false;
    const leido = await this.#github.leer(this.#repo, "datos.json", this.#servidor.etag);
    if (leido.sinCambios || leido.sha === this.#servidor.sha) {
      if (!leido.sinCambios) this.#servidor.etag = leido.etag;
      return false;
    }
    // Una versión que ya se reemplazó: GitHub respondió con datos atrasados.
    if (this.#shasVistos.has(leido.sha)) return false;
    if (this.#guardando || this.#pendientes.length) return false;
    this.#ponerServidor(validarDatos(leido.contenido).datos, leido.sha, leido.etag);
    this.#recalcular();
    this.#avisar("cambio", { origen: "remoto" });
    return true;
  }

  /** Reintenta guardar después de un error (por ejemplo, al volver Internet). */
  reintentar() {
    this.error = null;
    return this.guardarAhora();
  }

  #recalcular() {
    const { datos, rechazadas } = aplicarOperaciones(this.#servidor.datos, this.#pendientes);
    if (rechazadas.length) {
      const fallidas = new Set(rechazadas.map((r) => r.operacion));
      this.#pendientes = this.#pendientes.filter((operacion) => !fallidas.has(operacion));
      this.#avisar("rechazadas", { rechazadas });
    }
    this.datos = datos;
  }

  #avisar(tipo, detalle = {}) {
    this.dispatchEvent(new CustomEvent(tipo, { detail: detalle }));
  }
}

export class Precios {
  #github;
  #repo;
  #etag = null;
  actual = validarPrecios({});

  constructor({ github, repo }) {
    this.#github = github;
    this.#repo = repo;
  }

  /** Relee precios.json. Devuelve true si cambió. */
  async cargar() {
    let leido;
    try {
      leido = await this.#github.leer(this.#repo, "precios.json", this.#etag);
    } catch (error) {
      if (error.name === "NoEncontrado") return false; // Todavía no se consultó ningún precio.
      throw error;
    }
    if (leido.sinCambios) return false;
    this.#etag = leido.etag;
    this.actual = validarPrecios(leido.contenido);
    return true;
  }

  entrada(link) {
    return link ? this.actual.links.get(link) ?? null : null;
  }
}
