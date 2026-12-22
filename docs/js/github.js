// Cliente mínimo de la API de GitHub: leer, guardar y borrar archivos JSON y
// disparar el lector de precios (GitHub Actions).
//
// Solo se aceptan repositorios con forma "dueño/nombre" y una lista cerrada
// de archivos: las listas se identifican con un id generado por la app
// ("l-k3j9x0a1qz"), nunca con texto escrito por una persona. Así no se puede
// leer ni escribir otro archivo del repositorio.

import { depurar } from "./depurar.js";

const API = "https://api.github.com";
const VERSION_API = "2026-03-10";
const REPO = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const RUTAS_FIJAS = new Set(["precios.json", "docs/acceso.json"]);
const RUTA_DE_LISTA = /^listas\/l-[a-z0-9]{8,40}\.json$/;
const FLUJO_PRECIOS = "precios.yml";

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

const codificador = new TextEncoder();
const decodificador = new TextDecoder();

export function textoABase64(texto) {
  const bytes = codificador.encode(texto);
  let binario = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binario += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binario);
}

export function base64ATexto(base64) {
  const binario = atob(String(base64).replace(/\s/g, ""));
  return decodificador.decode(Uint8Array.from(binario, (caracter) => caracter.charCodeAt(0)));
}

export function json(datos) {
  return `${JSON.stringify(datos, null, 1)}\n`;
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

  async #pedir(metodo, ruta, { cuerpo, encabezados = {} } = {}) {
    let respuesta;
    try {
      respuesta = await this.#fetch(`${API}${ruta}`, {
        method: metodo,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${this.#token}`,
          "X-GitHub-Api-Version": VERSION_API,
          ...(cuerpo === undefined ? {} : { "Content-Type": "application/json" }),
          ...encabezados,
        },
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
        cache: "no-store",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      });
    } catch {
      depurar("GitHub:", metodo, ruta, "sin conexión");
      throw new ErrorDeRed("No hay conexión con GitHub. Revisá Internet y probá de nuevo.");
    }
    depurar("GitHub:", metodo, ruta, respuesta.status);
    if (respuesta.status === 304) return { estado: 304, datos: null, etag: null };
    if (respuesta.ok) {
      const datos = respuesta.status === 204 ? null : await respuesta.json();
      return { estado: respuesta.status, datos, etag: respuesta.headers.get("ETag") };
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
   * Lee un archivo JSON. Con `etag`, si no cambió devuelve { sinCambios: true }.
   * Si no existe lanza NoEncontrado.
   */
  async leer(repo, ruta, etag = null) {
    const { estado, datos, etag: nuevaEtag } = await this.#pedir(
      "GET",
      `/repos/${validarRepo(repo)}/contents/${validarRuta(ruta)}`,
      { encabezados: etag ? { "If-None-Match": etag } : {} },
    );
    if (estado === 304) return { sinCambios: true };
    if (datos?.encoding !== "base64" || typeof datos.content !== "string") {
      throw new ErrorDeGitHub(`No se pudo leer ${ruta} (¿es demasiado grande?).`);
    }
    let contenido;
    try {
      contenido = JSON.parse(base64ATexto(datos.content));
    } catch {
      throw new ErrorDeGitHub(`${ruta} está dañado (no es JSON válido).`);
    }
    return { sinCambios: false, contenido, sha: datos.sha, etag: nuevaEtag };
  }

  /** Guarda un archivo JSON. `sha` es el de la versión que se leyó (null si es nuevo). */
  async guardar(repo, ruta, contenido, sha, mensaje) {
    const { datos } = await this.#pedir(
      "PUT",
      `/repos/${validarRepo(repo)}/contents/${validarRuta(ruta)}`,
      {
        cuerpo: {
          message: mensaje,
          content: textoABase64(json(contenido)),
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
   * Dispara el lector de precios. Sin link actualiza todos los productos.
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

  /** { enCola, terminada, exito } de una corrida del lector de precios. */
  async estadoCorrida(repo, id) {
    const { datos } = await this.#pedir(
      "GET",
      `/repos/${validarRepo(repo)}/actions/runs/${encodeURIComponent(id)}`,
    );
    const estado = datos?.status;
    return {
      enCola: estado !== "in_progress" && estado !== "completed",
      terminada: estado === "completed",
      exito: datos?.conclusion === "success",
    };
  }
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
