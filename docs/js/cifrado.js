// Acceso con usuario y contraseña, sin servidor propio.
//
// La app guarda los datos en un repositorio privado de GitHub y necesita un
// token para leerlo. Ese token se publica en acceso.json, cifrado por separado
// para cada persona, que tiene su propio par de claves (ECDH P-256):
//
//   clave privada  --AES-GCM con la contraseña-->  usuarios[i].privada
//   token  --AES-GCM con la clave pública-->  usuarios[i].token
//
// La contraseña nunca se guarda: de ella se deriva una clave con PBKDF2-SHA256
// (600.000 iteraciones, lo que recomienda OWASP) que solo abre la clave
// privada. Para cifrar un token nuevo alcanza con las claves públicas: nadie
// tiene que cambiar su contraseña, y quien ya no está en el archivo no puede
// leerlo aunque conserve una copia vieja de acceso.json.
//
// Hasta diciembre de 2026 (versión 1 del archivo) todas las personas compartían
// una "clave de datos". Esas entradas se siguen pudiendo leer y se renuevan la
// próxima vez que la persona escribe su contraseña.
//
// Cada persona tiene su lista (listas/<id>.json); el id se guarda acá.
//
// Una persona es la administradora (la que hizo la configuración inicial):
// solo ella ve las opciones para sumar o borrar personas y cambiar el token.
// Sin un servidor propio esto ordena la app pero no es una barrera: todas las
// personas usan el mismo token.

import { ErrorDeValidacion, LARGO, limpiar, sinTildes, validarTexto } from "./texto.js";

const VERSION = 2;
const ITERACIONES = 600_000;
const ITERACIONES_MINIMAS = 100_000;
const ITERACIONES_MAXIMAS = 5_000_000;
const LARGO_MINIMO_CONTRASENIA = 10;
const LARGO_MAXIMO_CONTRASENIA = 200;
// Los tokens de GitHub son letras, números y guiones bajos ("github_pat_...").
const TOKEN = /^[A-Za-z0-9_]{30,255}$/;
const NOMBRE_USUARIO = /^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u;
const ID_DE_LISTA = /^l-[a-z0-9]{8,40}$/;

class ErrorDeAcceso extends Error {
  name = "ErrorDeAcceso";
}

const codificador = new TextEncoder();
const decodificador = new TextDecoder();

function aBase64(bytes) {
  let binario = "";
  for (const byte of bytes) binario += String.fromCharCode(byte);
  return btoa(binario);
}

function deBase64(texto) {
  return Uint8Array.from(atob(String(texto)), (caracter) => caracter.charCodeAt(0));
}

/** Clave con la que se identifica a una persona: "Matías" → "matias". */
function claveUsuario(nombre) {
  return sinTildes(nombre);
}

export function validarNombreUsuario(nombre) {
  const limpio = validarTexto(nombre, { campo: "el nombre", largo: LARGO.usuario });
  if (!NOMBRE_USUARIO.test(limpio)) {
    throw new ErrorDeValidacion("El nombre solo puede tener letras, números, espacios, puntos y guiones.");
  }
  return limpio;
}

export function validarContrasenia(contrasenia, repetida = contrasenia) {
  const texto = String(contrasenia ?? "");
  if ([...texto].length < LARGO_MINIMO_CONTRASENIA) {
    throw new ErrorDeValidacion(
      `La contraseña tiene que tener al menos ${LARGO_MINIMO_CONTRASENIA} caracteres. ` +
        "Sirve una frase de tres o cuatro palabras fácil de recordar.",
    );
  }
  if (texto.length > LARGO_MAXIMO_CONTRASENIA) {
    throw new ErrorDeValidacion("La contraseña es demasiado larga.");
  }
  if (texto !== repetida) throw new ErrorDeValidacion("Las contraseñas no coinciden.");
  return texto;
}

export function validarToken(token) {
  const limpio = String(token ?? "").trim();
  if (!TOKEN.test(limpio)) {
    throw new ErrorDeValidacion("Eso no parece un token de GitHub (empieza con github_pat_).");
  }
  return limpio;
}

async function derivarClave(contrasenia, sal, iteraciones) {
  const base = await crypto.subtle.importKey(
    "raw",
    codificador.encode(String(contrasenia).normalize("NFC")),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: iteraciones },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/** AES-GCM con un vector nuevo cada vez. `contexto` ata lo cifrado a su uso: con otro, no se abre. */
export async function cifrar(clave, bytes, contexto) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifrado = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: codificador.encode(contexto) },
    clave,
    bytes,
  );
  return { iv: aBase64(iv), datos: aBase64(new Uint8Array(cifrado)) };
}

export async function descifrar(clave, { iv, datos }, contexto) {
  const claro = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: deBase64(iv), additionalData: codificador.encode(contexto) },
    clave,
    deBase64(datos),
  );
  return new Uint8Array(claro);
}

// --- Cifrar para una persona con su clave pública (solo la abre su clave privada) ------

const CURVA = { name: "ECDH", namedCurve: "P-256" };

async function claveCompartida(privada, publica, efimera, uso) {
  const secreto = await crypto.subtle.deriveBits({ name: "ECDH", public: publica }, privada, 256);
  const base = await crypto.subtle.importKey("raw", secreto, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: efimera, info: codificador.encode("changuito") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    [uso],
  );
}

async function cifrarPara(publica, bytes, contexto) {
  const destino = await crypto.subtle.importKey("raw", deBase64(publica), CURVA, false, []);
  const par = await crypto.subtle.generateKey(CURVA, false, ["deriveBits"]);
  const efimera = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
  const clave = await claveCompartida(par.privateKey, destino, efimera, "encrypt");
  return { efimera: aBase64(efimera), ...(await cifrar(clave, bytes, contexto)) };
}

async function descifrarCon(privada, cifrado, contexto) {
  const efimera = deBase64(cifrado.efimera);
  const origen = await crypto.subtle.importKey("raw", efimera, CURVA, false, []);
  return descifrar(await claveCompartida(privada, origen, efimera, "decrypt"), cifrado, contexto);
}

// --- acceso.json -------------------------------------------------------------------------

const contextoDePrivada = (clave) => `changuito:privada:${clave}`;
const contextoDeToken = (clave) => `changuito:token:${clave}`;

/** Crea acceso.json con el token y las personas indicadas. */
export async function crearAcceso({ token, repoDatos, repoSitio, usuarios }) {
  const acceso = { version: VERSION, repo_datos: repoDatos, repo_sitio: repoSitio, usuarios: [] };
  for (const [indice, { nombre, contrasenia, lista }] of usuarios.entries()) {
    await agregarUsuario(acceso, token, nombre, contrasenia, { admin: indice === 0, lista: lista ?? undefined });
  }
  return acceso;
}

/** Id nuevo para el archivo de una lista, por ejemplo "l-k3j9x0a1qz". */
export function nuevoIdDeLista() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return `l-${Array.from(bytes, (byte) => (byte % 36).toString(36)).join("")}`;
}

/** Id de la lista de una persona, o null si falta o no es válido. */
export function listaDe(usuario) {
  return ID_DE_LISTA.test(String(usuario?.lista)) ? usuario.lista : null;
}

export async function agregarUsuario(
  acceso,
  token,
  nombre,
  contrasenia,
  { admin = false, lista = nuevoIdDeLista() } = {},
) {
  const limpio = validarNombreUsuario(nombre);
  const clave = claveUsuario(limpio);
  if (acceso.usuarios.some((usuario) => usuario.clave === clave)) {
    throw new ErrorDeValidacion(`Ya hay una persona que se llama «${limpio}».`);
  }
  acceso.usuarios.push({
    clave,
    nombre: limpio,
    lista,
    ...(admin ? { admin: true } : {}),
    ...(await entradaDeContrasenia(clave, token, contrasenia)),
  });
}

/** Lo que depende de la contraseña: un par de claves nuevo y el token cifrado para él. */
async function entradaDeContrasenia(clave, token, contrasenia) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const claveDeContrasenia = await derivarClave(validarContrasenia(contrasenia), sal, ITERACIONES);
  const par = await crypto.subtle.generateKey(CURVA, true, ["deriveBits"]);
  const privada = new Uint8Array(await crypto.subtle.exportKey("pkcs8", par.privateKey));
  const publica = aBase64(new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey)));
  return {
    sal: aBase64(sal),
    iteraciones: ITERACIONES,
    privada: await cifrar(claveDeContrasenia, privada, contextoDePrivada(clave)),
    publica,
    token: await tokenPara(clave, publica, token),
  };
}

function tokenPara(clave, publica, token) {
  return cifrarPara(publica, codificador.encode(validarToken(token)), contextoDeToken(clave));
}

/** Cambia la contraseña de una persona sin tocar su nombre, su lista ni su rol. */
export async function cambiarContrasenia(acceso, token, clave, contrasenia) {
  const usuario = usuariosDe(acceso).find((u) => u.clave === clave);
  if (!usuario) throw new ErrorDeAcceso("Esa persona ya no está en Changuito.");
  Object.assign(usuario, await entradaDeContrasenia(clave, token, contrasenia));
  delete usuario.iv; // Clave de datos de la versión 1.
  delete usuario.datos;
  ponerAlDia(acceso);
}

/** Cuando ya nadie usa la versión 1 del archivo, borra el token compartido. */
function ponerAlDia(acceso) {
  if (usuariosDe(acceso).some(esDeVersion1)) return;
  acceso.version = VERSION;
  delete acceso.token;
}

const esDeVersion1 = (usuario) => !usuario.publica;

/**
 * La persona administradora. En archivos de antes de que existieran los roles,
 * es la primera (la que hizo la configuración inicial).
 */
export function administrador(acceso) {
  const usuarios = usuariosDe(acceso);
  return usuarios.find((u) => u.admin === true) ?? usuarios[0] ?? null;
}

export function esAdministrador(acceso, clave) {
  return administrador(acceso)?.clave === clave;
}

/** Deja el rol anotado en el archivo (para los archivos de antes de los roles). */
export function fijarAdministrador(acceso) {
  const admin = administrador(acceso);
  if (admin && admin.admin !== true) admin.admin = true;
}

export function quitarUsuario(acceso, clave) {
  acceso.usuarios = acceso.usuarios.filter((usuario) => usuario.clave !== clave);
  ponerAlDia(acceso);
}

/**
 * Comprueba usuario y contraseña. Devuelve { usuario: {clave, nombre, lista},
 * token, renovar }: `renovar` es true si conviene volver a cifrar su entrada
 * (con `cambiarContrasenia`, aunque la contraseña sea la misma).
 * Lanza ErrorDeAcceso si no coinciden.
 */
export async function abrirAcceso(acceso, nombre, contrasenia) {
  const clave = claveUsuario(nombre);
  const usuario = usuariosDe(acceso).find((u) => u.clave === clave);
  if (!usuario || !contrasenia) throw new ErrorDeAcceso("Usuario o contraseña incorrectos.");
  const iteraciones = Number(usuario.iteraciones);
  if (!Number.isInteger(iteraciones) || iteraciones < ITERACIONES_MINIMAS || iteraciones > ITERACIONES_MAXIMAS) {
    throw new ErrorDeAcceso("El archivo de acceso está dañado.");
  }
  const renovar = esDeVersion1(usuario);
  let abierta; // La clave privada (o, en la versión 1, la clave de datos).
  try {
    const claveDeContrasenia = await derivarClave(contrasenia, deBase64(usuario.sal), iteraciones);
    abierta = renovar
      ? await descifrar(claveDeContrasenia, usuario, `changuito:usuario:${clave}`)
      : await descifrar(claveDeContrasenia, usuario.privada, contextoDePrivada(clave));
  } catch {
    throw new ErrorDeAcceso("Usuario o contraseña incorrectos.");
  }
  try {
    const token = renovar
      ? await tokenDeVersion1(acceso, abierta)
      : await descifrarCon(
          await crypto.subtle.importKey("pkcs8", abierta, CURVA, false, ["deriveBits"]),
          usuario.token,
          contextoDeToken(clave),
        );
    return {
      usuario: { clave, nombre: usuario.nombre, lista: listaDe(usuario) },
      token: validarToken(decodificador.decode(token)),
      renovar,
    };
  } catch {
    throw new ErrorDeAcceso("El archivo de acceso está dañado: hay que volver a cargar el token.");
  }
}

async function tokenDeVersion1(acceso, claveDeDatos) {
  const clave = await crypto.subtle.importKey("raw", claveDeDatos, "AES-GCM", false, ["decrypt"]);
  return descifrar(clave, acceso.token, "changuito:token");
}

/**
 * Reemplaza el token (por ejemplo, cuando vence). Devuelve las personas que se
 * quedan sin el token nuevo: las que todavía tienen una entrada de la versión 1
 * (hay que ponerles una contraseña nueva).
 */
export async function cambiarToken(acceso, token) {
  const sinToken = [];
  for (const usuario of usuariosDe(acceso)) {
    if (esDeVersion1(usuario)) sinToken.push(usuario);
    else usuario.token = await tokenPara(usuario.clave, usuario.publica, token);
  }
  return sinToken;
}

/** Lista de personas de acceso.json (vacía si el archivo no es válido). */
export function usuariosDe(acceso) {
  return Array.isArray(acceso?.usuarios)
    ? acceso.usuarios.filter((u) => u && typeof u.clave === "string" && typeof u.sal === "string")
    : [];
}

export function nombreVisible(usuario) {
  return limpiar(usuario?.nombre) || usuario?.clave || "";
}
