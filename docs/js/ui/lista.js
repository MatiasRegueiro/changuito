// La lista en pantalla: pestañas por comercio, categorías, productos, precios,
// filtros, búsqueda y arrastrar productos a otra categoría o a otra pestaña.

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
import { masBarata, nombreCortoDePromo, resumir } from "../precios.js";
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import { formatearFecha, formatearPrecio, formatearPrecioRedondo, plural, sinTildes } from "../texto.js";
import { $, $$, clonar, crear } from "./dom.js";
import { prepararMenu } from "./menu.js";

const FILTROS = ["todo", "faltan", "urgentes"];
const TIPO_ARRASTRE = "application/x-changuito";
// Al arrastrar cerca del borde de la pantalla, la lista se desliza sola.
const BORDE_DESLIZAR = 90; // px desde el borde (o desde el encabezado fijo)
const VELOCIDAD_MAXIMA = 26; // px por cuadro
const ESPERA_TOQUE = 400; // ms manteniendo apretado para empezar a arrastrar con el dedo
const TOLERANCIA_TOQUE = 10; // px que se puede mover el dedo mientras espera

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
  #arrastrado = null;
  #punteroY = null;
  #ultimoMovimiento = 0;
  #cuadro = 0;
  #comparar;
  #cuentas = null;
  #toque = null; // Arrastre con el dedo en curso.
  #descuentos;

  /**
   * `al` tiene las acciones: cambiarEstado(id, estado), editar(id),
   * agregar({ categoria, nombre }), mover(id, categoria, antesDe),
   * moverCategoria(id, pestania, antesDe),
   * moverAPestania(id, pestania), categorias(), desmarcarTodo(), desmarcarUrgentes(), buscarEnDia(),
   * editarPestania(id o null para una nueva) y pestaniaElegida().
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

  /** Dibuja la lista. Si solo cambiaron estados, actualiza en el lugar (con animación). */
  mostrar(datos, precios) {
    this.#datos = datos;
    this.#precios = precios;
    if (!this.pestaniaActual) this.#pestania = datos.pestanias[0].id;
    const firma = firmaDe(datos, this.#pestania, [this.#comparar, this.#descuentos]);
    const soloEstados = firma === this.#firma;
    this.#firma = firma;
    this.#dibujarPestanias();
    if (soloEstados) this.#actualizarEstados();
    else this.#dibujar();
    this.#recontar();
    this.#aplicarFiltros();
  }

  /** Vuelve a dibujar todo (por ejemplo, cuando llegan precios nuevos). */
  redibujar() {
    if (!this.#datos) return;
    this.#firma = "";
    this.mostrar(this.#datos, this.#precios);
  }

  elegirPestania(id) {
    if (!this.#datos?.pestanias.some((p) => p.id === id) || id === this.#pestania) return;
    this.#pestania = id;
    guardarPreferencia(`pestania:${this.#idLista}`, id);
    this.#retenidos.clear();
    this.redibujar();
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
    if (fila.hidden) this.#elegirFiltro("todo");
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
    this.redibujar();
  }

  #ponerDescuentos(activo) {
    this.#descuentos = activo;
    guardarPreferencia("descuentos", activo);
    this.redibujar();
  }

  // --- Dibujo ---------------------------------------------------------------------

  #dibujarPestanias() {
    const foco = document.activeElement?.closest?.(".pestania")?.dataset.pestania;
    const botones = this.#datos.pestanias.map((pestania) => {
      const elegida = pestania.id === this.#pestania;
      const boton = crear("button", {
        clase: "pestania",
        atributos: {
          type: "button",
          role: "tab",
          id: `pestania-${pestania.id}`,
          "aria-selected": String(elegida),
          "aria-controls": "hoja",
          tabindex: elegida ? "0" : "-1",
        },
      });
      boton.dataset.pestania = pestania.id;
      const faltan = contar(productosDePestania(this.#datos, pestania.id)).faltan;
      boton.append(crear("span", { texto: pestania.nombre }));
      if (faltan) {
        boton.append(crear("span", {
          clase: "faltan-pestania",
          texto: String(faltan),
          atributos: { title: plural(faltan, "producto marcado", "productos marcados") },
        }));
      }
      return boton;
    });
    this.#pestanias.replaceChildren(...botones);
    if (foco) this.#pestanias.querySelector(`[data-pestania="${CSS.escape(foco)}"]`)?.focus();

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

    const tienda = this.pestaniaActual.tienda;
    const dia = this.#comparando ? producto.dia : "";
    // Las filas sin link no reservan lugar para el precio.
    fila.classList.toggle("con-precio", Boolean(producto.link || dia));
    const resumenPrincipal = resumir(this.#precios.entrada(producto.link));
    const resumenDia = resumir(this.#precios.entrada(dia));
    const barata = this.#comparando
      ? masBarata(resumenPrincipal, resumenDia, { conDescuento: this.#descuentos })
      : null;
    const precios = { principal: [producto.link, resumenPrincipal, tienda], dia: [dia, resumenDia, "dia"] };
    for (const [columna, [link, resumen, tiendaDeColumna]] of Object.entries(precios)) {
      pintarPrecio($(`.precio[data-columna="${columna}"]`, fila), {
        link,
        resumen,
        tienda: tiendaDeColumna,
        masBarata: barata === columna,
        otraTienda: columna === "dia" ? tienda : "dia",
        id: `dp-${producto.id}-${columna}`,
        conDescuento: this.#descuentos,
      });
    }
    return fila;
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
      $(".resumen-estado", seccion).replaceChildren(
        ...textoDeFaltantes(faltan, urgentes).map(([texto, clase]) => crear("span", { clase, texto })),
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
    this.#conectarDetallesDePrecio();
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

    // Arrastrar productos y categorías.
    this.#hoja.addEventListener("dragstart", (evento) => this.#alEmpezarArrastre(evento));
    this.#hoja.addEventListener("dragend", () => this.#alTerminarArrastre());
    this.#hoja.addEventListener("dragover", (evento) => this.#alArrastrarEncima(evento));
    this.#hoja.addEventListener("dragleave", (evento) => {
      if (!this.#hoja.contains(evento.relatedTarget)) this.#limpiarMarcas();
    });
    this.#hoja.addEventListener("drop", (evento) => {
      if (this.#soltar(evento.target, evento.clientY)) evento.preventDefault();
    });
    this.#conectarToques();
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

    // Soltar un producto o una categoría sobre otra pestaña lo pasa a esa pestaña.
    this.#pestanias.addEventListener("dragover", (evento) => {
      const boton = this.#pestaniaDestino(evento.target);
      if (!boton) return;
      evento.preventDefault();
      evento.dataTransfer.dropEffect = "move";
      this.#marcar(boton, "destino");
    });
    this.#pestanias.addEventListener("dragleave", (evento) => {
      const boton = evento.target.closest?.(".pestania");
      if (boton && !boton.contains(evento.relatedTarget)) boton.classList.remove("destino");
    });
    this.#pestanias.addEventListener("drop", (evento) => {
      if (this.#soltar(evento.target, evento.clientY)) evento.preventDefault();
    });
  }

  #conectarDetallesDePrecio() {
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

  // --- Arrastrar ------------------------------------------------------------------------
  //
  // Productos: a otra categoría o a otra pestaña; en el orden libre, también a
  // un lugar exacto (una raya muestra dónde va a quedar). Categorías (de su
  // título): a otra pestaña, con todos sus productos; en el orden libre,
  // también a otro lugar de la pestaña.

  get #libre() {
    return !ordenAlfabetico(this.#datos);
  }

  /** El producto o la categoría (de su título) que se puede arrastrar desde `objetivo`. */
  #arrastrableEn(objetivo) {
    const titulo = objetivo?.closest?.(".titulo-categoria");
    if (titulo) {
      const seccion = titulo.closest(".categoria");
      return { tipo: "categoria", id: seccion.dataset.categoria, elemento: seccion, texto: $("h2", seccion).textContent };
    }
    const fila = objetivo?.closest?.(".producto");
    if (!fila) return null;
    const { id } = fila.dataset;
    const origen = fila.closest(".categoria")?.dataset.categoria;
    return { tipo: "producto", id, origen, elemento: fila, texto: $(".principal", fila).textContent };
  }

  /** Empieza un arrastre (con el mouse o con el dedo). */
  #empezar({ tipo, id, origen, elemento }) {
    this.#arrastrado = { tipo, id, origen };
    this.#punteroY = null;
    this.#cuadro = requestAnimationFrame(this.#deslizar);
    requestAnimationFrame(() => elemento.classList.add("arrastrando"));
  }

  #alEmpezarArrastre(evento) {
    // Con el dedo arrastra Changuito (ver más abajo), no el navegador.
    if (this.#toque) {
      evento.preventDefault();
      return;
    }
    const arrastrable = this.#arrastrableEn(evento.target);
    if (!arrastrable) return;
    this.#empezar(arrastrable);
    document.addEventListener("dragover", this.#seguirPuntero);
    evento.dataTransfer.effectAllowed = "move";
    evento.dataTransfer.setData(TIPO_ARRASTRE, `${arrastrable.tipo}:${arrastrable.id}`);
    evento.dataTransfer.setData("text/plain", arrastrable.texto);
  }

  #alTerminarArrastre() {
    this.#arrastrado = null;
    document.removeEventListener("dragover", this.#seguirPuntero);
    cancelAnimationFrame(this.#cuadro);
    this.#limpiarMarcas();
    for (const elemento of $$(".arrastrando")) elemento.classList.remove("arrastrando");
  }

  #limpiarMarcas() {
    for (const elemento of $$(".destino, .insertar-antes, .insertar-despues")) {
      elemento.classList.remove("destino", "insertar-antes", "insertar-despues");
    }
  }

  #marcar(elemento, clase) {
    if (elemento.classList.contains(clase)) return;
    this.#limpiarMarcas();
    elemento.classList.add(clase);
  }

  // Se escucha en todo el documento: el puntero puede estar sobre el encabezado.
  #seguirPuntero = (evento) => {
    if (evento.clientY > 0) this.#punteroY = evento.clientY;
    this.#ultimoMovimiento = performance.now();
  };

  /**
   * Mientras se arrastra, desliza la página si el puntero está cerca de un
   * borde: abajo, o justo debajo de la barra fija (sobre la barra no, para
   * poder soltar en una pestaña).
   */
  #deslizar = () => {
    if (!this.#arrastrado) return;
    const y = this.#punteroY;
    const conElDedo = Boolean(this.#toque?.arrastrando);
    // Con el mouse, sin noticias del puntero (salió de la ventana) no se desliza.
    // El dedo, en cambio, puede quedarse quieto cerca del borde.
    if (y !== null && (conElDedo || performance.now() - this.#ultimoMovimiento < 400)) {
      const arriba = $(".encabezado-lista").getBoundingClientRect().bottom;
      const abajo = window.innerHeight;
      let paso = 0;
      if (y >= arriba && y < arriba + BORDE_DESLIZAR) paso = -(arriba + BORDE_DESLIZAR - y);
      else if (y > abajo - BORDE_DESLIZAR) paso = y - (abajo - BORDE_DESLIZAR);
      if (paso) {
        const fuerza = Math.min(Math.abs(paso) / BORDE_DESLIZAR, 1);
        window.scrollBy(0, Math.sign(paso) * Math.max(3, fuerza * VELOCIDAD_MAXIMA));
        // La lista se movió debajo del dedo: se marca dónde caería ahora.
        if (conElDedo) this.#seguirArrastre(document.elementFromPoint(this.#toque.x, y), y);
      }
    }
    this.#cuadro = requestAnimationFrame(this.#deslizar);
  };

  /** La pestaña (otra que la actual) sobre la que está `objetivo`, o null. */
  #pestaniaDestino(objetivo) {
    const boton = objetivo?.closest?.(".pestania");
    return boton && this.#arrastrado && boton.dataset.pestania !== this.#pestania ? boton : null;
  }

  /**
   * Adónde iría lo arrastrado si se suelta sobre `objetivo` a la altura `y`:
   * { categoria, antesDe, marca, clase } o null. `marca` es el elemento que se
   * resalta (con `clase`).
   */
  #destinoEn(objetivo, y) {
    const seccion = objetivo?.closest?.(".categoria");
    if (!seccion || !this.#arrastrado) return null;
    const { tipo, id } = this.#arrastrado;
    const abajo = (elemento) => {
      const caja = elemento.getBoundingClientRect();
      return y > caja.top + caja.height / 2;
    };
    if (tipo === "categoria") {
      if (!this.#libre || seccion.dataset.categoria === id) return null;
      const despues = abajo(seccion);
      const siguiente = despues ? siguienteVisible(seccion, ".categoria", (s) => s.dataset.categoria === id) : seccion;
      return {
        categoria: null,
        antesDe: siguiente?.dataset.categoria ?? null,
        marca: seccion,
        clase: despues ? "insertar-despues" : "insertar-antes",
      };
    }
    const categoria = seccion.dataset.categoria;
    if (!this.#libre) {
      // En orden alfabético solo importa la categoría (la suya no es un destino).
      if (categoria === this.#arrastrado.origen) return null;
      return { categoria, antesDe: null, marca: seccion, clase: "destino" };
    }
    const fila = objetivo.closest(".producto");
    if (fila?.dataset.id === id) return null; // Sobre sí mismo: no se mueve.
    if (fila) {
      const despues = abajo(fila);
      const siguiente = despues ? siguienteVisible(fila, ".producto", (f) => f.dataset.id === id) : fila;
      return {
        categoria,
        antesDe: siguiente?.dataset.id ?? null,
        marca: fila,
        clase: despues ? "insertar-despues" : "insertar-antes",
      };
    }
    // Sobre el título: al principio de la categoría; en otro lugar, al final.
    const primera = seccion.querySelector(".producto:not([hidden])");
    const alPrincipio = objetivo.closest(".titulo-categoria") && primera?.dataset.id !== id;
    return {
      categoria,
      antesDe: alPrincipio ? primera?.dataset.id ?? null : null,
      marca: seccion,
      clase: "destino",
    };
  }

  /** Marca dónde caería lo arrastrado; devuelve true si ahí se puede soltar. */
  #seguirArrastre(objetivo, y) {
    const boton = this.#pestaniaDestino(objetivo);
    if (boton) {
      this.#marcar(boton, "destino");
      return true;
    }
    const destino = this.#destinoEn(objetivo, y);
    if (destino) this.#marcar(destino.marca, destino.clase);
    else this.#limpiarMarcas();
    return Boolean(destino);
  }

  /** Suelta lo arrastrado sobre `objetivo`. Devuelve true si se movió algo. */
  #soltar(objetivo, y) {
    const boton = this.#pestaniaDestino(objetivo);
    const destino = boton ? null : this.#destinoEn(objetivo, y);
    const arrastrado = this.#arrastrado;
    this.#alTerminarArrastre();
    if (!arrastrado || (!boton && !destino)) return false;
    if (boton) {
      const pestania = boton.dataset.pestania;
      if (arrastrado.tipo === "categoria") this.#al.moverCategoria(arrastrado.id, pestania, null);
      else this.#al.moverAPestania(arrastrado.id, pestania);
    } else if (arrastrado.tipo === "categoria") {
      this.#al.moverCategoria(arrastrado.id, this.#pestania, destino.antesDe);
    } else {
      this.#al.mover(arrastrado.id, destino.categoria, destino.antesDe);
    }
    return true;
  }

  #alArrastrarEncima(evento) {
    if (!this.#seguirArrastre(evento.target, evento.clientY)) return;
    evento.preventDefault();
    evento.dataTransfer.dropEffect = "move";
  }

  // --- Con el dedo: mantener apretado el producto (o el título) y arrastrar --------

  #conectarToques() {
    // Los eventos de un toque van siempre a donde empezó (aunque el dedo pase
    // a las pestañas), así que alcanza con escuchar en la hoja.
    this.#hoja.addEventListener("touchstart", (evento) => this.#alTocar(evento), { passive: true });
    // No pasivo: mientras se arrastra, el dedo no tiene que desplazar la página.
    this.#hoja.addEventListener("touchmove", (evento) => this.#alMoverDedo(evento), { passive: false });
    this.#hoja.addEventListener("touchend", (evento) => this.#alLevantarDedo(evento));
    this.#hoja.addEventListener("touchcancel", () => this.#cancelarToque());
    // Mantener apretado no abre el menú del navegador.
    this.#hoja.addEventListener("contextmenu", (evento) => {
      if (this.#toque) evento.preventDefault();
    });
  }

  #alTocar(evento) {
    this.#cancelarToque();
    // Sobre el nombre del producto o el título de la categoría (no en los botones).
    const sobre = evento.target.closest?.(".tilde, .titulo-categoria");
    const arrastrable = sobre && evento.touches.length === 1 ? this.#arrastrableEn(sobre) : null;
    if (!arrastrable) return;
    const [dedo] = evento.touches;
    this.#toque = {
      ...arrastrable,
      x: dedo.clientX,
      y: dedo.clientY,
      arrastrando: false,
      espera: setTimeout(() => this.#empezarConElDedo(), ESPERA_TOQUE),
    };
  }

  #empezarConElDedo() {
    const toque = this.#toque;
    if (!toque) return;
    toque.arrastrando = true;
    this.#empezar(toque);
    this.#punteroY = toque.y;
    this.#ultimoMovimiento = performance.now();
    navigator.vibrate?.(15);
    // Un cartelito con el nombre acompaña al dedo.
    toque.fantasma = crear("div", { clase: "fantasma-arrastre", texto: toque.texto });
    document.body.append(toque.fantasma);
    this.#moverFantasma(toque.x, toque.y);
  }

  #moverFantasma(x, y) {
    this.#toque?.fantasma?.style.setProperty("translate", `${x + 12}px ${y - 36}px`);
  }

  #alMoverDedo(evento) {
    const toque = this.#toque;
    if (!toque) return;
    const [dedo] = evento.touches;
    if (!toque.arrastrando) {
      // Se movió antes de tiempo: está desplazando la página, no arrastrando.
      if (Math.hypot(dedo.clientX - toque.x, dedo.clientY - toque.y) > TOLERANCIA_TOQUE) this.#cancelarToque();
      return;
    }
    evento.preventDefault();
    toque.x = dedo.clientX;
    toque.y = dedo.clientY;
    this.#punteroY = dedo.clientY;
    this.#ultimoMovimiento = performance.now();
    this.#moverFantasma(toque.x, toque.y);
    this.#seguirArrastre(document.elementFromPoint(toque.x, toque.y), toque.y);
  }

  #alLevantarDedo(evento) {
    const toque = this.#toque;
    if (!toque?.arrastrando) {
      this.#cancelarToque();
      return;
    }
    evento.preventDefault(); // Que no cuente como un toque (marcar el producto o abrir la categoría).
    this.#soltar(document.elementFromPoint(toque.x, toque.y), toque.y);
    this.#cancelarToque();
  }

  #cancelarToque() {
    const toque = this.#toque;
    if (!toque) return;
    clearTimeout(toque.espera);
    toque.fantasma?.remove();
    this.#toque = null;
    if (toque.arrastrando) this.#alTerminarArrastre();
  }
}

/**
 * "Falta 1", "Faltan 3, de los cuales 1 es urgente", "Faltan 2 y los dos son
 * urgentes"... como [texto, clase] (las clases resaltan los números).
 */
export function textoDeFaltantes(faltan, urgentes) {
  if (!faltan) return [];
  const cuantos = [faltan === 1 ? "Falta 1" : `Faltan ${faltan}`, "resumen-faltan"];
  if (!urgentes) return [cuantos];
  if (faltan === 1) return [cuantos, [", que es ", ""], ["urgente", "resumen-urgentes"]];
  if (urgentes === faltan) {
    return [cuantos, [" y ", ""], [faltan === 2 ? "los dos son urgentes" : "todos son urgentes", "resumen-urgentes"]];
  }
  return [
    cuantos,
    [", de los cuales ", ""],
    [urgentes === 1 ? "1 es urgente" : `${urgentes} son urgentes`, "resumen-urgentes"],
  ];
}

/** El siguiente hermano que coincide con `selector`, está a la vista y no es el que se arrastra. */
function siguienteVisible(elemento, selector, esElArrastrado) {
  let otro = elemento.nextElementSibling;
  while (otro && (!otro.matches(selector) || otro.hidden || esElArrastrado(otro))) {
    otro = otro.nextElementSibling;
  }
  return otro;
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

/**
 * Celda de precio: solo el precio de una unidad (con link a la tienda). Las
 * rebajas, promociones y avisos se ven al pasar el mouse por el precio o con
 * el ícono que aparece al lado cuando hay alguno.
 */
function pintarPrecio(celda, { link, resumen, tienda, masBarata: esMasBarata, otraTienda, id, conDescuento }) {
  celda.replaceChildren();
  celda.removeAttribute("title");
  celda.classList.remove("mas-barato", "precio-viejo", "abierto", "con-descuento");
  if (!link) return;

  const nombreTienda = NOMBRE_TIENDA[tienda];
  if (!resumen) {
    celda.append(crear("span", { clase: "sin-precio", texto: "sin precio" }));
    celda.title = `${nombreTienda}: todavía no se consultó. Tocá «Actualizar precios».`;
    return;
  }
  const disponible = resumen.disponible;
  // Con "Precios con descuento", se muestra el de la mejor promo (y cuál es, abajo).
  const promoElegida = conDescuento ? resumen.conDescuento?.promo ?? null : null;
  const precio = promoElegida ? resumen.conDescuento.precio : resumen.precio;
  const monto = crear("a", {
    clase: "monto",
    // El precio con promo es un cálculo: sin centavos, como en el detalle.
    texto: disponible ? (promoElegida ? formatearPrecioRedondo(precio) : formatearPrecio(precio)) : "sin stock",
    atributos: { href: link, target: "_blank", rel: "noopener noreferrer" },
  });

  // Detalle: [texto, clase] por línea.
  const lineas = [];
  let hayAlgo = false;
  if (promoElegida) {
    celda.classList.add("con-descuento");
    lineas.push([`Sin promos: ${formatearPrecio(resumen.precio)}`, "dp-nota"]);
  }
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
    const porUnidad = formatearPrecioRedondo(promo.porUnidad);
    const maximo = promo.maximo ? ` (máximo ${promo.maximo} u)` : "";
    if (promo.condicion) {
      lineas.push([`${promo.etiqueta.replace(/ off$/, "")} ${promo.condicion}: ${porUnidad}${maximo}`, "dp-condicion"]);
      if (promo.detalle) lineas.push([promo.detalle, "dp-nota"]);
    } else {
      lineas.push([
        promo.minimo > 1
          ? `${promo.etiqueta}: llevando ${promo.minimo}, sale ${porUnidad} c/u${maximo}`
          : `${promo.etiqueta}: ${porUnidad}${maximo}`,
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
  if (esMasBarata) {
    celda.classList.add("mas-barato");
    lineas.push([`Más barato que en ${NOMBRE_TIENDA[otraTienda]}`, ""]);
  }
  const fecha = resumen.consultado ? `, consultado ${formatearFecha(resumen.consultado)}` : "";
  lineas.unshift([`${nombreTienda}${fecha}`, "dp-titulo"]);

  const detalleDePrecio = crear("span", { clase: "detalle-precio", atributos: { role: "tooltip", id } });
  for (const [texto, clase] of lineas) detalleDePrecio.append(crear("span", { clase, texto }));
  monto.setAttribute("aria-describedby", id);

  const fila = crear("span", { clase: "monto-fila" });
  fila.append(monto);
  if (hayAlgo) {
    const ver = crear("button", {
      clase: "ver-precio",
      atributos: {
        type: "button",
        "aria-expanded": "false",
        "aria-describedby": id,
        "aria-label": resumen.error ? `Ver aviso del precio de ${nombreTienda}` : `Ver descuentos de ${nombreTienda}`,
      },
    });
    ver.append(icono(resumen.error ? "i-aviso" : "i-etiqueta"));
    fila.append(ver);
  }
  celda.append(fila);
  if (promoElegida) celda.append(crear("span", { clase: "promo-elegida", texto: nombreCortoDePromo(promoElegida) }));
  celda.append(detalleDePrecio);
}


function icono(simbolo) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "icono");
  svg.setAttribute("aria-hidden", "true");
  const uso = document.createElementNS("http://www.w3.org/2000/svg", "use");
  uso.setAttribute("href", `#${simbolo}`);
  svg.append(uso);
  return svg;
}
