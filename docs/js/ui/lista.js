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
// Al arrastrar cerca del borde de la pantalla, la lista se desliza sola.
const BORDE_DESLIZAR = 90; // px desde el borde (o desde el encabezado fijo)
const VELOCIDAD_MAXIMA = 26; // px por cuadro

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
  #punteroY = null;
  #ultimoMovimiento = 0;
  #cuadro = 0;
  comparar;

  /**
   * `al` tiene las acciones: cambiarEstado(id, estado), editar(id),
   * agregar({ categoria, nombre }), mover(id, categoria), categorias() y
   * desmarcarTodo().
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
    pintarPrecio($('.precio[data-tienda="carrefour"]', fila), producto.carrefour, carrefour, barata, producto.id);
    pintarPrecio($('.precio[data-tienda="dia"]', fila), producto.dia, dia, barata, producto.id);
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
    $("#desmarcar-todo").hidden = cuentas.faltan === 0;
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
    // Un clic afuera o Escape cierran el detalle de precio abierto.
    document.addEventListener("click", (evento) => {
      if (!evento.target.closest?.(".precio")) this.#cerrarDetalles();
    });
    document.addEventListener("keydown", (evento) => {
      if (evento.key !== "Escape") return;
      // Escape esconde el detalle aunque el mouse o el foco sigan sobre el precio.
      for (const celda of $$(".precio.abierto, .precio:hover, .precio:has(:focus-visible)", this.#hoja)) {
        celda.dataset.oculto = "";
      }
      this.#cerrarDetalles();
    });
    // Vuelve a mostrarse al pasar de nuevo el mouse o al salir el foco del precio.
    for (const tipo of ["mouseenter", "focusout"]) {
      this.#hoja.addEventListener(
        tipo,
        (evento) => {
          const celda = evento.target.closest?.(".precio");
          if (celda && !celda.contains(evento.relatedTarget)) delete celda.dataset.oculto;
        },
        true,
      );
    }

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
    $("#desmarcar-todo").addEventListener("click", () => this.#al.desmarcarTodo());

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

  /** Abre o cierra el detalle de un precio (para tocarlo sin mouse). */
  #alternarDetalle(boton) {
    const celda = boton.closest(".precio");
    const abrir = !celda.classList.contains("abierto");
    this.#cerrarDetalles();
    celda.classList.toggle("abierto", abrir);
    boton.setAttribute("aria-expanded", String(abrir));
  }

  #cerrarDetalles() {
    for (const celda of $$(".precio.abierto", this.#hoja)) {
      celda.classList.remove("abierto");
      celda.querySelector(".ver-precio")?.setAttribute("aria-expanded", "false");
    }
  }

  #alHacerClic(evento) {
    const ver = evento.target.closest(".ver-precio");
    if (ver) {
      this.#alternarDetalle(ver);
      return;
    }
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
    this.#punteroY = null;
    document.addEventListener("dragover", this.#seguirPuntero);
    this.#cuadro = requestAnimationFrame(this.#deslizar);
    evento.dataTransfer.effectAllowed = "move";
    evento.dataTransfer.setData(TIPO_ARRASTRE, fila.dataset.id);
    evento.dataTransfer.setData("text/plain", $(".principal", fila).textContent);
    requestAnimationFrame(() => fila.classList.add("arrastrando"));
  }

  #alTerminarArrastre() {
    this.#arrastrado = null;
    document.removeEventListener("dragover", this.#seguirPuntero);
    cancelAnimationFrame(this.#cuadro);
    for (const elemento of $$(".arrastrando, .destino", this.#hoja)) {
      elemento.classList.remove("arrastrando", "destino");
    }
  }

  // Se escucha en todo el documento: el puntero puede estar sobre el encabezado.
  #seguirPuntero = (evento) => {
    if (evento.clientY > 0) this.#punteroY = evento.clientY;
    this.#ultimoMovimiento = performance.now();
  };

  /** Mientras se arrastra, desliza la página si el puntero está cerca de un borde. */
  #deslizar = () => {
    if (!this.#arrastrado) return;
    const y = this.#punteroY;
    // Sin noticias del puntero (salió de la ventana): no se desliza.
    if (y !== null && performance.now() - this.#ultimoMovimiento < 400) {
      const arriba = $(".encabezado").getBoundingClientRect().bottom;
      const abajo = window.innerHeight;
      let paso = 0;
      if (y < arriba + BORDE_DESLIZAR) paso = -(arriba + BORDE_DESLIZAR - y);
      else if (y > abajo - BORDE_DESLIZAR) paso = y - (abajo - BORDE_DESLIZAR);
      if (paso) {
        const fuerza = Math.min(Math.abs(paso) / BORDE_DESLIZAR, 1);
        window.scrollBy(0, Math.sign(paso) * Math.max(3, fuerza * VELOCIDAD_MAXIMA));
      }
    }
    this.#cuadro = requestAnimationFrame(this.#deslizar);
  };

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

/**
 * Celda de precio: solo el precio de una unidad (con link a la tienda). Las
 * rebajas, promociones y avisos se ven al pasar el mouse por el precio o con
 * el ícono que aparece al lado cuando hay alguno.
 */
export function pintarPrecio(celda, link, resumen, masBarataEn, idProducto) {
  const tienda = celda.dataset.tienda;
  const otra = tienda === "carrefour" ? "dia" : "carrefour";
  celda.replaceChildren();
  celda.removeAttribute("title");
  celda.classList.remove("mas-barato", "precio-viejo", "abierto");
  if (!link) return;

  if (!resumen) {
    celda.append(crear("span", { clase: "sin-precio", texto: "sin precio" }));
    celda.title = `${NOMBRE_TIENDA[tienda]}: todavía no se consultó. Tocá «Actualizar precios».`;
    return;
  }
  const disponible = resumen.disponible;
  const monto = crear("a", {
    clase: "monto",
    texto: disponible ? formatearPrecio(resumen.precio) : "sin stock",
    atributos: { href: link, target: "_blank", rel: "noopener noreferrer" },
  });

  // Detalle: [texto, clase] por línea.
  const lineas = [];
  let hayAlgo = false;
  if (disponible && resumen.descuento) {
    hayAlgo = true;
    lineas.push([`${resumen.descuento}% de rebaja: antes ${formatearPrecio(resumen.precioLista)}`, "dp-promo"]);
  }
  for (const promo of resumen.promos) {
    if (promo.aplicada) {
      if (!resumen.descuento) lineas.push([`${promo.etiqueta}, ya incluida en el precio`, "dp-promo"]);
      continue;
    }
    if (!disponible) continue;
    hayAlgo = true;
    if (promo.conTarjeta) {
      const conTarjeta = formatearPrecioRedondo(resumen.precio * promo.factor);
      lineas.push([`${promo.etiqueta.replace(/ off$/, "")} pagando con tarjeta: ${conTarjeta}`, "dp-tarjeta"]);
      if (promo.detalle) lineas.push([promo.detalle, "dp-nota"]);
    } else if (promo.porUnidad) {
      const porUnidad = formatearPrecioRedondo(promo.porUnidad);
      lineas.push([
        promo.minimo > 1
          ? `${promo.etiqueta}: llevando ${promo.minimo}, sale ${porUnidad} c/u`
          : `${promo.etiqueta}: ${porUnidad}`,
        "dp-promo",
      ]);
    }
  }
  if (resumen.error) {
    hayAlgo = true;
    celda.classList.add("precio-viejo");
    const desde = resumen.ultimoOk ? ` Precio conseguido ${formatearFecha(resumen.ultimoOk)}.` : "";
    lineas.push([`No se pudo actualizar: ${resumen.error}${desde}`, "dp-error"]);
  }
  if (masBarataEn === tienda) {
    celda.classList.add("mas-barato");
    lineas.push([`Más barato que en ${NOMBRE_TIENDA[otra]}`, ""]);
  }
  const fecha = resumen.consultado ? `, consultado ${formatearFecha(resumen.consultado)}` : "";
  lineas.unshift([`${NOMBRE_TIENDA[tienda]}${fecha}`, "dp-titulo"]);

  const detalle = crear("span", {
    clase: "detalle-precio",
    atributos: { role: "tooltip", id: `dp-${idProducto}-${tienda}` },
  });
  for (const [texto, clase] of lineas) detalle.append(crear("span", { clase, texto }));
  monto.setAttribute("aria-describedby", detalle.id);

  const fila = crear("span", { clase: "monto-fila" });
  fila.append(monto);
  if (hayAlgo) {
    const ver = crear("button", {
      clase: "ver-precio",
      atributos: {
        type: "button",
        "aria-expanded": "false",
        "aria-describedby": detalle.id,
        "aria-label": resumen.error ? `Ver aviso del precio de ${NOMBRE_TIENDA[tienda]}` : `Ver descuentos de ${NOMBRE_TIENDA[tienda]}`,
      },
    });
    const uso = document.createElementNS("http://www.w3.org/2000/svg", "use");
    uso.setAttribute("href", resumen.error ? "#i-aviso" : "#i-etiqueta");
    const icono = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    icono.setAttribute("class", "icono");
    icono.setAttribute("aria-hidden", "true");
    icono.append(uso);
    ver.append(icono);
    fila.append(ver);
  }
  celda.append(fila, detalle);
}
