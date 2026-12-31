// Sesión de este dispositivo y archivo de acceso (acceso.json).

import { cifrarEnDispositivo, descifrarEnDispositivo, olvidarClave } from "./boveda.js";
import { listaDe } from "./cifrado.js";
import { PLAZO, validarRepo } from "./github.js";
import { borrarPreferencias, guardarPreferencia, leerPreferencia } from "./preferencias.js";
import { anotar } from "./registro.js";
import { UN_DIA } from "./utiles.js";

const RUTA_ACCESO = "docs/acceso.json";
const DIAS_SIN_USO = 90;

/** Lee acceso.json publicado en la página. Devuelve null si no existe. */
export async function leerAccesoPublicado() {
  let respuesta;
  try {
    // El parámetro evita la copia guardada por GitHub Pages (hasta 10 minutos).
    respuesta = await fetch(`acceso.json?v=${Date.now()}`, {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(PLAZO),
    });
    if (respuesta.ok) return await respuesta.json();
  } catch {
    throw new Error("No hay conexión. Revisá Internet y probá de nuevo.");
  }
  if (respuesta.status === 404) return null;
  throw new Error(`No se pudo leer acceso.json (${respuesta.status}). Probá en un rato.`);
}

/** Lee acceso.json desde GitHub (versión al día, con su sha para guardarlo). */
export async function leerAcceso(github, repoSitio) {
  const { contenido, sha } = await github.leer(repoSitio, RUTA_ACCESO);
  return { acceso: contenido, sha };
}

export function guardarAcceso(github, repoSitio, acceso, sha, mensaje) {
  return github.guardar(repoSitio, RUTA_ACCESO, acceso, sha, mensaje);
}

function esValida(sesion) {
  try {
    return (
      typeof sesion?.token === "string" &&
      typeof sesion?.nombre === "string" &&
      typeof sesion?.clave === "string" &&
      Boolean(listaDe(sesion) && validarRepo(sesion.repoDatos) && validarRepo(sesion.repoSitio))
    );
  } catch {
    return false; // Repositorio inválido.
  }
}

/**
 * La sesión guardada, o null si no hay, no se puede leer o hace más de
 * DIAS_SIN_USO días que no se usa Changuito en este dispositivo.
 */
export async function leerSesion() {
  const guardada = leerPreferencia("sesion", null);
  if (!guardada) return null;
  let sesion;
  try {
    sesion = JSON.parse(await descifrarEnDispositivo(guardada));
  } catch {
    return null; // Está dañada, o el navegador perdió la clave: hay que volver a entrar.
  }
  if (!esValida(sesion)) return null;
  const { usada, ...resto } = sesion;
  const sinUso = Date.now() - usada;
  if (sinUso > DIAS_SIN_USO * UN_DIA) {
    await cerrarSesion(`Pasaron más de ${DIAS_SIN_USO} días sin usar Changuito acá: volvé a entrar.`);
    return null;
  }
  if (sinUso > UN_DIA) await guardarSesion(resto); // Anota el uso.
  return resto;
}

// Guardar y cerrar van en fila: si se piden seguidos, vale el último.
let fila = Promise.resolve();
function enFila(tarea) {
  fila = fila.then(tarea);
  return fila;
}

/**
 * Guarda la sesión, cifrada, con la fecha de hoy como último uso. Si el
 * navegador no permite cifrarla, no se guarda: dura hasta cerrar la página.
 */
export function guardarSesion(sesion) {
  return enFila(async () => {
    let cifrada;
    try {
      cifrada = await cifrarEnDispositivo(JSON.stringify({ ...sesion, usada: Date.now() }));
    } catch (error) {
      anotar(`No se pudo cifrar la sesión: ${error}`, error);
    }
    guardarPreferencia("sesion", cifrada);
  });
}

/** Borra todo lo guardado de la persona en este dispositivo. */
export function cerrarSesion(aviso = "") {
  return enFila(async () => {
    guardarPreferencia("sesion", undefined);
    guardarPreferencia("corridas", undefined);
    // Las copias de las listas y de los precios (para abrir al instante) y el carrito.
    borrarPreferencias("copia:");
    guardarPreferencia("carrito", undefined);
    guardarPreferencia("aviso", aviso || undefined);
    try {
      await olvidarClave();
    } catch {
      // Sin IndexedDB no hay clave que borrar.
    }
  });
}

/** Mensaje para mostrar al entrar (por ejemplo, "tu usuario fue borrado"); se lee una vez. */
export function leerAviso() {
  const aviso = leerPreferencia("aviso", "");
  guardarPreferencia("aviso", undefined);
  return typeof aviso === "string" ? aviso : "";
}
