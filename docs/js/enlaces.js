// Links de producto de las tiendas con precios: Carrefour, Día y Farmacity.
// Tiene que coincidir con changuito_precios/vtex.py (repositorio de datos):
// el link normalizado es la clave con la que se guardan los precios.

export const TIENDAS = Object.freeze({
  "www.carrefour.com.ar": "carrefour",
  "diaonline.supermercadosdia.com.ar": "dia",
  "www.farmacity.com": "farmacity",
});

export const NOMBRE_TIENDA = Object.freeze({ carrefour: "Carrefour", dia: "Día", farmacity: "Farmacity" });

const ALIAS = Object.freeze({
  "carrefour.com.ar": "www.carrefour.com.ar",
  "farmacity.com": "www.farmacity.com",
});
const SLUG = /^[a-z0-9][a-z0-9-]{0,250}$/;

class ErrorDeEnlace extends Error {
  name = "ErrorDeEnlace";
}

/**
 * Valida un link de producto y devuelve { tienda, normalizado }.
 * Si se indica `tiendaEsperada`, rechaza los links de la otra tienda.
 */
export function analizarEnlace(texto, tiendaEsperada = null) {
  const crudo = String(texto ?? "").trim();
  let url;
  try {
    url = new URL(crudo);
  } catch {
    throw new ErrorDeEnlace("El link no es válido. Copialo desde la barra de direcciones.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new ErrorDeEnlace("El link tiene que empezar con https://");
  }
  const host = Object.hasOwn(ALIAS, url.hostname) ? ALIAS[url.hostname] : url.hostname;
  if (!Object.hasOwn(TIENDAS, host)) {
    throw new ErrorDeEnlace("Solo se aceptan links de Carrefour, Día o Farmacity.");
  }
  const tienda = TIENDAS[host];
  if (tiendaEsperada && tienda !== tiendaEsperada) {
    throw new ErrorDeEnlace(`Ese link es de ${NOMBRE_TIENDA[tienda]}, no de ${NOMBRE_TIENDA[tiendaEsperada]}.`);
  }
  // URL() resuelve "." y ".." solo: se revisa la ruta tal como se escribió.
  const ruta = crudo.replace(/^[a-z]+:\/\/[^/?#]*/i, "").split(/[?#]/)[0];
  const segmentos = ruta.split("/").filter(Boolean);
  if (segmentos.some((segmento) => segmento === "." || segmento === "..")) {
    throw new ErrorDeEnlace("El link de producto no tiene el formato esperado.");
  }
  if (segmentos.length < 2 || segmentos.at(-1) !== "p") {
    throw new ErrorDeEnlace("Tiene que ser el link de la página de un producto (termina en /p).");
  }
  const slug = segmentos.at(-2).toLowerCase();
  if (!SLUG.test(slug)) {
    throw new ErrorDeEnlace("El link de producto no tiene el formato esperado.");
  }
  return { tienda, normalizado: `https://${host}/${slug}/p` };
}

/** Link normalizado, o "" si el texto está vacío. Lanza ErrorDeEnlace si es inválido. */
export function normalizarEnlace(texto, tiendaEsperada) {
  return String(texto ?? "").trim() ? analizarEnlace(texto, tiendaEsperada).normalizado : "";
}

/** La tienda de un link ya normalizado, o null si no lo es. */
export function tiendaDe(link) {
  try {
    const { tienda, normalizado } = analizarEnlace(link);
    return normalizado === link ? tienda : null;
  } catch {
    return null;
  }
}
