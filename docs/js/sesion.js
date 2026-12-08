// Sesión de esta compu y archivo de acceso (acceso.json).

import { listaDe } from "./cifrado.js";
import { validarRepo } from "./github.js";
import { borrarPreferencias, guardarPreferencia, leerPreferencia } from "./preferencias.js";

const RUTA_ACCESO = "docs/acceso.json";

/** Lee acceso.json publicado en la página. Devuelve null si no existe. */
export async function leerAccesoPublicado() {
  // El parámetro evita la copia guardada por GitHub Pages (hasta 10 minutos).
  const respuesta = await fetch(`acceso.json?v=${Date.now()}`, {
    cache: "no-store",
    credentials: "omit",
  });
  if (respuesta.status === 404) return null;
  if (!respuesta.ok) throw new Error(`No se pudo leer acceso.json (${respuesta.status}).`);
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

/** La sesión guardada, o null si no hay, está dañada o es de una versión vieja (sin lista propia). */
export function leerSesion() {
  const sesion = leerPreferencia("sesion", null);
  try {
    if (
      typeof sesion?.token === "string" &&
      typeof sesion?.nombre === "string" &&
      typeof sesion?.clave === "string" &&
      listaDe(sesion) &&
      validarRepo(sesion.repoDatos) &&
      validarRepo(sesion.repoSitio)
    ) {
      return sesion;
    }
  } catch {
    // Repositorio inválido: se vuelve a entrar.
  }
  return null;
}

export function guardarSesion(sesion) {
  guardarPreferencia("sesion", sesion);
}

export function cerrarSesion(aviso = "") {
  guardarPreferencia("sesion", undefined);
  guardarPreferencia("corridas", undefined);
  // Las copias de las listas y de los precios (para abrir al instante) y el carrito.
  borrarPreferencias("copia:");
  guardarPreferencia("carrito", undefined);
  guardarPreferencia("aviso", aviso || undefined);
}

/** Mensaje para mostrar al entrar (por ejemplo, "tu usuario fue borrado"); se lee una vez. */
export function leerAviso() {
  const aviso = leerPreferencia("aviso", "");
  guardarPreferencia("aviso", undefined);
  return typeof aviso === "string" ? aviso : "";
}
