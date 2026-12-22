// Sesión de este dispositivo y archivo de acceso (acceso.json).

import { cifrarEnDispositivo, descifrarEnDispositivo, olvidarClave } from "./boveda.js";
import { abrirAcceso, cambiarContrasenia, listaDe } from "./cifrado.js";
import { depurar } from "./depurar.js";
import { GitHub, validarRepo } from "./github.js";
import { borrarPreferencias, guardarPreferencia, leerPreferencia } from "./preferencias.js";

const RUTA_ACCESO = "docs/acceso.json";
const DIAS_SIN_USO = 90;
const UN_DIA = 24 * 60 * 60_000;

/** Lee acceso.json publicado en la página. Devuelve null si no existe. */
export async function leerAccesoPublicado() {
  let respuesta;
  try {
    // El parámetro evita la copia guardada por GitHub Pages (hasta 10 minutos).
    respuesta = await fetch(`acceso.json?v=${Date.now()}`, { cache: "no-store", credentials: "omit" });
  } catch {
    throw new Error("No hay conexión. Revisá Internet y probá de nuevo.");
  }
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error(`No se pudo leer acceso.json (${respuesta.status}). Probá en un rato.`);
  return respuesta.json();
}

/** Lee acceso.json desde GitHub (versión al día, con su sha para guardarlo). */
export async function leerAcceso(github, repoSitio) {
  const { contenido, sha } = await github.leer(repoSitio, RUTA_ACCESO);
  return { acceso: contenido, sha };
}

export function guardarAcceso(github, repoSitio, acceso, sha, mensaje) {
  return github.guardar(repoSitio, RUTA_ACCESO, acceso, sha, mensaje);
}

/**
 * Vuelve a cifrar la entrada de una persona con la versión actual de
 * acceso.json (ver cifrado.js), con su misma contraseña. Se hace al entrar, sin
 * esperar: si falla, se intenta la próxima vez.
 */
export async function renovarAcceso({ token, repoSitio, clave, nombre }, contrasenia) {
  try {
    const github = new GitHub(token);
    const { acceso, sha } = await leerAcceso(github, repoSitio);
    const abierto = await abrirAcceso(acceso, clave, contrasenia);
    if (!abierto.renovar) return;
    await cambiarContrasenia(acceso, abierto.token, clave, contrasenia);
    await guardarAcceso(github, repoSitio, acceso, sha, `Cifrado al día para ${nombre}`);
  } catch (error) {
    depurar("No se pudo renovar el cifrado del acceso:", error);
  }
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
 * La sesión guardada, o null si no hay, está dañada o hace más de DIAS_SIN_USO
 * días que no se usa Changuito en este dispositivo (en ese caso, la cierra).
 */
export async function leerSesion() {
  const guardada = leerPreferencia("sesion", null);
  if (!guardada) return null;
  let sesion = guardada; // Las de antes de cifrarlas: se cifran al volver a guardarla.
  if (typeof guardada.datos === "string") {
    try {
      sesion = JSON.parse(await descifrarEnDispositivo(guardada));
    } catch {
      return null; // Se borraron los datos del navegador (o parte): hay que volver a entrar.
    }
  }
  if (!esValida(sesion)) return null;
  const { usada, ...resto } = sesion;
  const sinUso = Date.now() - usada; // NaN si la guardó una versión anterior.
  if (sinUso > DIAS_SIN_USO * UN_DIA) {
    await cerrarSesion(`Pasaron más de ${DIAS_SIN_USO} días sin usar Changuito acá: volvé a entrar.`);
    return null;
  }
  if (!(sinUso < UN_DIA)) await guardarSesion(resto); // Anota el uso (y cifra las viejas).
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
      depurar("No se pudo cifrar la sesión:", error);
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
