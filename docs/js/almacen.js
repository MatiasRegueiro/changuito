// Sincronización con GitHub.
//
// `Lista` mantiene la lista de una persona (listas/<id>.json): los cambios se
// ven al instante y se guardan agrupados (cada ESPERA ms). Si otro dispositivo
// guardó antes, se relee el archivo y se vuelven a aplicar los cambios
// pendientes encima. Si la lista todavía no existe, empieza vacía y el
// archivo se crea al guardar el primer cambio.
//
// `Precios` lee precios.json, que solo escribe el lector de precios.
//
// Las dos pueden guardar en el dispositivo (`memoria`) la última versión leída,
// para mostrarla al instante al abrir la página mientras se consulta GitHub.
// `Lista` guarda además los cambios que todavía no llegaron a GitHub: si se
// cierra la página sin conexión, se mandan la próxima vez.

import { depurar } from "./depurar.js";
import { ErrorDeConflicto, NoEncontrado } from "./github.js";
import { aplicarOperacion, aplicarOperaciones, datosVacios, validarDatos } from "./modelo.js";
import { validarPrecios } from "./precios.js";
import { ErrorDeValidacion } from "./texto.js";

const ESPERA = 700;
const INTENTOS_POR_CONFLICTO = 5;

export class Lista extends EventTarget {
  #github;
  #repo;
  #ruta;
  #usuario;
  #servidor = null; // { datos, sha, etag }; sha null = el archivo todavía no existe
  #pendientes = [];
  #shasVistos = new Set(); // Versiones ya conocidas: una lectura con una de estas está atrasada.
  #guardando = null;
  #temporizador = 0;
  #memoria;
  #memoriaDePendientes;
  error = null;
  datos = null;

  /**
   * `memoria` y `memoriaDePendientes` (opcionales): { leer(), guardar(valor) }
   * para la copia de la lista y los cambios sin guardar en este dispositivo.
   */
  constructor({ github, repo, ruta, usuario, memoria = null, memoriaDePendientes = null }) {
    super();
    this.#github = github;
    this.#repo = repo;
    this.#ruta = ruta;
    this.#usuario = usuario;
    this.#memoria = memoria;
    this.#memoriaDePendientes = memoriaDePendientes;
  }

  async #leer(etag = null) {
    try {
      return await this.#github.leer(this.#repo, this.#ruta, etag);
    } catch (error) {
      if (!(error instanceof NoEncontrado)) throw error;
      return { sinCambios: false, contenido: datosVacios(), sha: null, etag: null };
    }
  }

  get hayCambiosSinGuardar() {
    return this.#pendientes.length > 0 || this.#guardando !== null;
  }

  /**
   * Muestra la última copia guardada en este dispositivo (con los cambios que
   * no se habían llegado a guardar), si hay. Devuelve true si había.
   */
  usarCopia() {
    const copia = this.#memoria?.leer();
    if (!copia || typeof copia !== "object" || !copia.datos) return false;
    const pendientes = this.#memoriaDePendientes?.leer();
    this.#pendientes = Array.isArray(pendientes) ? pendientes.filter((p) => typeof p?.tipo === "string") : [];
    const texto = (valor) => (typeof valor === "string" ? valor : null);
    this.#ponerServidor(validarDatos(copia.datos).datos, texto(copia.sha), texto(copia.etag), false);
    this.#recalcular();
    return true;
  }

  /**
   * Lee la lista de GitHub (si había una copia, solo si cambió). Devuelve
   * { descartados, cambio }: cuántos datos dañados se ignoraron y si cambió
   * respecto de lo que se estaba mostrando.
   */
  async cargar() {
    const resultado = await this.#cargar();
    if (this.#pendientes.length) this.#programar();
    return resultado;
  }

  async #cargar() {
    const leido = await this.#leer(this.#servidor?.etag ?? null);
    if (leido.sinCambios) return { descartados: 0, cambio: false };
    if (this.#servidor && leido.sha && leido.sha === this.#servidor.sha) {
      this.#servidor.etag = leido.etag;
      return { descartados: 0, cambio: false };
    }
    // Mientras se leía, se guardó una versión más nueva: lo leído está atrasado.
    if (this.#servidor && leido.sha && this.#shasVistos.has(leido.sha)) return { descartados: 0, cambio: false };
    const { datos, descartados } = validarDatos(leido.contenido);
    this.#ponerServidor(datos, leido.sha, leido.etag);
    this.#recalcular();
    return { descartados, cambio: true };
  }

  /**
   * Aplica una operación (se ve enseguida) y programa el guardado. Devuelve
   * los avisos de la operación (por ejemplo, que se quitó un link).
   */
  hacer(operacion) {
    const resultado = aplicarOperacion(this.datos, operacion);
    depurar("Cambio:", operacion, resultado.aplicada ? "aplicado" : `rechazado: ${resultado.motivo}`);
    if (!resultado.aplicada) throw new ErrorDeValidacion(resultado.motivo);
    this.#ponerPendientes([...this.#pendientes, operacion]);
    this.datos = resultado.datos;
    this.#avisar("cambio", { origen: "local" });
    this.#programar();
    return resultado.avisos;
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
            this.#ruta,
            datos,
            this.#servidor.sha,
            `Cambios de ${this.#usuario} desde Changuito`,
          );
          depurar(`Guardados ${enviadas.length} cambios`, rechazadas.length ? { rechazadas } : "");
          this.#ponerServidor(datos, sha, null);
          this.#ponerPendientes(this.#pendientes.slice(enviadas.length));
          this.error = null;
          this.#recalcular();
          if (rechazadas.length) this.#avisar("rechazadas", { rechazadas });
          this.#avisar("cambio", { origen: "guardado" });
          this.#avisar("guardado");
          return;
        } catch (error) {
          if (!(error instanceof ErrorDeConflicto) || intento >= INTENTOS_POR_CONFLICTO) throw error;
          depurar(`Conflicto al guardar (intento ${intento}): se relee la lista y se vuelven a aplicar los cambios`);
          await this.#releer();
        }
      }
    } catch (error) {
      depurar("No se pudo guardar:", error);
      this.error = error;
      this.#avisar("error", { error });
    }
  }

  async #releer() {
    const leido = await this.#leer();
    this.#ponerServidor(validarDatos(leido.contenido).datos, leido.sha, leido.etag);
  }

  #ponerServidor(datos, sha, etag, recordar = true) {
    this.#servidor = { datos, sha, etag };
    if (sha) this.#shasVistos.add(sha);
    if (recordar) this.#memoria?.guardar({ datos, sha, etag });
  }

  #ponerPendientes(pendientes) {
    this.#pendientes = pendientes;
    this.#memoriaDePendientes?.guardar(pendientes.length ? pendientes : undefined);
  }

  /** Trae los cambios hechos desde otro dispositivo. Devuelve true si hubo cambios. */
  async refrescar() {
    if (this.#guardando || this.#pendientes.length) return false;
    const leido = await this.#leer(this.#servidor.etag);
    if (leido.sinCambios || leido.sha === this.#servidor.sha) {
      if (!leido.sinCambios) this.#servidor.etag = leido.etag;
      return false;
    }
    // Una versión que ya se reemplazó: GitHub respondió con datos atrasados.
    if (this.#shasVistos.has(leido.sha)) return false;
    if (this.#guardando || this.#pendientes.length) return false;
    this.#ponerServidor(validarDatos(leido.contenido).datos, leido.sha, leido.etag);
    this.#recalcular();
    depurar("Cambios desde otro dispositivo:", leido.sha);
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
      this.#ponerPendientes(this.#pendientes.filter((operacion) => !fallidas.has(operacion)));
      depurar("Cambios que ya no se pueden aplicar:", rechazadas);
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
  #memoria;
  #etag = null;
  actual = validarPrecios({});
  /** Links cuyo precio cambió en la última lectura (para resaltarlos). */
  cambiados = new Set();

  constructor({ github, repo, memoria = null }) {
    this.#github = github;
    this.#repo = repo;
    this.#memoria = memoria;
  }

  /** Usa la última copia guardada en este dispositivo, si hay. Devuelve true si había. */
  usarCopia() {
    const copia = this.#memoria?.leer();
    if (!copia || typeof copia !== "object" || !copia.contenido) return false;
    this.actual = validarPrecios(copia.contenido);
    this.#etag = typeof copia.etag === "string" ? copia.etag : null;
    return true;
  }

  /** Relee precios.json. Devuelve true si cambió. */
  async cargar() {
    let leido;
    try {
      leido = await this.#github.leer(this.#repo, "precios.json", this.#etag);
    } catch (error) {
      if (error instanceof NoEncontrado) return false; // Todavía no se consultó ningún precio.
      throw error;
    }
    if (leido.sinCambios) return false;
    this.#etag = leido.etag;
    const anteriores = this.actual.links;
    this.actual = validarPrecios(leido.contenido);
    this.cambiados = new Set(
      [...this.actual.links].filter(([link, { precio }]) => (anteriores.get(link)?.precio ?? precio) !== precio)
        .map(([link]) => link),
    );
    this.#memoria?.guardar({ etag: leido.etag, contenido: leido.contenido });
    return true;
  }

  entrada(link) {
    return link ? this.actual.links.get(link) ?? null : null;
  }
}
