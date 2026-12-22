// La lista en pantalla: pestañas por comercio, categorías, productos, precios,
// filtros y búsqueda. Arrastrar está en arrastre.js y los precios, en precio.js.

import { NOMBRE_TIENDA } from "../enlaces.js";
import {
  agrupar,
  comparaConDia,
  contar,
  descripcion,
  detalle,
  ordenAlfabetico,
  pestaniaDeProducto,
  productosDePestania,
  textoDeBusqueda,
} from "../modelo.js";
import { masBarata, resumir, tamaniosDistintos } from "../precios.js";
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import { plural, sinTildes } from "../texto.js";
import { deslizarCambio, seVe } from "./animar.js";
import { Arrastre } from "./arrastre.js";
import { $, $$, clonar, crear } from "./dom.js";
import { prepararMenu } from "./menu.js";
import { conectarDetalles, pintarPrecio } from "./precio.js";

const FILTROS = ["todo", "faltan", "urgentes"];

export class VistaLista {
  #al;
  #hoja = $("#hoja");
  #pestanias = $("#pestanias");
  #buscador = $("#buscar");
  #idLista = "";
  #pestania = "";
  #filtro;
  #cerradas;
  #retenidos = new Set();
  #datos = null;
  #precios = null;
  #firma = "";
  #cuentas = null;
  #comparar;
  #descuentos;
  #parecidos = 0;

  /**
   * `al` tiene las acciones: cambiarEstado(id, estado), editar(id),
   * agregar({ categoria, nombre }), mover(id, categoria, antesDe),
   * moverCategoria(id, pestania, antesDe), moverAPestania(id, pestania),
   * categorias(), desmarcarTodo(), desmarcarUrgentes(), buscarEnDia(),
   * revisarParecidos(), editarPestania(id o null para una nueva) y
   * pestaniaElegida().
   */
  constructor(al) {
    this.#al = al;
    const filtro = leerPreferencia("filtro", "todo");
    this.#filtro = FILTROS.includes(filtro) ? filtro : "todo";
    const cerradas = leerPreferencia("cerradas", []);
    this.#cerradas = new Set(Array.isArray(cerradas) ? cerradas.map(String) : []);
    this.#comparar = leerPreferencia("comparar", false) === true;
    this.#descuentos = leerPreferencia("descuentos", false) === true;
    this.#conectar();
    this.#medirLoFijo();
  }

  #medirLoFijo() {
    // Lo fijo arriba: en la compu, el encabezado y la barra de la lista; en el
    // celular, solo la barra. Lo que se desliza hasta quedar a la vista (al
    // señalar un producto o al pasar con Tab) no tiene que quedar tapado.
    const encabezado = $(".encabezado");
    const barra = $(".encabezado-lista");
    const medir = () => {
      const fijo = getComputedStyle(encabezado).position === "sticky";
      const raiz = document.documentElement.style;
      raiz.setProperty("--alto-encabezado", `${fijo ? encabezado.offsetHeight : 0}px`);
      raiz.setProperty("--alto-fijo", `${(fijo ? encabezado.offsetHeight : 0) + barra.offsetHeight}px`);
    };
    const observador = new ResizeObserver(medir);
    observador.observe(encabezado);
    observador.observe(barra);
    // Al pasar a pantalla chica, el encabezado deja de estar fijo (igual que en estilos.css).
    matchMedia("(max-width: 40rem)").addEventListener("change", medir);
  }

  /** La pestaña que se está viendo. */
  get pestaniaActual() {
    return this.#datos?.pestanias.find((p) => p.id === this.#pestania) ?? null;
  }

  /** Al cambiar de lista (la propia o, para quien administra, la de otra persona). */
  ponerLista(idLista) {
    this.#idLista = idLista;
    this.#pestania = String(leerPreferencia(`pestania:${idLista}`, ""));
    this.#datos = null;
    this.#firma = "";
    this.#retenidos.clear();
  }

  /**
   * Dibuja la lista. Si solo cambiaron estados, actualiza en el lugar (se ve
   * pasar el resaltador); si algo cambió de lugar, se desliza hasta el nuevo.
   */
  mostrar(datos, precios) {
    const anterior = this.#firma && this.#pestania;
    this.#datos = datos;
    this.#precios = precios;
    if (!this.pestaniaActual) this.#pestania = datos.pestanias[0].id;
    const firma = firmaDe(datos, this.#pestania, [this.#comparar, this.#descuentos]);
    const soloEstados = firma === this.#firma;
    this.#firma = firma;
    this.#dibujarPestanias();
    if (soloEstados) {
      this.#actualizarEstados();
      this.#recontar();
      this.#aplicarFiltros();
    } else if (anterior === this.#pestania) {
      deslizarCambio(this.#elementosALaVista, () => this.#dibujar());
    } else {
      this.#dibujar();
    }
  }

  /** Lo que se desliza cuando cambia de lugar: los productos y los títulos de las categorías a la vista. */
  #elementosALaVista = () => $$(".categoria:not([hidden])", this.#hoja)
    .filter((seccion) => seVe(seccion.getBoundingClientRect()))
    .flatMap((seccion) => $$(".titulo-categoria, .producto:not([hidden])", seccion));

  /** Vuelve a dibujar todo (por ejemplo, cuando llegan precios nuevos). */
  redibujar() {
    if (this.#datos) this.#dibujar();
  }

  /** Cuántos productos parecidos de Día hay para revisar (se ofrece en el menú). */
  ponerParecidos(cantidad) {
    this.#parecidos = cantidad;
  }

  elegirPestania(id) {
    if (!this.#datos?.pestanias.some((p) => p.id === id) || id === this.#pestania) return;
    this.#pestania = id;
    guardarPreferencia(`pestania:${this.#idLista}`, id);
    this.#retenidos.clear();
    this.#firma = "";
    this.mostrar(this.#datos, this.#precios);
    this.#al.pestaniaElegida();
  }

  /** Señala un producto (después de moverlo o agregarlo), aunque esté en otra pestaña. */
  senalar(id) {
    const producto = this.#datos?.productos.find((p) => p.id === id);
    const pestania = producto && pestaniaDeProducto(this.#datos, producto);
    if (pestania && pestania.id !== this.#pestania) this.elegirPestania(pestania.id);
    const fila = document.getElementById(`p-${id}`);
    if (!fila) return;
    const detalles = fila.closest("details");
    if (detalles && !detalles.open) detalles.open = true;
    if (fila.hidden) { // Por la búsqueda o por el filtro.
      this.#buscador.value = "";
      this.#elegirFiltro("todo");
    }
    fila.classList.remove("recien-movido");
    void fila.offsetWidth; // Reinicia la animación.
    fila.classList.add("recien-movido");
    fila.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  enfocarBuscador() {
    this.#buscador.focus();
  }

  get #comparando() {
    return this.#comparar && comparaConDia(this.pestaniaActual);
  }

  #ponerComparar(activo) {
    this.#comparar = activo;
    guardarPreferencia("comparar", activo);
    this.mostrar(this.#datos, this.#precios);
  }

  #ponerDescuentos(activo) {
    this.#descuentos = activo;
    guardarPreferencia("descuentos", activo);
    this.mostrar(this.#datos, this.#precios);
  }

  // --- Dibujo ---------------------------------------------------------------------

  #dibujarPestanias() {
    const { pestanias } = this.#datos;
    const zona = this.#pestanias;
    // Si son las mismas se actualizan en el lugar: reemplazarlas en medio de un clic lo anularía.
    const sonLasMismas = pestanias.length === zona.children.length &&
      pestanias.every(({ id }, indice) => zona.children[indice].dataset.pestania === id);
    if (!sonLasMismas) zona.replaceChildren(...pestanias.map(botonDePestania));
    for (const [indice, { id, nombre }] of pestanias.entries()) {
      const boton = zona.children[indice];
      const { faltan } = contar(productosDePestania(this.#datos, id));
      boton.setAttribute("aria-selected", String(id === this.#pestania));
      boton.tabIndex = id === this.#pestania ? 0 : -1;
      $("span", boton).textContent = nombre;
      const cuenta = $(".faltan-pestania", boton);
      cuenta.hidden = !faltan;
      cuenta.textContent = faltan ? String(faltan) : "";
      cuenta.title = plural(faltan, "producto marcado", "productos marcados");
    }

    const actual = this.pestaniaActual;
    this.#hoja.setAttribute("aria-labelledby", `pestania-${actual.id}`);
    $("#editar-pestania").setAttribute("aria-label", `Renombrar o eliminar la pestaña ${actual.nombre}`);
    $("#editar-pestania").title = `Renombrar o eliminar «${actual.nombre}»`;
    this.#buscador.placeholder = `Buscar en ${actual.nombre}`;
    const comparar = $("#comparar-dia");
    comparar.hidden = !comparaConDia(actual);
    comparar.setAttribute("aria-pressed", String(this.#comparar));
    const descuentos = $("#con-descuento");
    descuentos.hidden = !actual.tienda;
    descuentos.setAttribute("aria-pressed", String(this.#descuentos));
  }

  #dibujar() {
    const foco = this.#focoActual();
    const fragmento = document.createDocumentFragment();
    this.#hoja.toggleAttribute("data-comparar", this.#comparando);
    const grupos = agrupar(this.#datos, this.#pestania);
    for (const { categoria, productos } of grupos) {
      const seccion = clonar("plantilla-categoria");
      seccion.dataset.categoria = categoria.id;
      $(".titulo-categoria", seccion).id = `t-${categoria.id}`;
      const titulo = $("h2", seccion);
      titulo.id = `cat-${categoria.id}`;
      titulo.textContent = categoria.nombre;
      seccion.setAttribute("aria-labelledby", titulo.id);
      $(".resumen-total", seccion).textContent = plural(productos.length, "producto");
      const lista = $(".productos", seccion);
      for (const producto of productos) lista.append(this.#fila(producto));
      seccion.classList.toggle("con-precios", Boolean(lista.querySelector(".con-precio")));
      $(".columna-principal", seccion).textContent = NOMBRE_TIENDA[this.pestaniaActual.tienda] ?? "";
      const agregar = $(".agregar-aca", seccion);
      agregar.dataset.categoria = categoria.id;
      $("span", agregar).textContent = `Agregar a ${categoria.nombre}`;
      const detalles = $("details", seccion);
      detalles.open = !this.#cerradas.has(categoria.id);
      detalles.addEventListener("toggle", () => this.#recordarApertura(categoria.id, detalles.open));
      fragmento.append(seccion);
    }
    this.#hoja.replaceChildren(fragmento);
    const vacia = $("#sin-categorias");
    vacia.hidden = grupos.length > 0;
    $("p", vacia).textContent =
      `${this.pestaniaActual.nombre} todavía no tiene categorías. Creá la primera, o arrastrá ` +
      "un producto de otra pestaña hasta esta.";
    this.#recontar();
    this.#aplicarFiltros();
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
    this.#pintarPrecios(fila, producto);
    return fila;
  }

  #pintarPrecios(fila, producto) {
    const { tienda } = this.pestaniaActual;
    const comparando = this.#comparando;
    const linkDeDia = comparando ? producto.dia : "";
    // Las filas sin link no reservan lugar para el precio.
    if (!producto.link && !linkDeDia) return;
    fila.classList.add("con-precio");
    const principal = resumir(this.#precios.entrada(producto.link));
    const dia = resumir(this.#precios.entrada(linkDeDia));
    const barata = comparando ? masBarata(principal, dia, { conDescuento: this.#descuentos }) : null;
    const porMedida = comparando && tamaniosDistintos(principal, dia);
    const columnas = [["principal", producto.link, principal, tienda], ["dia", linkDeDia, dia, "dia"]];
    for (const [columna, link, resumen, tiendaDeColumna] of columnas) {
      pintarPrecio($(`.precio[data-columna="${columna}"]`, fila), {
        link,
        resumen,
        tienda: tiendaDeColumna,
        esMasBarata: barata === columna,
        porMedida,
        conDescuento: this.#descuentos,
        cambio: this.#precios.cambiados.has(link),
      });
    }
  }

  #actualizarEstados() {
    for (const producto of productosDePestania(this.#datos, this.#pestania)) {
      const fila = document.getElementById(`p-${producto.id}`);
      if (fila && fila.dataset.estado !== producto.estado) {
        if (this.#filtro !== "todo" && !fila.hidden) this.#retenidos.add(producto.id);
        pintarEstado(fila, producto.estado);
      }
    }
  }

  #recontar() {
    const cuentas = contar(productosDePestania(this.#datos, this.#pestania));
    for (const [clave, valor] of Object.entries(cuentas)) {
      $(`[data-cuenta="${clave}"]`).textContent = String(valor);
    }
    this.#cuentas = cuentas;
    for (const seccion of $$(".categoria", this.#hoja)) {
      const faltan = $$('.producto:not([data-estado="no_falta"])', seccion).length;
      const urgentes = $$('.producto[data-estado="urgente"]', seccion).length;
      $(".resumen", seccion).replaceChildren(
        ...textoDeFaltantes(faltan, urgentes).map(([texto, clase]) => crear("span", { clase, texto })),
        $(".resumen-total", seccion),
      );
    }
  }

  // --- Menú "Más acciones" de la pestaña ---------------------------------------------

  /** Muestra solo las opciones que sirven ahora, con sus textos al día. */
  #prepararMenu() {
    const opcion = (nombre) => $(`[data-menu="${nombre}"]`);
    const pestania = this.pestaniaActual;
    const { faltan = 0, urgentes = 0 } = this.#cuentas ?? {};
    const detalles = $$(".categoria details", this.#hoja);
    opcion("desmarcar-todo").hidden = faltan === 0;
    opcion("desmarcar-urgentes").hidden = urgentes === 0;
    opcion("plegar").hidden = detalles.length === 0;
    opcion("plegar").textContent = detalles.some((d) => d.open) ? "Colapsar todo" : "Expandir todo";
    opcion("categorias").textContent = `Categorías de ${pestania?.nombre ?? "la pestaña"}`;
    opcion("buscar-dia").hidden = !comparaConDia(pestania);
    opcion("parecidos").hidden = !comparaConDia(pestania) || !this.#parecidos;
    opcion("parecidos").textContent = `Revisar parecidos en Día (${this.#parecidos})`;
    opcion("descuentos").hidden = !pestania?.tienda;
    opcion("descuentos").setAttribute("aria-checked", String(this.#descuentos));
    opcion("comparar").hidden = !comparaConDia(pestania);
    opcion("comparar").setAttribute("aria-checked", String(this.#comparar));
    opcion("editar-pestania").textContent = `Renombrar o eliminar «${pestania?.nombre ?? "la pestaña"}»`;
  }

  #elegirDelMenu(opcion) {
    const acciones = {
      "desmarcar-todo": () => this.#al.desmarcarTodo(),
      "desmarcar-urgentes": () => this.#al.desmarcarUrgentes(),
      plegar: () => this.#alternarTodas(),
      categorias: () => this.#al.categorias(),
      "buscar-dia": () => this.#al.buscarEnDia(),
      parecidos: () => this.#al.revisarParecidos(),
      descuentos: () => this.#ponerDescuentos(!this.#descuentos),
      comparar: () => this.#ponerComparar(!this.#comparar),
      "editar-pestania": () => this.#al.editarPestania(this.#pestania),
      "agregar-pestania": () => this.#al.editarPestania(null),
    };
    acciones[opcion.dataset.menu]?.();
  }

  #alternarTodas() {
    const detalles = $$(".categoria details", this.#hoja);
    const abrir = !detalles.some((d) => d.open);
    for (const detalle of detalles) {
      detalle.open = abrir;
      const id = detalle.closest(".categoria").dataset.categoria;
      if (abrir) this.#cerradas.delete(id);
      else this.#cerradas.add(id);
    }
    guardarPreferencia("cerradas", [...this.#cerradas]);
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
    const hayProductos = productosDePestania(this.#datos, this.#pestania).length > 0;
    const nombre = this.pestaniaActual.nombre;
    let mensaje = "";
    if (total === 0 && consulta) {
      mensaje = this.#filtro === "todo"
        ? `No hay ningún producto que coincida con «${texto}» en ${nombre}.`
        : `No hay productos que coincidan con «${texto}» en este filtro.`;
    } else if (total === 0 && this.#filtro === "faltan" && hayProductos) {
      mensaje = "No falta nada. Marcá lo que se esté por terminar.";
    } else if (total === 0 && this.#filtro === "urgentes" && hayProductos) {
      mensaje = "No hay nada urgente.";
    }
    caja.hidden = mensaje === "";
    $("p", caja).textContent = mensaje;
    const boton = $("button", caja);
    const hayCategorias = this.#datos.categorias.some((c) => c.pestania === this.#pestania);
    boton.hidden = !(total === 0 && consulta && this.#filtro === "todo" && hayCategorias);
    $("span", boton).textContent = `Agregar «${texto}»`;
  }

  #elegirFiltro(filtro) {
    this.#filtro = filtro;
    this.#retenidos.clear();
    for (const boton of $$(".filtro[data-filtro]")) {
      boton.setAttribute("aria-pressed", String(boton.dataset.filtro === filtro));
    }
    guardarPreferencia("filtro", filtro);
    deslizarCambio(this.#elementosALaVista, () => this.#aplicarFiltros());
  }

  #recordarApertura(id, abierta) {
    if (abierta !== this.#cerradas.has(id)) return; // Ya estaba anotado (o recién se dibujó).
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
    conectarDetalles(this.#hoja);
    this.#conectarPestanias();

    for (const boton of $$(".filtro[data-filtro]")) {
      boton.setAttribute("aria-pressed", String(boton.dataset.filtro === this.#filtro));
      boton.addEventListener("click", () => this.#elegirFiltro(boton.dataset.filtro));
    }
    $("#comparar-dia").addEventListener("click", () => this.#ponerComparar(!this.#comparar));
    $("#con-descuento").addEventListener("click", () => this.#ponerDescuentos(!this.#descuentos));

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
    prepararMenu($("#abrir-acciones"), $("#menu-acciones"), {
      alAbrir: () => this.#prepararMenu(),
      alElegir: (opcion) => this.#elegirDelMenu(opcion),
    });
    new Arrastre({
      hoja: this.#hoja,
      pestanias: this.#pestanias,
      contexto: () => ({ pestania: this.#pestania, libre: !ordenAlfabetico(this.#datos) }),
      al: this.#al,
    });
  }

  #conectarPestanias() {
    this.#pestanias.addEventListener("click", (evento) => {
      const boton = evento.target.closest(".pestania");
      if (boton) this.elegirPestania(boton.dataset.pestania);
    });
    // Flechas, Inicio y Fin para moverse entre pestañas (patrón de pestañas accesibles).
    this.#pestanias.addEventListener("keydown", (evento) => {
      const botones = $$(".pestania", this.#pestanias);
      const actual = botones.indexOf(evento.target.closest(".pestania"));
      if (actual === -1) return;
      const destino = {
        ArrowRight: (actual + 1) % botones.length,
        ArrowLeft: (actual - 1 + botones.length) % botones.length,
        Home: 0,
        End: botones.length - 1,
      }[evento.key];
      if (destino === undefined) return;
      evento.preventDefault();
      botones[destino].focus();
      this.elegirPestania(botones[destino].dataset.pestania);
    });
    $("#agregar-pestania").addEventListener("click", () => this.#al.editarPestania(null));
    $("#editar-pestania").addEventListener("click", () => this.#al.editarPestania(this.#pestania));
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
}

function botonDePestania({ id }) {
  const boton = clonar("plantilla-pestania");
  boton.id = `pestania-${id}`;
  boton.dataset.pestania = id;
  return boton;
}

/** Lo que falta en una categoría, «Faltan 3» y «1 urgente», como [texto, clase]. */
export function textoDeFaltantes(faltan, urgentes) {
  const partes = [];
  if (faltan) partes.push([faltan === 1 ? "Falta 1" : `Faltan ${faltan}`, "resumen-faltan"]);
  if (urgentes) partes.push([plural(urgentes, "urgente"), "resumen-urgentes"]);
  return partes;
}

/**
 * Todo lo que se dibuja, menos los estados: si no cambió, alcanza con
 * repintar los estados en el lugar (y se ve la animación del resaltador).
 */
function firmaDe(datos, pestania, opciones) {
  return JSON.stringify([
    pestania,
    opciones,
    datos.ajustes,
    datos.pestanias,
    datos.categorias,
    datos.productos.map((producto) => ({ ...producto, estado: undefined })),
  ]);
}

function pintarEstado(fila, estado) {
  fila.dataset.estado = estado;
  $(".tilde", fila).setAttribute("aria-pressed", String(estado !== "no_falta"));
  $(".urgente", fila).setAttribute("aria-pressed", String(estado === "urgente"));
}
