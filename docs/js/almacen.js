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

import { ErrorDeConflicto, NoEncontrado } from "./github.js";
import { aplicarOperacion, aplicarOperaciones, datosVacios, validarDatos } from "./modelo.js";
import { validarPrecios } from "./precios.js";
import { anotar } from "./registro.js";
import { ErrorDeValidacion } from "./texto.js";

const ESPERA = 700;
const INTENTOS_POR_CONFLICTO = 5;

export class Lista extends EventTarget {
  #github;
  #repo;
  #ruta;
  #usuario;
  #servidor = null; // { datos, sha }; sha null = el archivo todavía no existe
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

  /** Lee el archivo; con `sha`, solo si cambió. */
  async #leer(sha = null) {
    try {
      return await this.#github.leer(this.#repo, this.#ruta, sha);
    } catch (error) {
      if (!(error instanceof NoEncontrado)) throw error;
      return { sinCambios: false, contenido: datosVacios(), sha: null };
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
    const sha = typeof copia.sha === "string" ? copia.sha : null;
    this.#ponerServidor(validarDatos(copia.datos).datos, sha, false);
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
    const leido = await this.#leer(this.#servidor?.sha);
    // Sin cambios, o atrasado: mientras se leía se guardó una versión más nueva.
    if (leido.sinCambios || (this.#servidor && this.#shasVistos.has(leido.sha))) {
      return { descartados: 0, cambio: false };
    }
    const { datos, descartados } = validarDatos(leido.contenido);
    this.#ponerServidor(datos, leido.sha);
    this.#recalcular();
    return { descartados, cambio: true };
  }

  /**
   * Aplica una operación (se ve enseguida) y programa el guardado. Devuelve
   * { sinLinks }: cuántos productos perdieron un link que ya no corresponde.
   */
  hacer(operacion) {
    const resultado = aplicarOperacion(this.datos, operacion);
    anotar(`Cambio (${operacion.tipo})${resultado.aplicada ? "" : `, rechazado: ${resultado.motivo}`}`, operacion);
    if (!resultado.aplicada) throw new ErrorDeValidacion(resultado.motivo);
    this.#ponerPendientes([...this.#pendientes, operacion]);
    this.datos = resultado.datos;
    this.#avisar("cambio", { origen: "local" });
    this.#programar();
    return { sinLinks: resultado.sinLinks };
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
          // Al reabrir puede quedar pendiente algo que sí se había llegado a guardar.
          const yaEstaba = this.#servidor.sha && JSON.stringify(datos) === JSON.stringify(this.#servidor.datos);
          const sha = yaEstaba ? this.#servidor.sha : await this.#github.guardar(
            this.#repo,
            this.#ruta,
            datos,
            this.#servidor.sha,
            `Cambios de ${this.#usuario} desde Changuito`,
          );
          anotar(`Cambios guardados: ${enviadas.length - rechazadas.length}; rechazados: ${rechazadas.length}`, rechazadas);
          this.#ponerServidor(datos, sha);
          this.#ponerPendientes(this.#pendientes.slice(enviadas.length));
          this.error = null;
          this.#recalcular();
          if (rechazadas.length) this.#avisar("rechazadas", { rechazadas });
          this.#avisar("cambio", { origen: "guardado" });
          this.#avisar("guardado");
          return;
        } catch (error) {
          if (!(error instanceof ErrorDeConflicto) || intento >= INTENTOS_POR_CONFLICTO) throw error;
          anotar(`Conflicto al guardar (intento ${intento}): se relee la lista y se vuelven a aplicar los cambios`);
          await this.#releer();
        }
      }
    } catch (error) {
      anotar(`No se pudo guardar: ${error}`, error);
      this.error = error;
      this.#avisar("error", { error });
    }
  }

  async #releer() {
    const leido = await this.#leer();
    this.#ponerServidor(validarDatos(leido.contenido).datos, leido.sha);
  }

  #ponerServidor(datos, sha, recordar = true) {
    this.#servidor = { datos, sha };
    if (sha) this.#shasVistos.add(sha);
    if (recordar) this.#memoria?.guardar({ datos, sha });
  }

  #ponerPendientes(pendientes) {
    this.#pendientes = pendientes;
    this.#memoriaDePendientes?.guardar(pendientes.length ? pendientes : undefined);
  }

  /** Trae los cambios hechos desde otro dispositivo. Devuelve true si hubo cambios. */
  async refrescar() {
    if (this.#guardando || this.#pendientes.length) return false;
    const leido = await this.#leer(this.#servidor.sha);
    // Sin cambios, o una versión que ya se reemplazó: GitHub contestó con datos atrasados.
    if (leido.sinCambios || leido.sha === this.#servidor.sha || this.#shasVistos.has(leido.sha)) return false;
    if (this.#guardando || this.#pendientes.length) return false;
    this.#ponerServidor(validarDatos(leido.contenido).datos, leido.sha);
    this.#recalcular();
    anotar("La lista cambió desde otro dispositivo");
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
      anotar(`Cambios que ya no se pueden aplicar: ${rechazadas.length}`, rechazadas);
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
  #sha = null;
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
    this.#sha = typeof copia.sha === "string" ? copia.sha : null;
    return true;
  }

  /** Relee precios.json. Devuelve true si cambió. */
  async cargar() {
    let leido;
    try {
      leido = await this.#github.leer(this.#repo, "precios.json", this.#sha);
    } catch (error) {
      if (error instanceof NoEncontrado) return false; // Todavía no se consultó ningún precio.
      throw error;
    }
    if (leido.sinCambios) return false;
    this.#sha = leido.sha;
    const anteriores = this.actual.links;
    this.actual = validarPrecios(leido.contenido);
    this.cambiados = new Set(
      [...this.actual.links].filter(([link, { precio }]) => (anteriores.get(link)?.precio ?? precio) !== precio)
        .map(([link]) => link),
    );
    this.#memoria?.guardar({ sha: leido.sha, contenido: leido.contenido });
    return true;
  }

  entrada(link) {
    return link ? this.actual.links.get(link) ?? null : null;
  }
}
