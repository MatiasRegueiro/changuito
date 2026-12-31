// Textos: limpieza, validación, orden alfabético y formatos para mostrar.

export const LARGO = Object.freeze({
  producto: 120,
  marca: 60,
  categoria: 60,
  pestania: 30,
  usuario: 30,
});

export const UNIDADES = Object.freeze(["g", "kg", "mL", "L", "u"]);

export class ErrorDeValidacion extends Error {
  name = "ErrorDeValidacion";
}

const ESPACIOS = /\s+/gu;
// Los que a veces vienen al copiar de una página y no se ven (menos el que une emojis).
const INVISIBLES = /(?!\u200D)\p{Cf}/gu;
const CARACTER_DE_CONTROL = /(?!\u200D)\p{C}/u;
const MARCAS_DIACRITICAS = /\p{M}/gu;

/** Unifica la forma Unicode, saca lo que no se ve, colapsa espacios y recorta los extremos. */
export function limpiar(valor) {
  return String(valor ?? "").normalize("NFC").replace(INVISIBLES, "").replace(ESPACIOS, " ").trim();
}

/**
 * Devuelve el texto limpio o lanza ErrorDeValidacion.
 * `campo` es cómo se nombra en los mensajes, con artículo: "el nombre".
 */
export function validarTexto(valor, { campo, largo, obligatorio = true }) {
  const texto = limpiar(valor);
  if (!texto) {
    if (obligatorio) throw new ErrorDeValidacion(`Completá ${campo}.`);
    return "";
  }
  if ([...texto].length > largo) {
    throw new ErrorDeValidacion(`${mayuscula(campo)} puede tener hasta ${largo} caracteres.`);
  }
  if (CARACTER_DE_CONTROL.test(texto)) {
    throw new ErrorDeValidacion(`${mayuscula(campo)} tiene caracteres no permitidos.`);
  }
  return texto;
}

function mayuscula(texto) {
  return texto ? texto[0].toLocaleUpperCase("es") + texto.slice(1) : texto;
}

/** Minúsculas y sin tildes: "Azúcar" y "AZUCAR" dan lo mismo. */
export function sinTildes(texto) {
  return limpiar(texto).normalize("NFD").replace(MARCAS_DIACRITICAS, "").toLocaleLowerCase("es");
}

const colador = new Intl.Collator("es", { sensitivity: "base", numeric: true });

/** Orden alfabético en español (la ñ va después de la n; 2 antes que 10). */
export function compararTextos(a, b) {
  return colador.compare(a, b);
}

const PESOS = { style: "currency", currency: "ARS" };
const PESOS_REDONDOS = new Intl.NumberFormat("es-AR", { ...PESOS, maximumFractionDigits: 0 });
const PESOS_CON_CENTAVOS = new Intl.NumberFormat("es-AR", PESOS);
const NUMERO = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 3 });

/** "$ 1.250"; con centavos solo si los tiene: "$ 1.250,50". */
export function formatearPrecio(valor) {
  return (Number.isInteger(valor) ? PESOS_REDONDOS : PESOS_CON_CENTAVOS).format(valor);
}

/** Sin centavos: para precios calculados, como "3x2: $ 1.987 c/u". */
export function formatearPrecioRedondo(valor) {
  return PESOS_REDONDOS.format(valor);
}

/** "$ 2.979 por L", "$ 1.450 por kg", "$ 210 c/u". */
export function formatearPorMedida({ valor, medida }) {
  return `${PESOS_REDONDOS.format(valor)} ${medida === "u" ? "c/u" : `por ${medida}`}`;
}

/** Para mostrar: "1,5", "1.500". */
function formatearCantidad(valor) {
  return NUMERO.format(valor);
}

/** Para escribir en un campo, sin el punto de los miles: "1,5", "1500". */
export function escribirCantidad(valor) {
  return String(valor).replace(".", ",");
}

/** "1,5 L", "500 g"; vacío si falta la cantidad o la unidad. */
export function formatearTamanio(cantidad, unidad) {
  return cantidad && unidad ? `${formatearCantidad(cantidad)} ${unidad}` : "";
}

const CON_MILES = /^[1-9]\d{0,2}(?:\.\d{3})+(?:,\d+)?$/;

/**
 * Lee una cantidad escrita a mano: "1,5" o "1.5" (uno y medio), "1500" o
 * "1.500" (mil quinientos). Devuelve null si está vacía.
 */
export function leerCantidad(texto) {
  const escrito = limpiar(texto);
  const limpio = (CON_MILES.test(escrito) ? escrito.replaceAll(".", "") : escrito).replace(",", ".");
  if (!limpio) return null;
  if (!/^\d{1,6}(?:\.\d{1,3})?$/.test(limpio)) {
    throw new ErrorDeValidacion("El tamaño tiene que ser un número, por ejemplo 500 o 1,5.");
  }
  const cantidad = Number(limpio);
  if (!(cantidad > 0)) throw new ErrorDeValidacion("El tamaño tiene que ser mayor que cero.");
  return cantidad;
}

const HORA = new Intl.DateTimeFormat("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DIA_MES = new Intl.DateTimeFormat("es-AR", { day: "numeric", month: "numeric" });
const DIA_MES_ANIO = new Intl.DateTimeFormat("es-AR", {
  day: "numeric",
  month: "numeric",
  year: "numeric",
});

/** "hoy a las 10:32", "ayer a las 18:05", "el 28/11", "el 28/11/2025". */
export function formatearFecha(iso, ahora = new Date()) {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  const dias = Math.round((inicioDelDia(ahora) - inicioDelDia(fecha)) / 86_400_000);
  if (dias === 0) return `hoy a las ${HORA.format(fecha)}`;
  if (dias === 1) return `ayer a las ${HORA.format(fecha)}`;
  if (fecha.getFullYear() === ahora.getFullYear()) return `el ${DIA_MES.format(fecha)}`;
  return `el ${DIA_MES_ANIO.format(fecha)}`;
}

/** true si la fecha es de hoy (hora local); false si no hay fecha. */
export function esDeHoy(iso, ahora = new Date()) {
  return new Date(iso).toDateString() === ahora.toDateString();
}

/** La fecha en la compu de quien mira, para comparar: "2026-12-29". */
export function fechaLocal(fecha) {
  const dos = (numero) => String(numero).padStart(2, "0");
  return `${fecha.getFullYear()}-${dos(fecha.getMonth() + 1)}-${dos(fecha.getDate())}`;
}

/** De "2026-12-07" a "7/12". */
export function diaYMes(fecha) {
  const [, mes, dia] = fecha.split("-").map(Number);
  return `${dia}/${mes}`;
}

/** De ["Ana", "Leo", "Sofi"] a "Ana, Leo y Sofi". */
export function enumerar(cosas) {
  return cosas.join(", ").replace(/, ([^,]*)$/, " y $1");
}

/** Para "Precios …": "de hoy a las 10:32", "de ayer a las 9:05", "del 28/11". */
export function formatearFechaCon(iso, ahora = new Date()) {
  const texto = formatearFecha(iso, ahora);
  return texto.startsWith("el ") ? `del ${texto.slice(3)}` : texto && `de ${texto}`;
}

function inicioDelDia(fecha) {
  return new Date(fecha.getFullYear(), fecha.getMonth(), fecha.getDate()).getTime();
}

/** "1 producto", "3 productos". */
export function plural(cantidad, singular, pluralTexto = `${singular}s`) {
  return `${cantidad} ${cantidad === 1 ? singular : pluralTexto}`;
}
