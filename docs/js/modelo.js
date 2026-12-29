// Una lista de compras: validación del archivo, cambios (operaciones) y orden.
//
// Cada persona tiene su lista (listas/<id>.json en el repositorio de datos).
// La lista se organiza en pestañas, una por comercio ("Carrefour",
// "Farmacity", "Verdulería"...); cada pestaña tiene sus categorías y cada
// categoría, sus productos. Una pestaña puede estar asociada a una tienda
// online (Carrefour, Día o Farmacity) para ver precios.
//
// Cada acción se guarda como una operación ({tipo, ...}). Las operaciones se
// aplican sobre la última versión guardada en GitHub; si alguien guardó antes,
// se vuelven a aplicar sobre su versión. Así nunca se pisan los cambios
// hechos desde dos dispositivos.

import { normalizarEnlace, tiendaDe, TIENDAS } from "./enlaces.js";
import { PROGRAMAS } from "./precios.js";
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
import { codigoAlAzar } from "./utiles.js";

const VERSION_DATOS = 3;
const ESTADOS = Object.freeze(["no_falta", "falta", "urgente"]);
const TIENDA_CON_COMPARACION = "carrefour"; // Se compara con Día.
// "alfabetico": categorías y productos siempre en orden alfabético.
// "libre": en el orden en que la persona los acomodó (arrastrándolos).
const ORDENES = Object.freeze(["alfabetico", "libre"]);

const PESTANIAS_INICIALES = Object.freeze([
  Object.freeze({ id: "t-carrefour", nombre: "Carrefour", tienda: "carrefour" }),
  Object.freeze({ id: "t-farmacity", nombre: "Farmacity", tienda: "farmacity" }),
]);

// Límites para que un archivo dañado o malicioso no trabe la página.
const MAXIMO = Object.freeze({ pestanias: 20, categorias: 300, productos: 3000 });
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const CANTIDAD_MAXIMA = 999_999;
const SIN_CATEGORIA = "Sin categoría";
const MAXIMO_DESCARTADOS = 10; // Links de Día que la persona dijo que no son el mismo producto.

/** Identificador nuevo, por ejemplo "p-k3j9x0a1". */
export function nuevoId(prefijo) {
  return `${prefijo}-${codigoAlAzar(8)}`;
}

export function datosVacios() {
  return {
    version: VERSION_DATOS,
    ajustes: { orden: "alfabetico" },
    pestanias: PESTANIAS_INICIALES.map((pestania) => ({ ...pestania })),
    categorias: [],
    productos: [],
  };
}

/** Una copia que se puede cambiar sin tocar la original. */
function copiar(datos) {
  return {
    version: VERSION_DATOS,
    ajustes: { ...datos.ajustes },
    pestanias: datos.pestanias.map((pestania) => ({ ...pestania })),
    categorias: datos.categorias.map((categoria) => ({ ...categoria })),
    productos: datos.productos.map((producto) => ({ ...producto })),
  };
}

/** Copia de una lista para otra persona: mismos productos, todos desmarcados. */
export function copiaDesmarcada(datos) {
  const copia = copiar(datos);
  delete copia.ajustes.programas; // Cada persona tiene sus tarjetas.
  for (const producto of copia.productos) producto.estado = "no_falta";
  return copia;
}

// --- Consultas sobre la estructura -------------------------------------------------

function pestaniaDeCategoria(datos, idCategoria) {
  const categoria = datos.categorias.find((c) => c.id === idCategoria);
  return datos.pestanias.find((p) => p.id === categoria?.pestania) ?? null;
}

export function pestaniaDeProducto(datos, producto) {
  return pestaniaDeCategoria(datos, producto.categoria);
}

/** true si en esta pestaña se compara con Día (solo en la de Carrefour). */
export function comparaConDia(pestania) {
  return pestania?.tienda === TIENDA_CON_COMPARACION;
}

/** Categorías de una pestaña, en el orden de la lista (alfabético o el elegido). */
export function categoriasDePestania(datos, idPestania) {
  const categorias = datos.categorias.filter((categoria) => categoria.pestania === idPestania);
  return ordenAlfabetico(datos)
    ? categorias.sort((a, b) => compararTextos(a.nombre, b.nombre))
    : categorias;
}

/** El campo `programas` de los ajustes: las tarjetas y los programas que tiene (sin él, no los eligió). */
function conProgramas(programas) {
  if (!Array.isArray(programas)) return {};
  return { programas: Object.keys(PROGRAMAS).filter((programa) => programas.includes(programa)) };
}

export function ordenAlfabetico(datos) {
  return datos.ajustes?.orden !== "libre";
}

/** Id del producto que sigue a `id` en su categoría (o null): para deshacer un movimiento. */
export function siguienteProducto(datos, id) {
  const producto = datos.productos.find((p) => p.id === id);
  const hermanos = datos.productos.filter((p) => p.categoria === producto?.categoria);
  return hermanos[hermanos.indexOf(producto) + 1]?.id ?? null;
}

/** Id de la categoría que sigue a `id` en su pestaña (o null). */
export function siguienteCategoria(datos, id) {
  const categoria = datos.categorias.find((c) => c.id === id);
  const hermanas = datos.categorias.filter((c) => c.pestania === categoria?.pestania);
  return hermanas[hermanas.indexOf(categoria) + 1]?.id ?? null;
}

export function productosDePestania(datos, idPestania) {
  const categorias = new Set(
    datos.categorias.filter((c) => c.pestania === idPestania).map((c) => c.id),
  );
  return datos.productos.filter((producto) => categorias.has(producto.categoria));
}

// --- Validación de lo que viene de GitHub ------------------------------------------

/**
 * Revisa una lista y devuelve una copia limpia: solo los campos conocidos y
 * con valores válidos. Lo que no se puede arreglar se descarta y se cuenta en
 * `descartados`; un producto nunca se pierde por tener una categoría que no
 * existe (va a "Sin categoría").
 */
export function validarDatos(crudo) {
  const fuente = crudo && typeof crudo === "object" ? crudo : {};
  const orden = ORDENES.includes(fuente.ajustes?.orden) ? fuente.ajustes.orden : "alfabetico";
  const ajustes = { orden, ...conProgramas(fuente.ajustes?.programas) };
  const datos = { version: VERSION_DATOS, ajustes, pestanias: [], categorias: [], productos: [] };
  let descartados = 0;
  const vistos = new Set();
  const agregar = (destino, elemento) => {
    if (!elemento || vistos.has(`${destino}:${elemento.id}`)) {
      descartados += 1;
      return false;
    }
    vistos.add(`${destino}:${elemento.id}`);
    datos[destino].push(elemento);
    return true;
  };

  for (const pestania of lista(fuente.pestanias, MAXIMO.pestanias)) {
    agregar("pestanias", pestaniaValida(pestania));
  }
  if (!datos.pestanias.length) datos.pestanias = datosVacios().pestanias;
  const pestanias = new Set(datos.pestanias.map((p) => p.id));

  for (const categoria of lista(fuente.categorias, MAXIMO.categorias)) {
    const limpia = categoriaValida(categoria);
    if (limpia && !pestanias.has(limpia.pestania)) limpia.pestania = datos.pestanias[0].id;
    agregar("categorias", limpia);
  }

  const categorias = new Map(datos.categorias.map((c) => [c.id, c]));
  const pestaniaPorId = new Map(datos.pestanias.map((p) => [p.id, p]));
  for (const producto of lista(fuente.productos, MAXIMO.productos)) {
    const limpio = productoValido(producto);
    if (limpio && !categorias.has(limpio.categoria)) {
      const rescate = categoriaDeRescate(datos);
      categorias.set(rescate.id, rescate);
      limpio.categoria = rescate.id;
    }
    if (limpio) ajustarEnlaces(limpio, pestaniaPorId.get(categorias.get(limpio.categoria).pestania));
    agregar("productos", limpio);
  }
  for (const [clave, maximo] of Object.entries(MAXIMO)) {
    if (Array.isArray(fuente[clave])) descartados += Math.max(0, fuente[clave].length - maximo);
  }
  return { datos, descartados };
}

function lista(valor, maximo) {
  return Array.isArray(valor) ? valor.slice(0, maximo) : [];
}

function categoriaDeRescate(datos) {
  let rescate = datos.categorias.find((c) => c.nombre === SIN_CATEGORIA);
  if (!rescate) {
    rescate = { id: "sin-categoria", nombre: SIN_CATEGORIA, pestania: datos.pestanias[0].id };
    datos.categorias.push(rescate);
  }
  return rescate;
}

function textoValido(valor, largo, obligatorio = true) {
  try {
    return validarTexto(valor, { campo: "el texto", largo, obligatorio });
  } catch {
    return obligatorio ? null : "";
  }
}

function pestaniaValida(pestania) {
  if (!pestania || typeof pestania !== "object" || !ID.test(String(pestania.id))) return null;
  const nombre = textoValido(pestania.nombre, LARGO.pestania);
  if (!nombre) return null;
  const tienda = Object.values(TIENDAS).includes(pestania.tienda) ? pestania.tienda : "";
  return { id: pestania.id, nombre, tienda };
}

function categoriaValida(categoria) {
  if (!categoria || typeof categoria !== "object" || !ID.test(String(categoria.id))) return null;
  const nombre = textoValido(categoria.nombre, LARGO.categoria);
  return nombre ? { id: categoria.id, nombre, pestania: String(categoria.pestania ?? "") } : null;
}

function productoValido(producto) {
  if (!producto || typeof producto !== "object" || !ID.test(String(producto.id))) return null;
  const nombre = textoValido(producto.nombre, LARGO.producto);
  if (!nombre) return null;
  const cantidad = Number(producto.cantidad);
  const tieneTamanio =
    Number.isFinite(cantidad) &&
    cantidad > 0 &&
    cantidad <= CANTIDAD_MAXIMA &&
    UNIDADES.includes(producto.unidad);
  return {
    id: producto.id,
    nombre,
    marca: textoValido(producto.marca, LARGO.marca, false),
    cantidad: tieneTamanio ? cantidad : null,
    unidad: tieneTamanio ? producto.unidad : null,
    categoria: String(producto.categoria ?? ""),
    estado: ESTADOS.includes(producto.estado) ? producto.estado : "no_falta",
    link: typeof producto.link === "string" ? producto.link : "",
    dia: typeof producto.dia === "string" ? producto.dia : "",
    ...conDescartados(producto.noDia),
  };
}

/** { noDia } con los links de Día descartados; nada si no hay (así no ocupa lugar en el archivo). */
function conDescartados(links) {
  const validos = lista(links, 100).filter((link) => tiendaDe(link) === "dia");
  return validos.length ? { noDia: [...new Set(validos)].slice(-MAXIMO_DESCARTADOS) } : {};
}

/**
 * Al cambiar el link de Día de `producto` por `nuevo`: si se quita el que
 * tenía, queda descartado (el lector no lo vuelve a proponer); si se pone uno
 * que estaba descartado, deja de estarlo.
 */
function ponerDia(producto, nuevo) {
  const descartados = (producto.noDia ?? []).filter((link) => link !== nuevo);
  if (producto.dia && !nuevo) descartados.push(producto.dia);
  delete producto.noDia;
  Object.assign(producto, { dia: nuevo }, conDescartados(descartados));
}

/**
 * Deja solo los links que corresponden a la pestaña: el de su tienda y, en la
 * de Carrefour, el de Día. Devuelve true si tuvo que quitar alguno.
 */
function ajustarEnlaces(producto, pestania) {
  const antes = `${producto.link}|${producto.dia}`;
  if (!pestania?.tienda || tiendaDe(producto.link) !== pestania.tienda) producto.link = "";
  if (!comparaConDia(pestania) || tiendaDe(producto.dia) !== "dia") producto.dia = "";
  return antes !== `${producto.link}|${producto.dia}`;
}

// --- Armado desde los formularios ------------------------------------------------

/**
 * Valida lo escrito en el formulario y devuelve el producto listo para guardar.
 * Lanza ErrorDeValidacion (o ErrorDeEnlace) con un mensaje para mostrar.
 */
export function armarProducto(campos, datos, id = nuevoId("p")) {
  const nombre = validarTexto(campos.nombre, { campo: "el nombre", largo: LARGO.producto });
  const marca = validarTexto(campos.marca, { campo: "la marca", largo: LARGO.marca, obligatorio: false });
  const cantidad = leerCantidad(campos.cantidad);
  if (cantidad !== null && cantidad > CANTIDAD_MAXIMA) {
    throw new ErrorDeValidacion("El tamaño es demasiado grande.");
  }
  if (cantidad !== null && !UNIDADES.includes(campos.unidad)) {
    throw new ErrorDeValidacion("Elegí la unidad del tamaño (g, kg, mL, L o u).");
  }
  const pestania = pestaniaDeCategoria(datos, campos.categoria);
  if (!pestania) throw new ErrorDeValidacion("Elegí una categoría.");
  const producto = {
    id,
    nombre,
    marca,
    cantidad,
    unidad: cantidad === null ? null : campos.unidad,
    categoria: campos.categoria,
    estado: ESTADOS.includes(campos.estado) ? campos.estado : "no_falta",
    link: pestania.tienda ? normalizarEnlace(campos.link, pestania.tienda) : "",
    dia: comparaConDia(pestania) ? normalizarEnlace(campos.dia, "dia") : "",
  };
  const repetido = buscarRepetido(datos, producto);
  if (repetido) {
    const categoria = datos.categorias.find((c) => c.id === repetido.categoria);
    throw new ErrorDeValidacion(`Ya está en la lista: «${descripcion(repetido)}» (en ${categoria.nombre}).`);
  }
  return producto;
}

function claveProducto(producto) {
  return [sinTildes(producto.nombre), sinTildes(producto.marca), producto.cantidad, producto.unidad]
    .join("|");
}

/** Otro producto igual en la misma pestaña (en otra pestaña sí se puede repetir). */
function buscarRepetido(datos, producto) {
  const pestania = pestaniaDeCategoria(datos, producto.categoria)?.id;
  const clave = claveProducto(producto);
  return productosDePestania(datos, pestania).find(
    (otro) => otro.id !== producto.id && claveProducto(otro) === clave,
  );
}

export function armarCategoria(nombreEscrito, datos, idPestania, id = nuevoId("c")) {
  const nombre = validarTexto(nombreEscrito, { campo: "el nombre de la categoría", largo: LARGO.categoria });
  const repetida = buscarCategoria(datos, idPestania, nombre);
  if (repetida && repetida.id !== id) throw new ErrorDeValidacion(`Ya existe la categoría «${repetida.nombre}».`);
  if (!repetida && datos.categorias.length >= MAXIMO.categorias) {
    throw new ErrorDeValidacion("Hay demasiadas categorías.");
  }
  return { id, nombre, pestania: idPestania };
}

function buscarCategoria(datos, idPestania, nombre) {
  const clave = sinTildes(nombre);
  return datos.categorias.find((c) => c.pestania === idPestania && sinTildes(c.nombre) === clave);
}

/** Pestaña nueva o renombrada. La tienda solo se elige al crearla. */
export function armarPestania({ nombre: nombreEscrito, tienda }, datos, id = nuevoId("t")) {
  const nombre = validarTexto(nombreEscrito, { campo: "el nombre de la pestaña", largo: LARGO.pestania });
  const clave = sinTildes(nombre);
  const repetida = datos.pestanias.find((p) => p.id !== id && sinTildes(p.nombre) === clave);
  if (repetida) throw new ErrorDeValidacion(`Ya hay una pestaña «${repetida.nombre}».`);
  const existente = datos.pestanias.find((p) => p.id === id);
  if (!existente && datos.pestanias.length >= MAXIMO.pestanias) {
    throw new ErrorDeValidacion("Hay demasiadas pestañas.");
  }
  const tiendaValida = Object.values(TIENDAS).includes(tienda) ? tienda : "";
  return { id, nombre, tienda: existente ? existente.tienda : tiendaValida };
}

// --- Operaciones ---------------------------------------------------------------

/**
 * Aplica una operación sobre una copia de `datos`.
 * Devuelve { datos, aplicada, motivo, sinLinks }: si no se puede aplicar (por
 * ejemplo, porque el producto se eliminó desde otro dispositivo), `aplicada` es
 * false. `sinLinks` es a cuántos productos se les quitó un link que no
 * corresponde a su pestaña nueva.
 */
export function aplicarOperacion(datos, operacion) {
  const copia = copiar(datos);
  const efectos = { sinLinks: 0 };
  const aplicar = Object.hasOwn(APLICAR, operacion?.tipo) ? APLICAR[operacion.tipo] : () => "Operación desconocida.";
  const motivo = aplicar(copia, operacion, efectos);
  return motivo === true
    ? { datos: copia, aplicada: true, motivo: "", ...efectos }
    : { datos, aplicada: false, motivo, sinLinks: 0 };
}

const YA_NO_EXISTE = "El producto ya no existe (lo eliminaron desde otro dispositivo).";
const CATEGORIA_NO_EXISTE = "La categoría ya no existe (la eliminaron desde otro dispositivo).";

function moverACategoria(datos, producto, idCategoria, efectos, antesDe = null) {
  const destino = pestaniaDeCategoria(datos, idCategoria);
  if (!destino) return CATEGORIA_NO_EXISTE;
  const movido = { ...producto, categoria: idCategoria };
  const repetido = buscarRepetido(datos, movido);
  if (repetido) return `«${descripcion(repetido)}» ya está en ${destino.nombre}.`;
  if (ajustarEnlaces(movido, destino)) efectos.sinLinks += 1;
  Object.assign(producto, movido);
  ubicar(datos.productos, producto, (p) => p.categoria === idCategoria, antesDe);
  return true;
}

/**
 * Pone `elemento` justo antes del de id `antesDe` (si es del mismo grupo) o
 * al final de su grupo. Así se guarda el orden libre: es el orden del archivo.
 */
function ubicar(lista, elemento, delGrupo, antesDe) {
  lista.splice(lista.indexOf(elemento), 1);
  const siguiente = antesDe ? lista.findIndex((otro) => otro.id === antesDe && delGrupo(otro)) : -1;
  if (siguiente !== -1) {
    lista.splice(siguiente, 0, elemento);
    return;
  }
  const ultimo = lista.findLastIndex(delGrupo);
  lista.splice(ultimo === -1 ? lista.length : ultimo + 1, 0, elemento);
}

const APLICAR = {
  estado(datos, { id, estado }) {
    const producto = datos.productos.find((p) => p.id === id);
    if (!producto) return YA_NO_EXISTE;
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
    // Solo los campos conocidos y válidos, como al leer el archivo.
    const nuevo = productoValido(producto);
    if (!nuevo) return "El producto no es válido.";
    const pestania = pestaniaDeCategoria(datos, nuevo.categoria);
    if (!pestania) return CATEGORIA_NO_EXISTE;
    const repetido = buscarRepetido(datos, nuevo);
    if (repetido) return `«${descripcion(repetido)}» ya está en la lista.`;
    ajustarEnlaces(nuevo, pestania);
    const indice = datos.productos.findIndex((p) => p.id === nuevo.id);
    const delGrupo = (p) => p.categoria === nuevo.categoria;
    if (indice === -1) {
      if (datos.productos.length >= MAXIMO.productos) return "La lista tiene demasiados productos.";
      datos.productos.push(nuevo);
      ubicar(datos.productos, nuevo, delGrupo, null);
    } else {
      const anterior = datos.productos[indice];
      const cambioDeCategoria = anterior.categoria !== nuevo.categoria;
      // Los formularios no conocen los links descartados: se conservan.
      const { dia } = nuevo;
      Object.assign(nuevo, { dia: anterior.dia }, conDescartados([...(anterior.noDia ?? []), ...(nuevo.noDia ?? [])]));
      if (comparaConDia(pestania)) ponerDia(nuevo, dia);
      else nuevo.dia = "";
      datos.productos[indice] = nuevo;
      // En otra categoría va al final (en el orden libre); si no, queda donde estaba.
      if (cambioDeCategoria) ubicar(datos.productos, nuevo, delGrupo, null);
    }
    return true;
  },

  /** Varios productos a la vez, como estaban (al deshacer). Los que no se pueden poner se saltean. */
  productos(datos, { productos }) {
    if (!Array.isArray(productos)) return "Cambios inválidos.";
    for (const producto of productos) APLICAR.producto(datos, { producto });
    return true;
  },

  /** A otra categoría (de la misma pestaña o de otra), o a otro lugar de la misma. */
  mover(datos, { id, categoria, antesDe = null }, efectos) {
    const producto = datos.productos.find((p) => p.id === id);
    return producto ? moverACategoria(datos, producto, categoria, efectos, antesDe) : YA_NO_EXISTE;
  },

  /**
   * Una categoría entera a otro lugar de su pestaña o a otra pestaña, con sus
   * productos. Si la otra pestaña ya tiene una categoría con ese nombre, se
   * juntan. A los productos se les quitan los links de otra tienda.
   */
  moverCategoria(datos, { id, pestania: idPestania, antesDe = null }, efectos) {
    const categoria = datos.categorias.find((c) => c.id === id);
    if (!categoria) return CATEGORIA_NO_EXISTE;
    const pestania = datos.pestanias.find((p) => p.id === idPestania);
    if (!pestania) return "La pestaña ya no existe.";
    const delGrupo = (c) => c.pestania === idPestania;
    if (categoria.pestania === idPestania) {
      ubicar(datos.categorias, categoria, delGrupo, antesDe);
      return true;
    }
    const productos = datos.productos.filter((p) => p.categoria === id);
    const enDestino = productosDePestania(datos, idPestania);
    for (const producto of productos) {
      const clave = claveProducto(producto);
      const repetido = enDestino.find((otro) => claveProducto(otro) === clave);
      if (repetido) return `«${descripcion(repetido)}» ya está en ${pestania.nombre}.`;
    }
    efectos.sinLinks = productos.filter((producto) => ajustarEnlaces(producto, pestania)).length;
    const igual = buscarCategoria(datos, idPestania, categoria.nombre);
    if (igual) {
      // Se juntan: los productos pasan al final de la categoría que ya estaba.
      for (const producto of productos) {
        producto.categoria = igual.id;
        ubicar(datos.productos, producto, (p) => p.categoria === igual.id, null);
      }
      datos.categorias = datos.categorias.filter((c) => c.id !== id);
    } else {
      categoria.pestania = idPestania;
      ubicar(datos.categorias, categoria, delGrupo, antesDe);
    }
    return true;
  },

  /**
   * Cambia links con lo que encontró el lector de precios (el mismo producto
   * en Día, o la dirección nueva de uno que la tienda movió) o al deshacerlo.
   * Cada cambio, { id, campo: "link" | "dia", de, a }, se aplica solo si el
   * producto todavía tiene el link `de`: nunca pisa lo que cargó la persona.
   */
  enlaces(datos, { cambios }) {
    if (!Array.isArray(cambios)) return "Cambios inválidos.";
    const porId = new Map(datos.productos.map((p) => [p.id, p]));
    for (const { id, campo, de, a } of cambios.filter(Boolean)) {
      const producto = porId.get(id);
      if (!producto || !["link", "dia"].includes(campo) || producto[campo] !== de) continue;
      const pestania = pestaniaDeProducto(datos, producto);
      const tienda = campo === "dia" ? comparaConDia(pestania) && "dia" : pestania.tienda;
      if (!tienda || (a !== "" && tiendaDe(a) !== tienda)) continue;
      if (campo === "dia") ponerDia(producto, a);
      else producto.link = a;
    }
    return true;
  },

  /** El producto de Día `link` no es el mismo que este: no se vuelve a proponer. */
  descartarDia(datos, { id, link }) {
    const producto = datos.productos.find((p) => p.id === id);
    if (!producto) return YA_NO_EXISTE;
    if (tiendaDe(link) !== "dia") return "El link no es de Día.";
    Object.assign(producto, conDescartados([...(producto.noDia ?? []), link]));
    return true;
  },

  /** Alfabético o libre. Al cambiar, el orden guardado pasa a ser el alfabético (lo que se veía). */
  orden(datos, { orden }) {
    if (!ORDENES.includes(orden)) return "Orden desconocido.";
    if (datos.ajustes.orden === orden) return true;
    datos.ajustes.orden = orden;
    datos.categorias.sort((a, b) => compararTextos(a.nombre, b.nombre));
    datos.productos.sort(compararProductos);
    return true;
  },

  /** Las tarjetas y los programas de las tiendas que tiene la persona (ver PROGRAMAS). */
  programas(datos, { programas }) {
    if (!Array.isArray(programas)) return "Cambios inválidos.";
    Object.assign(datos.ajustes, conProgramas(programas));
    return true;
  },

  /**
   * A otra pestaña, a la categoría del mismo nombre; si no existe, se crea con
   * `categoriaNueva` (su id viene en la operación, así el resultado es el
   * mismo al volver a aplicarla).
   */
  moverAPestania(datos, { id, pestania, categoriaNueva }, efectos) {
    const producto = datos.productos.find((p) => p.id === id);
    if (!producto) return YA_NO_EXISTE;
    if (!datos.pestanias.some((p) => p.id === pestania)) return "La pestaña ya no existe.";
    const actual = datos.categorias.find((c) => c.id === producto.categoria);
    let destino = buscarCategoria(datos, pestania, actual?.nombre ?? SIN_CATEGORIA);
    if (!destino) {
      if (!ID.test(String(categoriaNueva?.id))) return "Operación inválida.";
      destino = { id: categoriaNueva.id, nombre: actual?.nombre ?? SIN_CATEGORIA, pestania };
      datos.categorias.push(destino);
    }
    return moverACategoria(datos, producto, destino.id, efectos);
  },

  borrarProducto(datos, { id }) {
    // Si ya lo había eliminado otra persona, el resultado es el mismo.
    datos.productos = datos.productos.filter((producto) => producto.id !== id);
    return true;
  },

  categoria(datos, { categoria: cruda }) {
    const categoria = categoriaValida(cruda);
    if (!categoria) return "La categoría no es válida.";
    if (!datos.pestanias.some((p) => p.id === categoria.pestania)) return "La pestaña ya no existe.";
    const repetida = buscarCategoria(datos, categoria.pestania, categoria.nombre);
    if (repetida && repetida.id !== categoria.id) return `Ya existe la categoría «${repetida.nombre}».`;
    const indice = datos.categorias.findIndex((c) => c.id === categoria.id);
    if (indice === -1) {
      if (datos.categorias.length >= MAXIMO.categorias) return "Hay demasiadas categorías.";
      datos.categorias.push(categoria);
    } else {
      datos.categorias[indice].nombre = categoria.nombre; // Renombrar no la cambia de pestaña.
    }
    return true;
  },

  borrarCategoria(datos, { id }) {
    if (datos.productos.some((producto) => producto.categoria === id)) {
      return "La categoría tiene productos: movelos a otra antes de eliminarla.";
    }
    datos.categorias = datos.categorias.filter((categoria) => categoria.id !== id);
    return true;
  },

  pestania(datos, { pestania: cruda }) {
    const pestania = pestaniaValida(cruda);
    if (!pestania) return "La pestaña no es válida.";
    const clave = sinTildes(pestania.nombre);
    const repetida = datos.pestanias.find((p) => p.id !== pestania.id && sinTildes(p.nombre) === clave);
    if (repetida) return `Ya hay una pestaña «${repetida.nombre}».`;
    const existente = datos.pestanias.find((p) => p.id === pestania.id);
    if (existente) {
      existente.nombre = pestania.nombre; // La tienda no cambia.
    } else {
      if (datos.pestanias.length >= MAXIMO.pestanias) return "Hay demasiadas pestañas.";
      datos.pestanias.push(pestania);
    }
    return true;
  },

  borrarPestania(datos, { id }) {
    if (datos.pestanias.length <= 1) return "Tiene que quedar al menos una pestaña.";
    if (productosDePestania(datos, id).length) {
      return "La pestaña tiene productos: movelos a otra o eliminalos antes.";
    }
    datos.categorias = datos.categorias.filter((categoria) => categoria.pestania !== id);
    datos.pestanias = datos.pestanias.filter((pestania) => pestania.id !== id);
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

function compararProductos(a, b) {
  return (
    compararTextos(a.nombre, b.nombre) ||
    compararTextos(a.marca, b.marca) ||
    compararTextos(a.unidad ?? "", b.unidad ?? "") ||
    (a.cantidad ?? 0) - (b.cantidad ?? 0)
  );
}

/**
 * Categorías de una pestaña, cada una con sus productos: en orden alfabético
 * o en el orden de la lista, según el ajuste.
 */
export function agrupar(datos, idPestania) {
  const grupos = new Map(
    categoriasDePestania(datos, idPestania).map((categoria) => [categoria.id, { categoria, productos: [] }]),
  );
  for (const producto of datos.productos) grupos.get(producto.categoria)?.productos.push(producto);
  if (ordenAlfabetico(datos)) {
    for (const grupo of grupos.values()) grupo.productos.sort(compararProductos);
  }
  return [...grupos.values()];
}

/** Cuántos productos hay, cuántos faltan y cuántos son urgentes. */
export function contar(productos) {
  let faltan = 0;
  let urgentes = 0;
  for (const producto of productos) {
    if (producto.estado !== "no_falta") faltan += 1;
    if (producto.estado === "urgente") urgentes += 1;
  }
  return { todo: productos.length, faltan, urgentes };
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

/** Una función que dice si un producto tiene todas las palabras de `consulta`, en cualquier orden. */
export function buscador(consulta) {
  const palabras = sinTildes(consulta).split(" ").filter(Boolean);
  return (producto) => {
    const texto = sinTildes(descripcion(producto));
    return palabras.every((palabra) => texto.includes(palabra));
  };
}

// --- Datos traídos de la tienda ---------------------------------------------------

const DE_ACUERDO = 0.75; // Qué parte de los productos parecidos tiene que estar en la misma categoría.

/**
 * La categoría donde la persona puso los productos del rubro más parecido, o "" si
 * no hay o están repartidos. `rubro` dice dónde está el producto en la tienda, de lo
 * general a lo particular ("1/7/70"); `conocidos`: [{ rubro, categoria }].
 */
export function sugerirCategoria(rubro, conocidos) {
  const partes = rubro.split("/");
  const enComun = (otro) => {
    const distinta = partes.findIndex((parte, i) => parte !== otro.split("/")[i]);
    return distinta === -1 ? partes.length : distinta;
  };
  const parecidos = conocidos.map((conocido) => ({ ...conocido, enComun: enComun(conocido.rubro) }));
  const maximo = Math.max(0, ...parecidos.map((p) => p.enComun));
  if (!rubro || !maximo) return "";
  const cercanos = parecidos.filter((p) => p.enComun === maximo);
  const de = (categoria) => cercanos.filter((p) => p.categoria === categoria).length;
  const { categoria } = cercanos.reduce((a, b) => (de(b.categoria) > de(a.categoria) ? b : a));
  return de(categoria) / cercanos.length >= DE_ACUERDO ? categoria : "";
}

const UNIDAD_SUELTA =
  /^(?:g|gr|grs|gramos?|kg|kgs|kilos?|ml|cc|cm3|l|lt|lts|litros?|u|un|uds?|uni|unid|unidad(?:es)?|comp|comprimidos?|c[aá]ps|c[aá]psulas?|sobres?)\.?$/iu;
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
