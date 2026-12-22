// Datos inventados que usan varias pruebas.

// Tokens armados por partes, para que no parezcan reales.
export const TOKEN = ["github", "pat", "A1b2C3d4E5".repeat(8)].join("_");
export const OTRO_TOKEN = ["github", "pat", "Z9y8X7w6V5".repeat(8)].join("_");

/** Un acceso.json de la versión 1 (con una clave de datos compartida), como se armaba antes. */
export async function accesoDeVersion1(personas) {
  const texto = (valor) => new TextEncoder().encode(valor);
  const base64 = (bytes) => Buffer.from(bytes).toString("base64");
  const cifrar = async (clave, bytes, contexto) => {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const datos = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: texto(contexto) }, clave, bytes);
    return { iv: base64(iv), datos: base64(datos) };
  };
  const claveDeDatos = crypto.getRandomValues(new Uint8Array(32));
  const clave = await crypto.subtle.importKey("raw", claveDeDatos, "AES-GCM", false, ["encrypt"]);
  const usuarios = await Promise.all(personas.map(async ([id, nombre, contrasenia]) => {
    const sal = crypto.getRandomValues(new Uint8Array(16));
    const base = await crypto.subtle.importKey("raw", texto(contrasenia), "PBKDF2", false, ["deriveKey"]);
    const derivada = await crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", salt: sal, iterations: 600_000 },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt"],
    );
    const entrada = await cifrar(derivada, claveDeDatos, `changuito:usuario:${id}`);
    return { clave: id, nombre, lista: `l-${id}12345678`, sal: base64(sal), iteraciones: 600_000, ...entrada };
  }));
  return { version: 1, token: await cifrar(clave, texto(TOKEN), "changuito:token"), usuarios };
}
