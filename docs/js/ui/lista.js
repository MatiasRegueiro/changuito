// La lista en pantalla: pestañas por comercio, categorías, productos, precios,
// filtros y búsqueda. Arrastrar está en arrastre.js y los precios, en precio.js.

import { NOMBRE_TIENDA } from "../enlaces.js";
import {
  agrupar,
  buscador,
  comparaConDia,
  contar,
  detalle,
  ordenAlfabetico,
  pestaniaDeProducto,
  productosDePestania,
} from "../modelo.js";
import { masBarata, resumir, tamaniosDistintos } from "../precios.js";
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import { plural } from "../texto.js";
import { deslizarCambio, entrarDesde, seVe } from "./animar.js";
import { Arrastre } from "./arrastre.js";
import { $, $$, clonar, crear, senalar } from "./dom.js";
import { prepararMenu } from "./menu.js";
import { conectarDetalles, pintarPrecio } from "./precio.js";

const FILTROS = ["todo", "faltan", "urgentes"];
const LO_QUE_TARDA_EN_DESLIZARSE = 1000; // ms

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
  #dibujada = ""; // La pestaña que está en la pantalla.
  #firma = "";
  #cuentas = null;
  #comparar;
  #descuentos;
  #parecidos = 0;
  #arrastre;
  #buscando = false;
  #entera = 0; // Temporizador mientras están dibujadas todas las categorías.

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
    // En el cuadro siguiente: al medir puede cambiar otra vez el tamaño de algo.
    const observador = new ResizeObserver(() => requestAnimationFrame(medir));
    observador.observe(encabezado);
    observador.observe(barra);
    // Al pasar a pantalla chica, el encabezado deja de estar fijo (igual que en estilos.css).
    matchMedia("(max-width: 40rem)").addEventListener("change", medir);
  }

  /** La pestaña que se está viendo. */
  get pestaniaActual() {
    return this.#datos?.pestanias.find((p) => p.id === this.#pestania) ?? null;
  }

  /** Mientras se espera otra lista: que no quede a la vista la anterior. */
  vaciar() {
    this.#hoja.replaceChildren();
    this.#pestanias.replaceChildren();
    this.#buscador.placeholder = "Buscar";
    for (const id of ["#sin-categorias", "#sin-resultados", "#comparar-dia", "#con-descuento"]) $(id).hidden = true;
    for (const cuenta of $$("[data-cuenta]")) cuenta.textContent = "0";
  }

  /** Al cambiar de lista (la propia o, para quien administra, la de otra persona). */
  ponerLista(idLista) {
    this.#idLista = idLista;
    this.#pestania = String(leerPreferencia(`pestania:${idLista}`, ""));
    this.#datos = null;
    this.#dibujada = "";
    this.#firma = "";
    this.#retenidos.clear();
  }

  mostrar(datos, precios) {
    this.#datos = datos;
    this.#precios = precios;
    this.#ponerAlDia();
  }

  /** Vuelve a dibujar todo (por ejemplo, cuando llegan precios nuevos). */
  redibujar() {
    this.#firma = "";
    this.#ponerAlDia();
  }

  /**
   * Dibuja la lista. Si solo cambiaron estados, actualiza en el lugar (se ve
   * pasar el resaltador); si algo cambió de lugar, se desliza hasta el nuevo.
   */
  #ponerAlDia() {
    if (!this.#datos || this.#arrastre.activo) return; // Al soltar lo arrastrado, se pone al día.
    if (!this.pestaniaActual) this.#pestania = this.#datos.pestanias[0].id;
    const { programas } = this.#datos.ajustes;
    const firma = firmaDe(this.#datos, this.#pestania, [this.#comparar, this.#descuentos, programas]);
    const soloEstados = firma === this.#firma;
    const anterior = this.#dibujada;
    this.#firma = firma;
    this.#dibujada = this.#pestania;
    this.#dibujarPestanias();
    if (soloEstados) {
      this.#actualizarEstados();
      this.#recontar();
      this.#aplicarFiltros();
    } else if (anterior === this.#pestania) {
      deslizarCambio(this.#hoja, this.#elementosALaVista, () => this.#dibujar());
    } else {
      this.#dibujar();
      const lugar = (id) => this.#datos.pestanias.findIndex((p) => p.id === id);
      if (lugar(anterior) !== -1) entrarDesde(this.#hoja, lugar(this.#pestania) > lugar(anterior) ? 1 : -1);
    }
  }

  /** Lo que se desliza cuando cambia de lugar: los productos y los títulos de las categorías a la vista. */
  #elementosALaVista = () => $$(".categoria:not([hidden])", this.#hoja)
    .filter((seccion) => seVe(seccion.getBoundingClientRect()))
    .flatMap((seccion) => $$(".titulo-categoria, .producto:not([hidden])", seccion));

  /** Cuántos productos parecidos de Día hay para revisar (se ofrece en el menú). */
  ponerParecidos(cantidad) {
    this.#parecidos = cantidad;
  }

  elegirPestania(id) {
    if (!this.#datos?.pestanias.some((p) => p.id === id) || id === this.#pestania) return;
    this.#pestania = id;
    guardarPreferencia(`pestania:${this.#idLista}`, id);
    this.#retenidos.clear();
    this.#ponerAlDia();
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
    this.#dibujarEntera();
    senalar(fila);
  }

  /**
   * En el celular, las categorías lejanas no se dibujan y el navegador supone cuánto
   * miden (ver lista.css): para deslizarse justo hasta un producto hay que dibujar
   * todas hasta que llegue. Después lo recuerda.
   */
  #dibujarEntera() {
    clearTimeout(this.#entera);
    this.#hoja.classList.add("entera");
    this.#entera = setTimeout(() => this.#hoja.classList.remove("entera"), LO_QUE_TARDA_EN_DESLIZARSE);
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
    this.#ponerAlDia();
  }

  #ponerDescuentos(activo) {
    this.#descuentos = activo;
    guardarPreferencia("descuentos", activo);
    this.#ponerAlDia();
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
    $(".principal", fila).textContent = producto.nombre;
    $(".detalle", fila).textContent = detalle(producto);
    const texto = `${producto.nombre} ${detalle(producto)}`.trim(); // Lo mismo que se lee en la fila.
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
    const { programas } = this.#datos.ajustes;
    const principal = resumir(this.#precios.entrada(producto.link), { programas });
    const dia = resumir(this.#precios.entrada(linkDeDia), { programas });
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
    deslizarCambio(this.#hoja, this.#elementosALaVista, () => {
      for (const detalle of detalles) detalle.open = abrir;
    });
    for (const detalle of detalles) {
      const id = detalle.closest(".categoria").dataset.categoria;
      if (abrir) this.#cerradas.delete(id);
      else this.#cerradas.add(id);
    }
    guardarPreferencia("cerradas", [...this.#cerradas]);
  }

  // --- Filtros y búsqueda -------------------------------------------------------------

  #pasaElFiltro({ id, estado }) {
    if (this.#filtro === "todo" || this.#retenidos.has(id)) return true;
    return this.#filtro === "faltan" ? estado !== "no_falta" : estado === "urgente";
  }

  #aplicarFiltros() {
    if (!this.#datos) return;
    const consulta = this.#buscador.value.trim();
    const coincide = buscador(consulta);
    const seMuestran = new Set(
      productosDePestania(this.#datos, this.#pestania)
        .filter((producto) => this.#pasaElFiltro(producto) && coincide(producto))
        .map(({ id }) => id),
    );
    const filtrando = consulta !== "" || this.#filtro !== "todo";
    this.#hoja.classList.toggle("filtrando", filtrando);
    this.#hoja.dataset.filtro = this.#filtro;
    for (const seccion of $$(".categoria", this.#hoja)) {
      let visibles = 0;
      for (const fila of $$(".producto", seccion)) {
        fila.hidden = !seMuestran.has(fila.dataset.id);
        if (!fila.hidden) visibles += 1;
      }
      seccion.hidden = filtrando && visibles === 0;
      // Mientras se busca, las categorías con resultados se abren solas; después, vuelven a estar como antes.
      if (consulta && visibles) $("details", seccion).open = true;
      else if (this.#buscando && !consulta) $("details", seccion).open = !this.#cerradas.has(seccion.dataset.categoria);
    }
    this.#buscando = consulta !== "";
    this.#mostrarVacio(seMuestran.size, consulta);
  }

  /** Qué decir cuando no hay nada para mostrar. */
  #mostrarVacio(total, consulta) {
    const caja = $("#sin-resultados");
    const hayProductos = productosDePestania(this.#datos, this.#pestania).length > 0;
    const enTodo = this.#filtro === "todo";
    let mensaje = "";
    if (total === 0 && consulta) {
      mensaje = enTodo
        ? `No hay ningún producto que coincida con «${consulta}» en ${this.pestaniaActual.nombre}.`
        : `No hay productos que coincidan con «${consulta}» en este filtro.`;
    } else if (total === 0 && hayProductos && this.#filtro === "faltan") {
      mensaje = "No falta nada. Marcá lo que se esté por terminar.";
    } else if (total === 0 && hayProductos && this.#filtro === "urgentes") {
      mensaje = "No hay nada urgente.";
    }
    caja.hidden = mensaje === "";
    $("p", caja).textContent = mensaje;
    const buscarOtra = total === 0 && consulta !== "";
    $("#en-otras-pestanias").replaceChildren(...(buscarOtra ? this.#enOtrasPestanias(consulta) : []));
    const agregar = $("#agregar-buscado");
    const hayCategorias = this.#datos.categorias.some((c) => c.pestania === this.#pestania);
    agregar.hidden = !(buscarOtra && enTodo && hayCategorias);
    $("span", agregar).textContent = `Agregar «${consulta}»`;
  }

  /** Un botón por cada otra pestaña que tiene lo que se busca: «En Farmacity hay 2». */
  #enOtrasPestanias(consulta) {
    const coincide = buscador(consulta);
    return this.#datos.pestanias.filter(({ id }) => id !== this.#pestania).flatMap(({ id, nombre }) => {
      const cuantos = productosDePestania(this.#datos, id).filter(coincide).length;
      if (!cuantos) return [];
      const boton = crear("button", {
        clase: "boton",
        texto: `En ${nombre} hay ${cuantos}`,
        atributos: { type: "button" },
      });
      boton.dataset.pestania = id;
      return [boton];
    });
  }

  #elegirFiltro(filtro) {
    this.#filtro = filtro;
    this.#retenidos.clear();
    for (const boton of $$(".filtro[data-filtro]")) {
      boton.setAttribute("aria-pressed", String(boton.dataset.filtro === filtro));
    }
    guardarPreferencia("filtro", filtro);
    deslizarCambio(this.#hoja, this.#elementosALaVista, () => this.#aplicarFiltros());
  }

  #recordarApertura(id, abierta) {
    if (abierta !== this.#cerradas.has(id)) return; // Ya estaba anotado (o recién se dibujó).
    if (this.#buscando) return; // No recordar aperturas automáticas.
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
    $("#agregar-buscado").addEventListener("click", () => {
      this.#al.agregar({ nombre: this.#buscador.value.trim() });
    });
    $("#en-otras-pestanias").addEventListener("click", ({ target }) => {
      if (target.dataset.pestania) {
        this.#elegirFiltro("todo");
        this.elegirPestania(target.dataset.pestania);
      }
    });
    $('[data-accion="categorias"]').addEventListener("click", () => this.#al.categorias());
    prepararMenu($("#abrir-acciones"), $("#menu-acciones"), {
      alAbrir: () => this.#prepararMenu(),
      alElegir: (opcion) => this.#elegirDelMenu(opcion),
    });
    this.#arrastre = new Arrastre({
      hoja: this.#hoja,
      pestanias: this.#pestanias,
      contexto: () => ({ pestania: this.#pestania, libre: !ordenAlfabetico(this.#datos) }),
      al: this.#al,
      alSoltar: () => this.#ponerAlDia(),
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
  }

  #alHacerClic(evento) {
    const titulo = evento.target.closest(".titulo-categoria");
    if (titulo) {
      evento.preventDefault(); // En lugar de abrir o cerrar de golpe.
      const detalles = titulo.closest("details");
      deslizarCambio(this.#hoja, this.#elementosALaVista, () => {
        detalles.open = !detalles.open;
      });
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
