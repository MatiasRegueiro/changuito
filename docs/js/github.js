// Cliente mínimo de la API de GitHub: leer, guardar y borrar archivos JSON y
// disparar el lector de precios (GitHub Actions).
//
// Solo se aceptan repositorios con forma "dueño/nombre" y una lista cerrada
// de archivos: las listas se identifican con un id generado por la app
// ("l-k3j9x0a1qz"), nunca con texto escrito por una persona. Así no se puede
// leer ni escribir otro archivo del repositorio.

import { anotar } from "./registro.js";
import { aBase64, aBytes, deBytes } from "./utiles.js";

const API = "https://api.github.com";
const VERSION_API = "2026-03-10";
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const RUTAS_FIJAS = new Set(["precios.json", "docs/acceso.json"]);
const RUTA_DE_LISTA = /^listas\/l-[a-z0-9]{8,40}\.json$/;
const FLUJO_PRECIOS = "precios.yml";
const PASO_DE_GUARDAR = "Guardar precios.json"; // Se llama así en ese flujo.
// El archivo tal cual, en lugar de envuelto en base64: baja un 28% menos.
const CRUDO = "application/vnd.github.raw+json";
// Lo máximo que el navegador termina de mandar aunque se cierre la página.
const MAXIMO_AL_CERRAR = 60_000;

export class ErrorDeGitHub extends Error {
  name = "ErrorDeGitHub";

  constructor(mensaje, estado = 0) {
    super(mensaje);
    this.estado = estado;
  }
}

/** Otra persona guardó el archivo antes: hay que releerlo y reintentar. */
export class ErrorDeConflicto extends ErrorDeGitHub {
  name = "ErrorDeConflicto";
}

/** El token venció, se borró o no tiene permiso. */
export class ErrorDeToken extends ErrorDeGitHub {
  name = "ErrorDeToken";
}

export class ErrorDeRed extends ErrorDeGitHub {
  name = "ErrorDeRed";
}

export class NoEncontrado extends ErrorDeGitHub {
  name = "NoEncontrado";
}

export function validarRepo(repo) {
  if (!REPO.test(String(repo ?? ""))) throw new ErrorDeGitHub(`Repositorio inválido: ${repo}`);
  return repo;
}

function validarRuta(ruta) {
  if (!RUTAS_FIJAS.has(ruta) && !RUTA_DE_LISTA.test(ruta)) {
    throw new ErrorDeGitHub(`Archivo no permitido: ${ruta}`);
  }
  return ruta;
}

/** Ruta del archivo de una lista ("listas/l-....json"). */
export function rutaDeLista(id) {
  return validarRuta(`listas/${id}.json`);
}

/**
 * JSON con un elemento por renglón: ocupa poco y en el historial de GitHub se
 * sigue viendo qué cambió.
 */
export function json(datos) {
  const campos = Object.entries(datos).map(([clave, valor]) => {
    const enRenglones = Array.isArray(valor) && valor.length > 0;
    const texto = enRenglones ? `[\n${valor.map((v) => JSON.stringify(v)).join(",\n")}\n]` : JSON.stringify(valor);
    return `${JSON.stringify(clave)}: ${texto}`;
  });
  return `{\n${campos.join(",\n")}\n}\n`;
}

/**
 * El identificador que le da git a un archivo con ese contenido. Es también su
 * ETag: con él se le puede preguntar a GitHub si el archivo sigue igual.
 */
async function shaDeGit(bytes) {
  const encabezado = aBytes(`blob ${bytes.length}\0`);
  const todo = new Uint8Array(encabezado.length + bytes.length);
  todo.set(encabezado);
  todo.set(bytes, encabezado.length);
  const resumen = new Uint8Array(await crypto.subtle.digest("SHA-1", todo));
  return Array.from(resumen, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

export class GitHub {
  #token;
  #fetch;
  #ramas = new Map();

  constructor(token, { fetch = globalThis.fetch.bind(globalThis) } = {}) {
    this.#token = token;
    this.#fetch = fetch;
  }

  /** Desde ahora usa este token (al reemplazar el que venció). */
  ponerToken(token) {
    this.#token = token;
  }

  /** Hace un pedido. Devuelve { estado, datos }: el JSON o, con `crudo`, los bytes. */
  async #pedir(metodo, ruta, { cuerpo, encabezados = {}, crudo = false } = {}) {
    const texto = cuerpo === undefined ? undefined : JSON.stringify(cuerpo);
    const inicio = performance.now();
    const contar = (resultado) =>
      anotar(`GitHub: ${metodo} ${nombreCorto(ruta)}: ${resultado} en ${Math.round(performance.now() - inicio)} ms`);
    let respuesta;
    try {
      respuesta = await this.#fetch(`${API}${ruta}`, {
        method: metodo,
        headers: {
          Accept: crudo ? CRUDO : "application/vnd.github+json",
          Authorization: `Bearer ${this.#token}`,
          "X-GitHub-Api-Version": VERSION_API,
          ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
          ...encabezados,
        },
        body: texto,
        // Si se está cerrando la página, el navegador termina igual de mandarlo.
        keepalive: Boolean(globalThis.document?.hidden && texto && texto.length < MAXIMO_AL_CERRAR),
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch {
      contar("sin conexión");
      throw new ErrorDeRed("No hay conexión con GitHub. Revisá Internet y probá de nuevo.");
    }
    contar(respuesta.status);
    const estado = respuesta.status;
    if (estado === 204 || estado === 304) return { estado, datos: null };
    if (respuesta.ok) {
      const datos = crudo ? new Uint8Array(await respuesta.arrayBuffer()) : await respuesta.json();
      return { estado, datos };
    }
    throw await errorDeRespuesta(respuesta);
  }

  async #rama(repo) {
    if (!this.#ramas.has(repo)) {
      const { datos } = await this.#pedir("GET", `/repos/${validarRepo(repo)}`);
      this.#ramas.set(repo, String(datos?.default_branch || "main"));
    }
    return this.#ramas.get(repo);
  }

  /**
   * Lee un archivo JSON: { contenido, sha }. Con `sha` (el de la versión que ya
   * se tiene), si no cambió devuelve { sinCambios: true } sin volver a bajarlo.
   * Si no existe lanza NoEncontrado.
   */
  async leer(repo, ruta, sha = null) {
    const { estado, datos: bytes } = await this.#pedir(
      "GET",
      `/repos/${validarRepo(repo)}/contents/${validarRuta(ruta)}`,
      { crudo: true, encabezados: sha ? { "If-None-Match": `"${sha}"` } : {} },
    );
    if (estado === 304) return { sinCambios: true };
    let contenido;
    try {
      contenido = JSON.parse(deBytes(bytes));
    } catch {
      throw new ErrorDeGitHub(`${ruta} está dañado (no es JSON válido).`);
    }
    return { sinCambios: false, contenido, sha: await shaDeGit(bytes) };
  }

  /**
   * Guarda un archivo JSON y devuelve su sha nuevo. `sha` es el de la versión
   * que se leyó (null si es nuevo).
   */
  async guardar(repo, ruta, contenido, sha, mensaje) {
    const { datos } = await this.#pedir(
      "PUT",
      `/repos/${validarRepo(repo)}/contents/${validarRuta(ruta)}`,
      {
        cuerpo: {
          message: mensaje,
          content: aBase64(aBytes(json(contenido))),
          ...(sha ? { sha } : {}),
        },
      },
    );
    return datos?.content?.sha ?? null;
  }

  /** Borra un archivo. `sha` es el de la versión que se leyó. */
  async borrar(repo, ruta, sha, mensaje) {
    await this.#pedir("DELETE", `/repos/${validarRepo(repo)}/contents/${validarRuta(ruta)}`, {
      cuerpo: { message: mensaje, sha },
    });
  }

  /** Comprueba que el lector de precios está en el repositorio y el token puede usarlo. */
  async comprobarLectorDePrecios(repo) {
    await this.#pedir("GET", `/repos/${validarRepo(repo)}/actions/workflows/${FLUJO_PRECIOS}`);
  }

  /** Comprueba que el token puede leer el repositorio. */
  async comprobarRepo(repo) {
    const { datos } = await this.#pedir("GET", `/repos/${validarRepo(repo)}`);
    this.#ramas.set(repo, String(datos?.default_branch || "main"));
    return { privado: datos?.private === true };
  }

  /**
   * Dispara el lector de precios. Sin link (o varios, separados por un espacio)
   * actualiza todos los productos.
   * Devuelve el número de corrida (o null si GitHub no lo informa).
   */
  async pedirPrecios(repo, link = "") {
    const desde = new Date(Date.now() - 10_000).toISOString();
    const { datos } = await this.#pedir(
      "POST",
      `/repos/${validarRepo(repo)}/actions/workflows/${FLUJO_PRECIOS}/dispatches`,
      {
        cuerpo: {
          ref: await this.#rama(repo),
          inputs: link ? { link } : {},
          return_run_details: true,
        },
      },
    );
    const id = Number(datos?.workflow_run_id);
    return Number.isSafeInteger(id) && id > 0 ? id : this.#ultimaCorrida(repo, desde);
  }

  async #ultimaCorrida(repo, desde) {
    for (let intento = 0; intento < 5; intento += 1) {
      await esperar(2000);
      const { datos } = await this.#pedir(
        "GET",
        `/repos/${validarRepo(repo)}/actions/workflows/${FLUJO_PRECIOS}/runs?event=workflow_dispatch&per_page=5&created=${encodeURIComponent(`>=${desde}`)}`,
      );
      const corrida = datos?.workflow_runs?.[0];
      if (corrida?.id) return Number(corrida.id);
    }
    return null;
  }

  /**
   * En qué va una corrida del lector de precios: { fase, terminada, exito }.
   * `fase` es "en cola", "consultando" o "guardando". Termina cuando los precios
   * ya están guardados: lo que sigue (cerrar la máquina) no hace falta esperarlo.
   */
  async estadoCorrida(repo, id) {
    const { datos } = await this.#pedir(
      "GET",
      `/repos/${validarRepo(repo)}/actions/runs/${encodeURIComponent(id)}/jobs`,
    );
    const { status, conclusion, steps = [] } = datos?.jobs?.[0] ?? {};
    const guardar = steps.find((paso) => paso.name === PASO_DE_GUARDAR);
    const guardados = guardar?.conclusion === "success";
    let fase = "consultando";
    if (guardar?.status === "in_progress") fase = "guardando";
    else if (status !== "in_progress") fase = "en cola";
    return {
      fase,
      terminada: guardados || status === "completed",
      exito: guardados || conclusion === "success",
    };
  }
}

/** "/repos/ana/changuito-datos/contents/precios.json" → "precios.json". */
function nombreCorto(ruta) {
  return ruta.replace(/^\/repos\/[^/]+\/[^/]+\/?/, "").replace(/^contents\/|\?.*$/g, "") || "repositorio";
}

async function errorDeRespuesta(respuesta) {
  let mensaje = "";
  try {
    mensaje = String((await respuesta.json())?.message ?? "");
  } catch {
    // Sin cuerpo JSON.
  }
  const estado = respuesta.status;
  if (estado === 401) {
    return new ErrorDeToken("GitHub rechazó el token: venció o lo borraron.", estado);
  }
  if (estado === 403 || estado === 429) {
    const { headers } = respuesta;
    if (estado === 429 || headers.get("x-ratelimit-remaining") === "0" || headers.has("retry-after")) {
      return new ErrorDeGitHub("GitHub pide esperar un rato antes de seguir. Probá en unos minutos.", estado);
    }
    return new ErrorDeToken("El token no tiene permiso para esto (revisá sus permisos).", estado);
  }
  if (estado === 404) return new NoEncontrado("No se encontró en GitHub (o el token no tiene acceso).", estado);
  if (estado === 409 || (estado === 422 && /sha/i.test(mensaje))) {
    return new ErrorDeConflicto("El archivo cambió mientras se guardaba.", estado);
  }
  if (estado >= 500) return new ErrorDeGitHub("GitHub tuvo un problema. Probá de nuevo en un rato.", estado);
  return new ErrorDeGitHub(`GitHub respondió un error (${estado})${mensaje ? `: ${mensaje}` : ""}.`, estado);
}

export function esperar(milisegundos) {
  return new Promise((resolver) => setTimeout(resolver, milisegundos));
}
