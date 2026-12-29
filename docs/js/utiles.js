// Lo que comparten varios módulos: texto como bytes, códigos al azar, redondeo.

export const UN_DIA = 24 * 60 * 60_000; // ms

const codificador = new TextEncoder();
const decodificador = new TextDecoder();
const POR_VEZ = 0x8000; // Bytes que se pasan juntos a String.fromCharCode.

export const aBytes = (texto) => codificador.encode(texto);
export const deBytes = (bytes) => decodificador.decode(bytes);

export function aBase64(bytes) {
  let binario = "";
  for (let i = 0; i < bytes.length; i += POR_VEZ) {
    binario += String.fromCharCode(...bytes.subarray(i, i + POR_VEZ));
  }
  return btoa(binario);
}

export function deBase64(texto) {
  return Uint8Array.from(atob(String(texto)), (caracter) => caracter.charCodeAt(0));
}

/** Letras y números al azar, por ejemplo "k3j9x0a1". */
export function codigoAlAzar(largo) {
  const bytes = crypto.getRandomValues(new Uint8Array(largo));
  return Array.from(bytes, (byte) => (byte % 36).toString(36)).join("");
}

/** Redondea a centavos. */
export function redondear(valor) {
  return Math.round(valor * 100) / 100;
}
