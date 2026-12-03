// La lista: validación de datos.json, cambios (operaciones) y orden.
//
// Cada acción de la persona se guarda como una operación ({tipo, ...}). Las
// operaciones se aplican sobre la última versión guardada en GitHub; si otra
// persona guardó antes, se vuelven a aplicar sobre su versión. Así nunca se
// pisan los cambios hechos desde dos compus.

import { esEnlaceNormalizado, normalizarEnlace } from "./enlaces.js";
import {
  compararTextos,
  ErrorDeValidacion,
  formatearTamanio,
  LARGO,
  leerCantidad,
  limpiar,
  sinTildes,
  UNIDADES,
  validarTexto,
} from "./texto.js";

export const VERSION_DATOS = 2;
export const ESTADOS = Object.freeze(["no_falta", "falta", "urgente"]);
export const ETIQUETA_ESTADO = Object.freeze({
  no_falta: "No falta",
  falta: "Falta",
  urgente: "Urgente",
});

const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CANTIDAD_MAXIMA = 999_999;
const SIN_CATEGORIA = Object.freeze({ id: "sin-categoria", nombre: "Sin categoría" });

/** Identificador nuevo, por ejemplo "p-k3j9x0a1qz". */
export function nuevoId(prefijo) {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const texto = Array.from(bytes, (byte) => (byte % 36).toString(36)).join("");
  return `${prefijo}-${texto}`;
}

export function datosVacios() {
  return { version: VERSION_DATOS, categorias: [], productos: [] };
}

// --- Validación de lo que viene de GitHub ------------------------------------------

/**
 * Revisa datos.json y devuelve una copia limpia. Lo que no se puede arreglar
 * se descarta y se cuenta en `descartados`.
 */
export function validarDatos(crudo) {
  const datos = datosVacios();
  let descartados = 0;
  const fuente = crudo && typeof crudo === "object" ? crudo : {};

  const categorias = new Set();
  for (const categoria of Array.isArray(fuente.categorias) ? fuente.categorias : []) {
    const limpia = categoriaValida(categoria);
    if (!limpia || categorias.has(limpia.id)) {
      descartados += 1;
      continue;
    }
    categorias.add(limpia.id);
    datos.categorias.push(limpia);
  }

  const productos = new Set();
  for (const producto of Array.isArray(fuente.productos) ? fuente.productos : []) {
    const limpio = productoValido(producto);
    if (!limpio || productos.has(limpio.id)) {
      descartados += 1;
      continue;
    }
    if (!categorias.has(limpio.categoria)) {
      // Nunca se pierde un producto: si su categoría no existe, va a "Sin categoría".
      if (!categorias.has(SIN_CATEGORIA.id)) {
        categorias.add(SIN_CATEGORIA.id);
        datos.categorias.push({ ...SIN_CATEGORIA });
      }
      limpio.categoria = SIN_CATEGORIA.id;
    }
    productos.add(limpio.id);
    datos.productos.push(limpio);
  }
  return { datos, descartados };
}

function categoriaValida(categoria) {
  if (!categoria || typeof categoria !== "object" || !ID.test(String(categoria.id))) return null;
  try {
    const nombre = validarTexto(categoria.nombre, { campo: "el nombre", largo: LARGO.categoria });
    return { id: categoria.id, nombre };
  } catch {
    return null;
  }
}

function productoValido(producto) {
  if (!producto || typeof producto !== "object" || !ID.test(String(producto.id))) return null;
  let nombre;
  try {
    nombre = validarTexto(producto.nombre, { campo: "el nombre", largo: LARGO.producto });
  } catch {
    return null;
  }
  let marca;
  try {
    marca = validarTexto(producto.marca, { campo: "la marca", largo: LARGO.marca, obligatorio: false });
  } catch {
    marca = "";
  }
  const cantidad = Number(producto.cantidad);
  const tieneTamanio =
    Number.isFinite(cantidad) &&
    cantidad > 0 &&
    cantidad <= CANTIDAD_MAXIMA &&
    UNIDADES.includes(producto.unidad);
  return {
    id: producto.id,
    nombre,
    marca,
    cantidad: tieneTamanio ? cantidad : null,
    unidad: tieneTamanio ? producto.unidad : null,
    categoria: String(producto.categoria ?? ""),
    estado: ESTADOS.includes(producto.estado) ? producto.estado : "no_falta",
    carrefour: esEnlaceNormalizado(producto.carrefour, "carrefour") ? producto.carrefour : "",
    dia: esEnlaceNormalizado(producto.dia, "dia") ? producto.dia : "",
  };
}

// --- Armado de productos y categorías desde los formularios ---------------------------

/**
 * Valida lo escrito en el formulario y devuelve el producto listo para guardar.
 * Lanza ErrorDeValidacion (o ErrorDeEnlace) con un mensaje para mostrar.
 */
export function armarProducto(campos, datos, id = nuevoId("p")) {
  const nombre = validarTexto(campos.nombre, { campo: "el nombre", largo: LARGO.producto });
  const marca = validarTexto(campos.marca, {
    campo: "la marca",
    largo: LARGO.marca,
    obligatorio: false,
  });
  const cantidad = leerCantidad(campos.cantidad);
  if (cantidad !== null && cantidad > CANTIDAD_MAXIMA) {
    throw new ErrorDeValidacion("El tamaño es demasiado grande.");
  }
  if (cantidad !== null && !UNIDADES.includes(campos.unidad)) {
    throw new ErrorDeValidacion("Elegí la unidad del tamaño (g, kg, mL, L o u).");
  }
  if (!datos.categorias.some((categoria) => categoria.id === campos.categoria)) {
    throw new ErrorDeValidacion("Elegí una categoría.");
  }
  const producto = {
    id,
    nombre,
    marca,
    cantidad,
    unidad: cantidad === null ? null : campos.unidad,
    categoria: campos.categoria,
    estado: ESTADOS.includes(campos.estado) ? campos.estado : "no_falta",
    carrefour: normalizarEnlace(campos.carrefour, "carrefour"),
    dia: normalizarEnlace(campos.dia, "dia"),
  };
  const repetido = buscarRepetido(datos, producto);
  if (repetido) {
    const categoria = datos.categorias.find((c) => c.id === repetido.categoria);
    throw new ErrorDeValidacion(
      `Ya está en la lista: «${descripcion(repetido)}»${categoria ? ` (en ${categoria.nombre})` : ""}.`,
    );
  }
  return producto;
}

function claveProducto(producto) {
  return [sinTildes(producto.nombre), sinTildes(producto.marca), producto.cantidad, producto.unidad]
    .join("|");
}

function buscarRepetido(datos, producto) {
  const clave = claveProducto(producto);
  return datos.productos.find((otro) => otro.id !== producto.id && claveProducto(otro) === clave);
}

export function armarCategoria(nombreEscrito, datos, id = nuevoId("c")) {
  const nombre = validarTexto(nombreEscrito, {
    campo: "el nombre de la categoría",
    largo: LARGO.categoria,
  });
  const clave = sinTildes(nombre);
  if (datos.categorias.some((otra) => otra.id !== id && sinTildes(otra.nombre) === clave)) {
    throw new ErrorDeValidacion(`Ya existe la categoría «${nombre}».`);
  }
  return { id, nombre };
}

// --- Operaciones ---------------------------------------------------------------

/**
 * Aplica una operación sobre una copia de `datos`.
 * Devuelve { datos, aplicada, motivo }: si no se puede aplicar (por ejemplo,
 * porque el producto se eliminó desde la otra compu), `aplicada` es false.
 */
export function aplicarOperacion(datos, operacion) {
  const copia = {
    version: VERSION_DATOS,
    categorias: datos.categorias.map((categoria) => ({ ...categoria })),
    productos: datos.productos.map((producto) => ({ ...producto })),
  };
  const motivo = APLICAR[operacion?.tipo]?.(copia, operacion) ?? "Operación desconocida.";
  return motivo === true
    ? { datos: copia, aplicada: true, motivo: "" }
    : { datos, aplicada: false, motivo };
}

const APLICAR = {
  estado(datos, { id, estado }) {
    const producto = datos.productos.find((p) => p.id === id);
    if (!producto) return "El producto ya no existe (lo eliminaron desde la otra compu).";
    if (!ESTADOS.includes(estado)) return "Estado desconocido.";
    producto.estado = estado;
    return true;
  },

  /** Varios estados a la vez. Los productos que ya no existen se saltean. */
  estados(datos, { cambios }) {
    if (!Array.isArray(cambios) || !cambios.every((c) => ESTADOS.includes(c?.estado))) {
      return "Estado desconocido.";
    }
    const porId = new Map(datos.productos.map((p) => [p.id, p]));
    for (const { id, estado } of cambios) {
      const producto = porId.get(id);
      if (producto) producto.estado = estado;
    }
    return true;
  },

  producto(datos, { producto }) {
    if (!datos.categorias.some((categoria) => categoria.id === producto.categoria)) {
      return "La categoría ya no existe (la eliminaron desde la otra compu).";
    }
    const repetido = buscarRepetido(datos, producto);
    if (repetido) return `«${descripcion(repetido)}» ya está en la lista.`;
    const indice = datos.productos.findIndex((p) => p.id === producto.id);
    if (indice === -1) datos.productos.push({ ...producto });
    else datos.productos[indice] = { ...producto };
    return true;
  },

  mover(datos, { id, categoria }) {
    const producto = datos.productos.find((p) => p.id === id);
    if (!producto) return "El producto ya no existe (lo eliminaron desde la otra compu).";
    if (!datos.categorias.some((c) => c.id === categoria)) {
      return "La categoría ya no existe (la eliminaron desde la otra compu).";
    }
    producto.categoria = categoria;
    return true;
  },

  borrarProducto(datos, { id }) {
    // Si ya lo había eliminado la otra persona, el resultado es el mismo.
    datos.productos = datos.productos.filter((producto) => producto.id !== id);
    return true;
  },

  categoria(datos, { categoria }) {
    const clave = sinTildes(categoria.nombre);
    const repetida = datos.categorias.find(
      (otra) => otra.id !== categoria.id && sinTildes(otra.nombre) === clave,
    );
    if (repetida) return `Ya existe la categoría «${repetida.nombre}».`;
    const indice = datos.categorias.findIndex((c) => c.id === categoria.id);
    if (indice === -1) datos.categorias.push({ ...categoria });
    else datos.categorias[indice] = { ...categoria };
    return true;
  },

  borrarCategoria(datos, { id }) {
    const cantidad = datos.productos.filter((producto) => producto.categoria === id).length;
    if (cantidad) return "La categoría tiene productos: movelos a otra antes de eliminarla.";
    datos.categorias = datos.categorias.filter((categoria) => categoria.id !== id);
    return true;
  },
};

/** Aplica varias operaciones; devuelve los datos y las que no se pudieron aplicar. */
export function aplicarOperaciones(datos, operaciones) {
  let resultado = datos;
  const rechazadas = [];
  for (const operacion of operaciones) {
    const paso = aplicarOperacion(resultado, operacion);
    if (paso.aplicada) resultado = paso.datos;
    else rechazadas.push({ operacion, motivo: paso.motivo });
  }
  return { datos: resultado, rechazadas };
}

// --- Lectura para la pantalla -----------------------------------------------------

export function compararProductos(a, b) {
  return (
    compararTextos(a.nombre, b.nombre) ||
    compararTextos(a.marca, b.marca) ||
    compararTextos(a.unidad ?? "", b.unidad ?? "") ||
    (a.cantidad ?? 0) - (b.cantidad ?? 0)
  );
}

/** Categorías en orden alfabético, cada una con sus productos también ordenados. */
export function agrupar(datos) {
  const grupos = new Map(
    [...datos.categorias]
      .sort((a, b) => compararTextos(a.nombre, b.nombre))
      .map((categoria) => [categoria.id, { categoria, productos: [] }]),
  );
  for (const producto of datos.productos) grupos.get(producto.categoria)?.productos.push(producto);
  for (const grupo of grupos.values()) grupo.productos.sort(compararProductos);
  return [...grupos.values()];
}

export function contar(datos) {
  let faltan = 0;
  let urgentes = 0;
  for (const producto of datos.productos) {
    if (producto.estado !== "no_falta") faltan += 1;
    if (producto.estado === "urgente") urgentes += 1;
  }
  return { todo: datos.productos.length, faltan, urgentes };
}

/** "Gallo Oro · 1 kg" */
export function detalle(producto) {
  return [producto.marca, formatearTamanio(producto.cantidad, producto.unidad)]
    .filter(Boolean)
    .join(" · ");
}

/** "Arroz Gallo Oro 1 kg" */
export function descripcion(producto) {
  return [producto.nombre, detalle(producto).replaceAll(" · ", " ")].filter(Boolean).join(" ");
}

export function textoDeBusqueda(producto) {
  return sinTildes(`${producto.nombre} ${producto.marca} ${formatearTamanio(producto.cantidad, producto.unidad)}`);
}

// --- Datos traídos de la tienda ---------------------------------------------------

const UNIDAD_SUELTA = /^(?:g|gr|grs|gramos?|kg|kgs|kilos?|ml|cc|cm3|l|lt|lts|litros?|u|un|uni|unid|unidad(?:es)?)\.?$/i;
const NUMERO_CON_UNIDAD = /^\d+(?:[.,]\d+)?(?:g|gr|grs|kg|ml|cc|l|lt|lts|u|un)\.?$/i;
const NUMERO = /^\d+(?:[.,]\d+)?$/;

/**
 * Nombre corto a partir del nombre de la tienda, sin la marca ni el tamaño:
 * "Leche descremada larga vida Las tres niñas 1 l." → "Leche descremada larga vida".
 */
export function sugerirNombre(nombreTienda, marca) {
  const palabras = limpiar(nombreTienda).split(" ").filter(Boolean);
  const marcaEnPalabras = limpiar(marca).split(" ").filter(Boolean).map(sinTildes);
  if (marcaEnPalabras.length) {
    for (let i = 0; i + marcaEnPalabras.length <= palabras.length; i += 1) {
      if (marcaEnPalabras.every((parte, j) => sinTildes(palabras[i + j]) === parte)) {
        palabras.splice(i, marcaEnPalabras.length);
        break;
      }
    }
  }
  const resultado = [];
  for (let i = 0; i < palabras.length; i += 1) {
    const palabra = palabras[i];
    const siguiente = palabras[i + 1] ?? "";
    if (NUMERO.test(palabra) && UNIDAD_SUELTA.test(siguiente)) {
      i += 1;
      continue;
    }
    if (NUMERO_CON_UNIDAD.test(palabra)) continue;
    if (/^x$/i.test(palabra) && /^\d/.test(siguiente)) continue;
    resultado.push(palabra);
  }
  const texto = resultado.join(" ").replace(/[\s.,;:-]+$/u, "");
  return texto ? texto[0].toLocaleUpperCase("es") + texto.slice(1) : "";
}
