// La lista en pantalla: categorías, productos, precios, filtros, búsqueda y
// arrastrar productos de una categoría a otra.

import { agrupar, contar, descripcion, detalle, textoDeBusqueda } from "../modelo.js";
import { NOMBRE_TIENDA } from "../enlaces.js";
import { masBarata, resumir } from "../precios.js";
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import { formatearFecha, formatearPrecio, formatearPrecioRedondo, plural, sinTildes } from "../texto.js";
import { $, $$, clonar, crear } from "./dom.js";

const FILTROS = ["todo", "faltan", "urgentes"];
const TIPO_ARRASTRE = "application/x-changuito-producto";

export class VistaLista {
  #al;
  #hoja = $("#hoja");
  #buscador = $("#buscar");
  #filtro;
  #cerradas;
  #retenidos = new Set();
  #datos = null;
  #precios = null;
  #firma = "";
  #arrastrado = null;
  comparar;

  /**
   * `al` tiene las acciones: cambiarEstado(id, estado), editar(id),
   * agregar({ categoria, nombre }), mover(id, categoria), categorias().
   */
  constructor(al) {
    this.#al = al;
    const filtro = leerPreferencia("filtro", "todo");
    this.#filtro = FILTROS.includes(filtro) ? filtro : "todo";
    const cerradas = leerPreferencia("cerradas", []);
    this.#cerradas = new Set(Array.isArray(cerradas) ? cerradas.map(String) : []);
    this.comparar = leerPreferencia("comparar", false) === true;
    this.#conectar();
  }

  /** Dibuja la lista. Si solo cambiaron estados, actualiza en el lugar (con animación). */
  mostrar(datos, precios) {
    const firma = firmaDe(datos);
    const soloEstados = this.#datos && firma === this.#firma && precios === this.#precios;
    this.#datos = datos;
    this.#precios = precios;
    this.#firma = firma;
    if (soloEstados) this.#actualizarEstados();
    else this.#dibujar();
    this.#recontar();
    this.#aplicarFiltros();
  }

  /** Vuelve a dibujar todo (por ejemplo, cuando llegan precios nuevos). */
  redibujar(precios = this.#precios) {
    this.#precios = precios;
    if (!this.#datos) return;
    this.#dibujar();
    this.#recontar();
    this.#aplicarFiltros();
  }

  ponerComparar(activo) {
    this.comparar = activo;
    guardarPreferencia("comparar", activo);
    $("#comparar-dia").setAttribute("aria-pressed", String(activo));
    this.redibujar();
  }

  /** Señala un producto (después de moverlo o agregarlo). */
  senalar(id) {
    const fila = document.getElementById(`p-${id}`);
    if (!fila) return;
    const detalles = fila.closest("details");
    if (detalles && !detalles.open) detalles.open = true;
    if (fila.hidden) this.#elegirFiltro("todo");
    fila.classList.remove("recien-movido");
    void fila.offsetWidth; // Reinicia la animación.
    fila.classList.add("recien-movido");
    fila.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  enfocarBuscador() {
    this.#buscador.focus();
  }

  // --- Dibujo ---------------------------------------------------------------------

  #dibujar() {
    const foco = this.#focoActual();
    const fragmento = document.createDocumentFragment();
    this.#hoja.toggleAttribute("data-comparar", this.comparar);
    for (const { categoria, productos } of agrupar(this.#datos)) {
      const seccion = clonar("plantilla-categoria");
      seccion.dataset.categoria = categoria.id;
      const titulo = $("h2", seccion);
      titulo.id = `cat-${categoria.id}`;
      titulo.textContent = categoria.nombre;
      seccion.setAttribute("aria-labelledby", titulo.id);
      $(".resumen-total", seccion).textContent = plural(productos.length, "producto");
      const lista = $(".productos", seccion);
      for (const producto of productos) lista.append(this.#fila(producto));
      seccion.classList.toggle("con-precios", Boolean($(".productos", seccion).querySelector(".con-precio")));
      const agregar = $(".agregar-aca", seccion);
      agregar.dataset.categoria = categoria.id;
      $("span", agregar).textContent = `Agregar a ${categoria.nombre}`;
      const detalles = $("details", seccion);
      detalles.open = !this.#cerradas.has(categoria.id);
      detalles.addEventListener("toggle", () => this.#recordarApertura(categoria.id, detalles.open));
      fragmento.append(seccion);
    }
    this.#hoja.replaceChildren(fragmento);
    $("#sin-categorias").hidden = this.#datos.categorias.length > 0;
    this.#restaurarFoco(foco);
  }

  #fila(producto) {
    const fila = clonar("plantilla-producto");
    fila.id = `p-${producto.id}`;
    fila.dataset.id = producto.id;
    fila.dataset.busqueda = textoDeBusqueda(producto);
    $(".principal", fila).textContent = producto.nombre;
    $(".detalle", fila).textContent = detalle(producto);
    const texto = descripcion(producto);
    $(".tilde", fila).setAttribute("aria-label", `Falta: ${texto}`);
    $(".urgente", fila).setAttribute("aria-label", `Urgente: ${texto}`);
    $(".editar", fila).setAttribute("aria-label", `Editar ${texto}`);
    pintarEstado(fila, producto.estado);
    // Las filas sin link no reservan lugar para el precio.
    fila.classList.toggle("con-precio", Boolean(producto.carrefour || (this.comparar && producto.dia)));

    const carrefour = resumir(this.#precios.entrada(producto.carrefour));
    const dia = resumir(this.#precios.entrada(producto.dia));
    const barata = this.comparar ? masBarata(carrefour, dia) : null;
    pintarPrecio($('.precio[data-tienda="carrefour"]', fila), producto.carrefour, carrefour, barata);
    pintarPrecio($('.precio[data-tienda="dia"]', fila), producto.dia, dia, barata);
    return fila;
  }

  #actualizarEstados() {
    for (const producto of this.#datos.productos) {
      const fila = document.getElementById(`p-${producto.id}`);
      if (fila && fila.dataset.estado !== producto.estado) {
        if (this.#filtro !== "todo" && !fila.hidden) this.#retenidos.add(producto.id);
        pintarEstado(fila, producto.estado);
      }
    }
  }

  #recontar() {
    const cuentas = contar(this.#datos);
    for (const [clave, valor] of Object.entries(cuentas)) {
      $(`[data-cuenta="${clave}"]`).textContent = String(valor);
    }
    for (const seccion of $$(".categoria", this.#hoja)) {
      const faltan = $$('.producto:not([data-estado="no_falta"])', seccion).length;
      $(".resumen-faltan", seccion).textContent = faltan ? plural(faltan, "falta", "faltan") : "";
    }
  }

  // --- Filtros y búsqueda -------------------------------------------------------------

  #seMuestra(fila, consulta) {
    const estado = fila.dataset.estado;
    if (!this.#retenidos.has(fila.dataset.id)) {
      if (this.#filtro === "faltan" && estado === "no_falta") return false;
      if (this.#filtro === "urgentes" && estado !== "urgente") return false;
    }
    return !consulta || fila.dataset.busqueda.includes(consulta);
  }

  #aplicarFiltros() {
    if (!this.#datos) return;
    const consulta = sinTildes(this.#buscador.value);
    const filtrando = consulta !== "" || this.#filtro !== "todo";
    this.#hoja.classList.toggle("filtrando", filtrando);
    this.#hoja.dataset.filtro = this.#filtro;
    let total = 0;
    for (const seccion of $$(".categoria", this.#hoja)) {
      let visibles = 0;
      for (const fila of $$(".producto", seccion)) {
        const mostrar = this.#seMuestra(fila, consulta);
        fila.hidden = !mostrar;
        if (mostrar) visibles += 1;
      }
      seccion.hidden = filtrando && visibles === 0;
      // Mientras se busca, las categorías con resultados se abren solas.
      if (consulta && visibles) $("details", seccion).open = true;
      total += visibles;
    }
    this.#mostrarVacio(total, consulta);
  }

  #mostrarVacio(total, consulta) {
    const caja = $("#sin-resultados");
    const texto = this.#buscador.value.trim();
    let mensaje = "";
    if (total === 0 && consulta) {
      mensaje = this.#filtro === "todo"
        ? `No hay ningún producto que coincida con «${texto}».`
        : `No hay productos que coincidan con «${texto}» en este filtro.`;
    } else if (total === 0 && this.#filtro === "faltan" && this.#datos.productos.length) {
      mensaje = "No falta nada. Marcá lo que se esté por terminar.";
    } else if (total === 0 && this.#filtro === "urgentes" && this.#datos.productos.length) {
      mensaje = "No hay nada urgente.";
    }
    caja.hidden = mensaje === "";
    $("p", caja).textContent = mensaje;
    const boton = $("button", caja);
    boton.hidden = !(total === 0 && consulta && this.#filtro === "todo" && this.#datos.categorias.length);
    $("span", boton).textContent = `Agregar «${texto}»`;
  }

  #elegirFiltro(filtro) {
    this.#filtro = filtro;
    this.#retenidos.clear();
    for (const boton of $$(".filtro[data-filtro]")) {
      boton.setAttribute("aria-pressed", String(boton.dataset.filtro === filtro));
    }
    guardarPreferencia("filtro", filtro);
    this.#aplicarFiltros();
  }

  #recordarApertura(id, abierta) {
    if (sinTildes(this.#buscador.value)) return; // No recordar aperturas automáticas.
    if (abierta) this.#cerradas.delete(id);
    else this.#cerradas.add(id);
    guardarPreferencia("cerradas", [...this.#cerradas]);
  }

  // --- Foco: se conserva al volver a dibujar ------------------------------------------

  #focoActual() {
    const activo = document.activeElement;
    if (!activo || !this.#hoja.contains(activo)) return null;
    const fila = activo.closest(".producto");
    const control = ["tilde", "urgente", "editar"].find((clase) => activo.classList.contains(clase));
    if (fila && control) return `#p-${CSS.escape(fila.dataset.id)} .${control}`;
    const agregar = activo.closest(".agregar-aca");
    return agregar ? `.agregar-aca[data-categoria="${CSS.escape(agregar.dataset.categoria)}"]` : null;
  }

  #restaurarFoco(selector) {
    if (selector) this.#hoja.querySelector(selector)?.focus({ preventScroll: true });
  }

  // --- Eventos ------------------------------------------------------------------------

  #conectar() {
    this.#hoja.addEventListener("click", (evento) => this.#alHacerClic(evento));

    for (const boton of $$(".filtro[data-filtro]")) {
      boton.setAttribute("aria-pressed", String(boton.dataset.filtro === this.#filtro));
      boton.addEventListener("click", () => this.#elegirFiltro(boton.dataset.filtro));
    }
    $("#comparar-dia").setAttribute("aria-pressed", String(this.comparar));
    $("#comparar-dia").addEventListener("click", () => this.ponerComparar(!this.comparar));

    this.#buscador.addEventListener("input", () => this.#aplicarFiltros());
    this.#buscador.addEventListener("keydown", (evento) => {
      if (evento.key === "Escape" && this.#buscador.value) {
        this.#buscador.value = "";
        this.#aplicarFiltros();
      }
    });
    $("#sin-resultados button").addEventListener("click", () => {
      this.#al.agregar({ nombre: this.#buscador.value.trim() });
    });
    $('[data-accion="categorias"]').addEventListener("click", () => this.#al.categorias());

    // Arrastrar productos entre categorías.
    this.#hoja.addEventListener("dragstart", (evento) => this.#alEmpezarArrastre(evento));
    this.#hoja.addEventListener("dragend", () => this.#alTerminarArrastre());
    this.#hoja.addEventListener("dragover", (evento) => this.#alArrastrarEncima(evento));
    this.#hoja.addEventListener("dragleave", (evento) => {
      const seccion = evento.target.closest?.(".categoria");
      if (seccion && !seccion.contains(evento.relatedTarget)) seccion.classList.remove("destino");
    });
    this.#hoja.addEventListener("drop", (evento) => this.#alSoltar(evento));
  }

  #alHacerClic(evento) {
    const agregar = evento.target.closest(".agregar-aca");
    if (agregar) {
      this.#al.agregar({ categoria: agregar.dataset.categoria });
      return;
    }
    const boton = evento.target.closest("button");
    const fila = boton?.closest(".producto");
    if (!fila) return;
    const { id, estado } = fila.dataset;
    if (boton.classList.contains("tilde")) {
      this.#al.cambiarEstado(id, estado === "no_falta" ? "falta" : "no_falta");
    } else if (boton.classList.contains("urgente")) {
      // Quitar la urgencia deja el producto como "falta".
      this.#al.cambiarEstado(id, estado === "urgente" ? "falta" : "urgente");
    } else if (boton.classList.contains("editar")) {
      this.#al.editar(id);
    }
  }

  #alEmpezarArrastre(evento) {
    const fila = evento.target.closest?.(".producto");
    if (!fila) return;
    this.#arrastrado = fila.dataset.id;
    evento.dataTransfer.effectAllowed = "move";
    evento.dataTransfer.setData(TIPO_ARRASTRE, fila.dataset.id);
    evento.dataTransfer.setData("text/plain", $(".principal", fila).textContent);
    requestAnimationFrame(() => fila.classList.add("arrastrando"));
  }

  #alTerminarArrastre() {
    this.#arrastrado = null;
    for (const elemento of $$(".arrastrando, .destino", this.#hoja)) {
      elemento.classList.remove("arrastrando", "destino");
    }
  }

  #alArrastrarEncima(evento) {
    const seccion = evento.target.closest?.(".categoria");
    if (!seccion || !this.#arrastrado) return;
    evento.preventDefault();
    evento.dataTransfer.dropEffect = "move";
    if (!seccion.classList.contains("destino")) {
      for (const otra of $$(".destino", this.#hoja)) otra.classList.remove("destino");
      seccion.classList.add("destino");
    }
  }

  #alSoltar(evento) {
    const seccion = evento.target.closest?.(".categoria");
    const id = evento.dataTransfer.getData(TIPO_ARRASTRE) || this.#arrastrado;
    this.#alTerminarArrastre();
    if (!seccion || !id) return;
    evento.preventDefault();
    const producto = this.#datos.productos.find((p) => p.id === id);
    if (producto && producto.categoria !== seccion.dataset.categoria) {
      this.#al.mover(id, seccion.dataset.categoria);
    }
  }
}

/** Todo lo que se dibuja, menos los estados (para saber si alcanza con repintarlos). */
function firmaDe(datos) {
  return JSON.stringify([
    datos.categorias,
    datos.productos.map((producto) => ({ ...producto, estado: undefined })),
  ]);
}

function pintarEstado(fila, estado) {
  fila.dataset.estado = estado;
  $(".tilde", fila).setAttribute("aria-pressed", String(estado !== "no_falta"));
  $(".urgente", fila).setAttribute("aria-pressed", String(estado === "urgente"));
}

/** Celda de precio: monto (con link a la tienda), rebaja y promociones. */
export function pintarPrecio(celda, link, resumen, masBarataEn) {
  const tienda = celda.dataset.tienda;
  celda.replaceChildren();
  celda.removeAttribute("title");
  celda.classList.remove("mas-barato", "precio-viejo");
  if (!link) return;

  const lineas = [NOMBRE_TIENDA[tienda]];
  if (!resumen) {
    celda.append(crear("span", { clase: "sin-precio", texto: "sin precio" }));
    celda.title = `${NOMBRE_TIENDA[tienda]}: todavía no se consultó. Tocá «Actualizar precios».`;
    return;
  }
  const monto = crear("a", {
    clase: "monto",
    texto: resumen.disponible ? formatearPrecio(resumen.precio) : "sin stock",
    atributos: { href: link, target: "_blank", rel: "noopener noreferrer" },
  });
  if (resumen.disponible && resumen.descuento) {
    const antes = crear("span", { clase: "antes" });
    antes.append(crear("s", { texto: formatearPrecio(resumen.precioLista) }), ` −${resumen.descuento}%`);
    celda.append(antes);
    lineas.push(`Rebaja del ${resumen.descuento}% (antes ${formatearPrecio(resumen.precioLista)})`);
  }
  celda.append(monto);

  for (const promo of resumen.promos) {
    if (promo.aplicada) {
      lineas.push(`${promo.etiqueta}, ya incluida en el precio`);
      continue;
    }
    if (promo.conTarjeta) {
      const etiqueta = `${promo.etiqueta.replace(/ off$/, "")} con tarjeta`;
      celda.append(crear("span", { clase: "promo promo-tarjeta", texto: etiqueta }));
      lineas.push(`${etiqueta}: ${promo.detalle}`);
    } else if (promo.porUnidad && resumen.disponible) {
      const porUnidad = formatearPrecioRedondo(promo.porUnidad);
      const linea = crear("span", { clase: "promo" });
      linea.append(
        crear("span", { clase: "promo-etiqueta", texto: promo.etiqueta }),
        crear("span", { texto: promo.minimo > 1 ? `${porUnidad} c/u` : porUnidad }),
      );
      celda.append(linea);
      lineas.push(
        promo.minimo > 1
          ? `${promo.etiqueta}: llevando ${promo.minimo}, sale ${porUnidad} cada uno`
          : `${promo.etiqueta}: ${porUnidad}`,
      );
    }
  }
  if (resumen.error) {
    celda.classList.add("precio-viejo");
    const desde = resumen.ultimoOk ? ` Es el precio de ${formatearFecha(resumen.ultimoOk)}.` : "";
    lineas.push(`No se pudo actualizar: ${resumen.error}${desde}`);
  } else if (resumen.consultado) {
    lineas.push(`Consultado ${formatearFecha(resumen.consultado)}`);
  }
  if (masBarataEn === tienda) {
    celda.classList.add("mas-barato");
    lineas.push("Más barato que en la otra tienda");
  }
  celda.title = lineas.join("\n");
}
