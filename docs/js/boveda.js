// Cifra lo que queda guardado en este dispositivo (la sesión, que tiene el token).
//
// La clave la genera el navegador y queda en IndexedDB como "no exportable":
// sirve para cifrar y descifrar desde esta página, pero ningún programa puede
// leerla ni copiarla. Así, una copia de los datos del navegador (un respaldo,
// un archivo robado) no alcanza para sacar el token.

import { cifrar, descifrar } from "./cifrado.js";

const BASE = "changuito";
const ALMACEN = "claves";
const CLAVE = "sesion";
const CONTEXTO = "changuito:sesion";

const codificador = new TextEncoder();
const decodificador = new TextDecoder();

function esperarPedido(pedido) {
  return new Promise((resolver, rechazar) => {
    pedido.onsuccess = () => resolver(pedido.result);
    pedido.onerror = () => rechazar(pedido.error);
  });
}

/** Hace `tarea(almacen)` (un pedido de IndexedDB) y devuelve su resultado. */
async function conClaves(modo, tarea) {
  const apertura = indexedDB.open(BASE, 1);
  apertura.onupgradeneeded = () => apertura.result.createObjectStore(ALMACEN);
  const base = await esperarPedido(apertura);
  try {
    return await esperarPedido(tarea(base.transaction(ALMACEN, modo).objectStore(ALMACEN)));
  } finally {
    base.close();
  }
}

const leerClave = () => conClaves("readonly", (almacen) => almacen.get(CLAVE));

async function leerOCrearClave() {
  const guardada = await leerClave();
  if (guardada) return guardada;
  const nueva = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
  try {
    await conClaves("readwrite", (almacen) => almacen.add(nueva, CLAVE));
    return nueva;
  } catch (error) {
    // Otra pestaña la creó mientras tanto: vale esa.
    const deOtra = await leerClave();
    if (!deOtra) throw error;
    return deOtra;
  }
}

export async function cifrarEnDispositivo(texto) {
  return cifrar(await leerOCrearClave(), codificador.encode(texto), CONTEXTO);
}

/** Lanza un error si la clave ya no está o los datos no son de este dispositivo. */
export async function descifrarEnDispositivo(cifrado) {
  const clave = await leerClave();
  if (!clave) throw new Error("No está la clave de este dispositivo.");
  return decodificador.decode(await descifrar(clave, cifrado, CONTEXTO));
}

/** Borra la clave: lo que se haya cifrado con ella ya no se puede leer. */
export function olvidarClave() {
  return conClaves("readwrite", (almacen) => almacen.delete(CLAVE));
}
