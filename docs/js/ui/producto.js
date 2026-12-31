// Diálogo para agregar o editar un producto: comercio (pestaña), categoría
// (o una nueva), link de la tienda con "Traer datos", nombre, marca, tamaño
// y estado.

import { NOMBRE_TIENDA, normalizarEnlace, TIENDAS } from "../enlaces.js";
import {
  armarCategoria,
  armarProducto,
  categoriasDePestania,
  comparaConDia,
  nuevoId,
  pestaniaDeProducto,
  productosDePestania,
  sugerirCategoria,
  sugerirNombre,
} from "../modelo.js";
import { resumir } from "../precios.js";
import { enumerar, ErrorDeValidacion, escribirCantidad, formatearPrecio } from "../texto.js";
import { abrirDialogo, confirmar, mostrarError, prepararDialogo } from "./dialogos.js";
import { $, crear } from "./dom.js";

// Datos de la tienda que se reutilizan sin volver a consultar.
const VIGENCIA_DATOS = 6 * 60 * 60 * 1000;
const CATEGORIA_NUEVA = "__nueva__";
const DE_GOLPE = 10; // Letras que nadie escribe juntas: las puso el portapapeles del teclado.
const FASES = {
  "": "Consultando la tienda",
  "en cola": "Arrancando la consulta",
  consultando: "Consultando la tienda",
  guardando: "Guardando los datos",
};
const DOMINIO = Object.fromEntries(Object.entries(TIENDAS).map(([dominio, tienda]) => [tienda, dominio]));

export class DialogoProducto {
  #dialogo = $("#dialogo-producto");
  #form = $("#dialogo-producto form");
  #campo = (nombre) => this.#form.elements.namedItem(nombre);
  #al;
  #lista;
  #precios;
  #lector;
  #id = null;
  #apertura = 0;
  #alAbrir = ""; // Lo que decían los campos, para saber si se escribió algo.

  /**
   * `lista()` es la que se está viendo. `al` tiene
   * guardar(producto, { esNuevo, categoriaNueva }) y eliminar(producto).
   * `categoriaNueva` es la categoría a crear antes de guardar el producto (o null).
   */
  constructor({ lista, precios, lector, al }) {
    this.#lista = lista;
    this.#precios = precios;
    this.#lector = lector;
    this.#al = al;
    prepararDialogo(this.#dialogo, { antesDeCerrar: () => this.#sePuedeCerrar() });
    this.#form.addEventListener("submit", (evento) => {
      evento.preventDefault();
      this.#guardar();
    });
    $("#traer-datos").addEventListener("click", () => this.#traerDatos());
    $("#buscar-dia").addEventListener("click", () => this.#buscarEnDia());
    $("#eliminar-producto").addEventListener("click", () => this.#eliminar());
    this.#campo("pestania").addEventListener("change", () => this.#alCambiarPestania());
    this.#campo("categoria").addEventListener("change", () => this.#mostrarCategoriaNueva());
    for (const nombre of ["link", "dia"]) this.#conectarLink(nombre);
  }

  /** Al pegar un link, o con Enter, se traen los datos sin tocar el botón. */
  #conectarLink(nombre) {
    const campo = this.#campo(nombre);
    campo.addEventListener("change", () => this.#normalizarLink(nombre));
    campo.addEventListener("input", ({ inputType = "", data }) => {
      const pegado = inputType.startsWith("insertFrom") || data?.length > DE_GOLPE;
      if (pegado && this.#normalizarLink(nombre)) this.#traerDatos();
    });
    campo.addEventListener("keydown", (evento) => {
      if (evento.key !== "Enter" || !campo.value.trim()) return;
      evento.preventDefault(); // Que no guarde el producto todavía.
      this.#traerDatos();
    });
  }

  get abierto() {
    return this.#dialogo.open;
  }

  /** Con algo escrito sin guardar, pregunta. */
  #sePuedeCerrar() {
    if (this.#escrito() === this.#alAbrir) return true;
    return confirmar("¿Cerrar sin guardar lo que escribiste?", "Cerrar sin guardar");
  }

  #escrito() {
    return JSON.stringify(this.#leerCampos());
  }

  /**
   * Abre el diálogo: con `id` para editar; si no, para agregar en
   * `pestania` (y en `categoria`, si se indica).
   */
  abrir({ id = null, pestania = null, categoria = null, nombre = "" } = {}) {
    const datos = this.#lista().datos;
    const producto = id ? datos.productos.find((p) => p.id === id) : null;
    if (id && !producto) return;
    this.#id = producto?.id ?? null;
    this.#apertura += 1;
    this.#form.reset();
    mostrarError(this.#form, "");

    const valores = producto ?? {
      nombre,
      marca: "",
      cantidad: null,
      unidad: null,
      categoria: categoria ?? "",
      estado: "falta",
      link: "",
      dia: "",
    };
    const idPestania =
      (producto && pestaniaDeProducto(datos, producto)?.id) ??
      datos.categorias.find((c) => c.id === categoria)?.pestania ??
      pestania ??
      datos.pestanias[0].id;

    const selectPestania = this.#campo("pestania");
    selectPestania.replaceChildren(
      ...datos.pestanias.map((p) => crear("option", { texto: p.nombre, atributos: { value: p.id } })),
    );
    selectPestania.value = idPestania;
    $("#campo-pestania").hidden = datos.pestanias.length < 2;
    this.#llenarCategorias(valores.categoria);

    this.#campo("nombre").value = valores.nombre;
    this.#campo("marca").value = valores.marca;
    this.#campo("cantidad").value = valores.cantidad ? escribirCantidad(valores.cantidad) : "";
    this.#campo("unidad").value = valores.unidad ?? "";
    this.#campo("estado").value = valores.estado;
    this.#campo("link").value = valores.link;
    this.#campo("dia").value = valores.dia;
    this.#mostrarTienda();

    $("#titulo-producto").textContent = producto ? "Editar producto" : "Agregar producto";
    $('button[type="submit"]', this.#form).textContent = producto ? "Guardar cambios" : "Agregar producto";
    $("#eliminar-producto").hidden = !producto;
    this.#alAbrir = this.#escrito();
    abrirDialogo(this.#dialogo);
    const primerCampo = producto || !this.#pestania()?.tienda ? "nombre" : "link";
    this.#campo(nombre && !producto ? "marca" : primerCampo).focus();
  }

  #pestania() {
    return this.#lista().datos.pestanias.find((p) => p.id === this.#campo("pestania").value) ?? null;
  }

  /** Categorías de la pestaña elegida, más la opción de crear una. Sin `elegida`, hay que elegir. */
  #llenarCategorias(elegida = "") {
    const idPestania = this.#campo("pestania").value;
    const categorias = categoriasDePestania(this.#lista().datos, idPestania);
    const select = this.#campo("categoria");
    const ninguna = crear("option", { texto: "Elegí una…", atributos: { value: "", disabled: "", hidden: "" } });
    select.replaceChildren(
      ...(categorias.length ? [ninguna] : []),
      ...categorias.map((c) => crear("option", { texto: c.nombre, atributos: { value: c.id } })),
      crear("option", { texto: "Nueva categoría…", atributos: { value: CATEGORIA_NUEVA } }),
    );
    const sinElegir = categorias.length ? "" : CATEGORIA_NUEVA;
    select.value = categorias.some((c) => c.id === elegida) ? elegida : sinElegir;
    this.#mostrarCategoriaNueva();
  }

  #mostrarCategoriaNueva() {
    $("#campo-categoria-nueva").hidden = this.#campo("categoria").value !== CATEGORIA_NUEVA;
  }

  /** Muestra el link de la tienda de la pestaña (y el de Día, solo en Carrefour). */
  #mostrarTienda() {
    const pestania = this.#pestania();
    const tienda = pestania?.tienda;
    $("#tiendas").hidden = !tienda;
    if (!tienda) return;
    $("#etiqueta-link").textContent = `Link de ${NOMBRE_TIENDA[tienda]}`;
    this.#campo("link").placeholder = `https://${DOMINIO[tienda]}/…/p`;
    $("#campo-dia").hidden = !comparaConDia(pestania);
    this.#ayuda(
      `Pegá el link del producto en ${NOMBRE_TIENDA[tienda]}: se completan solos el nombre, la marca, ` +
        "el tamaño, el precio y, si se puede, la categoría.",
    );
    this.#mostrarPreciosGuardados();
  }

  /**
   * Al pasar el producto a otra pestaña, va a la categoría del mismo nombre (si
   * hay) y los links de otra tienda ya no sirven.
   */
  #alCambiarPestania() {
    const antes = this.#campo("categoria").selectedOptions[0]?.textContent;
    const enLaNueva = categoriasDePestania(this.#lista().datos, this.#campo("pestania").value);
    this.#llenarCategorias(enLaNueva.find((c) => c.nombre === antes)?.id);
    const pestania = this.#pestania();
    let quitados = 0;
    for (const campo of ["link", "dia"]) {
      const tienda = campo === "dia" ? "dia" : pestania?.tienda;
      const sirve = campo === "dia" ? comparaConDia(pestania) : Boolean(tienda);
      const valor = this.#campo(campo).value.trim();
      if (!valor) continue;
      try {
        if (!sirve) throw new Error("No corresponde.");
        normalizarEnlace(valor, tienda);
      } catch {
        this.#campo(campo).value = "";
        quitados += 1;
      }
    }
    this.#mostrarTienda();
    if (quitados) {
      const cuales = quitados === 1 ? "Se quitó un link que no corresponde" : "Se quitaron los links que no corresponden";
      this.#ayuda(`${cuales} a ${pestania.nombre}.`);
    }
  }

  #guardar() {
    const datos = this.#lista().datos;
    const campos = this.#leerCampos();
    let categoriaNueva = null;
    let producto;
    try {
      if (!campos.categoria) {
        this.#campo("categoria").focus();
        throw new ErrorDeValidacion("Elegí la categoría.");
      }
      if (campos.categoria === CATEGORIA_NUEVA) {
        categoriaNueva = armarCategoria(campos.categoriaNueva, datos, campos.pestania);
        campos.categoria = categoriaNueva.id;
      }
      // Se valida como si la categoría nueva ya existiera.
      const conCategoria = categoriaNueva
        ? { ...datos, categorias: [...datos.categorias, categoriaNueva] }
        : datos;
      producto = armarProducto(campos, conCategoria, this.#id ?? nuevoId("p"));
    } catch (error) {
      mostrarError(this.#form, error.message);
      return;
    }
    const esNuevo = this.#id === null;
    this.#dialogo.close();
    this.#al.guardar(producto, { esNuevo, categoriaNueva });
  }

  async #eliminar() {
    const producto = this.#lista().datos.productos.find((p) => p.id === this.#id);
    if (!producto) return;
    if (await confirmar(`¿Eliminar «${producto.nombre}» de la lista?`)) {
      this.#dialogo.close();
      this.#al.eliminar(producto);
    }
  }

  #leerCampos() {
    const nombres = ["nombre", "marca", "cantidad", "unidad", "pestania", "categoria", "categoriaNueva", "estado", "link", "dia"];
    return Object.fromEntries(nombres.map((nombre) => [nombre, this.#campo(nombre).value]));
  }

  #normalizarLink(nombre) {
    const campo = this.#campo(nombre);
    const tienda = nombre === "dia" ? "dia" : this.#pestania()?.tienda;
    try {
      campo.value = tienda ? normalizarEnlace(campo.value, tienda) : "";
      campo.removeAttribute("aria-invalid");
      mostrarError(this.#form, "");
      return campo.value;
    } catch (error) {
      campo.setAttribute("aria-invalid", "true");
      mostrarError(this.#form, error.message);
      return null;
    }
  }

  #ayuda(texto, listo = false) {
    const ayuda = $("#ayuda-tiendas");
    ayuda.textContent = texto;
    ayuda.classList.toggle("listo", listo);
  }

  #mostrarPreciosGuardados() {
    const tienda = this.#pestania()?.tienda;
    const partes = [];
    for (const [campo, nombreTienda] of [["link", NOMBRE_TIENDA[tienda]], ["dia", NOMBRE_TIENDA.dia]]) {
      const resumen = this.#resumir(this.#precios.entrada(this.#campo(campo).value));
      if (resumen?.disponible) partes.push(`${nombreTienda}: ${formatearPrecio(resumen.precio)}`);
    }
    if (partes.length) this.#ayuda(`Último precio: ${partes.join(" · ")}.`);
  }

  async #traerDatos() {
    const links = [this.#normalizarLink("link"), $("#campo-dia").hidden ? "" : this.#normalizarLink("dia")];
    if (links.includes(null)) return;
    const pedidos = links.filter(Boolean);
    if (!pedidos.length) {
      this.#pedirLink();
      return;
    }
    const entradas = await this.#consultar(pedidos);
    if (this.#campo("link").value.trim() !== links[0]) return; // Mientras tanto se pegó otro.
    if (entradas) this.#completar(entradas.find((entrada) => entrada && !entrada.error) ?? entradas[0]);
  }

  /** Busca en Día el mismo producto (mismo código de barras) que el link de Carrefour. */
  async #buscarEnDia() {
    const link = this.#normalizarLink("link");
    if (link === null) return;
    if (!link) {
      this.#pedirLink();
      return;
    }
    const [entrada] = (await this.#consultar([link], { conDia: true })) ?? [];
    if (!entrada) return;
    if (entrada.equivalenteDia) {
      this.#campo("dia").value = entrada.equivalenteDia;
      mostrarError(this.#form, "");
      this.#ayuda("Listo: se encontró en Día el mismo producto (mismo código de barras).", true);
    } else {
      this.#ayuda(
        entrada.equivalenteDia === ""
          ? "Día no tiene este producto (con el mismo código de barras). Podés pegar el link a mano."
          : "No se pudo buscar en Día (Carrefour no publica el código de barras o Día no respondió). Podés pegar el link a mano.",
      );
    }
  }

  #pedirLink() {
    mostrarError(this.#form, `Pegá primero el link del producto en ${NOMBRE_TIENDA[this.#pestania().tienda]}.`);
    this.#campo("link").focus();
  }

  /**
   * Los datos de la tienda de esos links, contando en qué va la consulta. Los que
   * se consultaron hace poco no se vuelven a pedir (con `conDia`, si además ya se
   * buscaron en Día). Devuelve null si falló o si se cerró el diálogo.
   */
  async #consultar(links, { conDia = false } = {}) {
    const pedidos = links.filter((link) => !this.#esReciente(this.#precios.entrada(link), conDia));
    if (pedidos.length) {
      const apertura = this.#apertura;
      const botones = [$("#traer-datos"), $("#buscar-dia")];
      const inicio = Date.now();
      const contar = () => {
        const segundos = Math.round((Date.now() - inicio) / 1000);
        this.#ayuda(`${FASES[this.#lector.fase(pedidos)]}… ${segundos} s (suele tardar unos 10).`);
      };
      for (const boton of botones) boton.disabled = true;
      const reloj = setInterval(contar, 500);
      try {
        const consulta = this.#lector.traer(pedidos);
        contar();
        await consulta;
        if (apertura !== this.#apertura || !this.#dialogo.open) return null;
      } catch (error) {
        if (apertura === this.#apertura) {
          this.#mostrarTienda();
          mostrarError(this.#form, `No se pudieron traer los datos: ${error.message}`);
        }
        return null;
      } finally {
        clearInterval(reloj);
        for (const boton of botones) boton.disabled = false;
      }
    }
    return links.map((link) => this.#precios.entrada(link));
  }

  #esReciente(entrada, conDia) {
    if (!entrada || entrada.error || (conDia && entrada.equivalenteDia === null)) return false;
    return Date.now() - Date.parse(entrada.consultado) < VIGENCIA_DATOS;
  }

  /** La categoría de la pestaña donde están los productos del mismo rubro de la tienda. */
  #categoriaSugerida({ rubro, tienda }) {
    const productos = productosDePestania(this.#lista().datos, this.#campo("pestania").value);
    const conocidos = productos.flatMap(({ link, dia, categoria }) =>
      [link, dia].map((l) => this.#precios.entrada(l))
        .filter((entrada) => entrada?.rubro && entrada.tienda === tienda)
        .map((entrada) => ({ rubro: entrada.rubro, categoria })));
    return sugerirCategoria(rubro, conocidos);
  }

  /** Una entrada de precios, con las promos que la persona puede usar. */
  #resumir(entrada) {
    return resumir(entrada, { programas: this.#lista().datos.ajustes.programas });
  }

  #completar(entrada) {
    if (!entrada || entrada.error) {
      this.#mostrarTienda();
      mostrarError(
        this.#form,
        `No se pudo leer el producto${entrada?.error ? `: ${entrada.error}` : "."} Revisá el link.`,
      );
      return;
    }
    const completados = [];
    if (!this.#campo("nombre").value.trim()) {
      const nombre = sugerirNombre(entrada.nombre, entrada.marca);
      if (nombre) {
        this.#campo("nombre").value = nombre;
        completados.push("el nombre");
      }
    }
    if (!this.#campo("marca").value.trim() && entrada.marca) {
      this.#campo("marca").value = entrada.marca;
      completados.push("la marca");
    }
    if (!this.#campo("cantidad").value.trim() && entrada.cantidad && entrada.unidad) {
      this.#campo("cantidad").value = escribirCantidad(entrada.cantidad);
      this.#campo("unidad").value = entrada.unidad;
      completados.push("el tamaño");
    }
    if (entrada.equivalenteDia && !$("#campo-dia").hidden && !this.#campo("dia").value.trim()) {
      this.#campo("dia").value = entrada.equivalenteDia;
      completados.push("el link de Día");
    }
    if (!this.#campo("categoria").value) {
      const sugerida = this.#categoriaSugerida(entrada);
      this.#campo("categoria").value = sugerida;
      if (sugerida) completados.push("la categoría");
    }
    const resumen = this.#resumir(entrada);
    const precio = resumen.disponible ? formatearPrecio(resumen.precio) : "sin stock";
    const promos = resumen.promos.filter((p) => !p.aplicada && !p.condicion).map((p) => p.etiqueta);
    const textoPromos = promos.length ? ` (${promos.join(", ")})` : "";
    const textoCompletados = completados.length
      ? `Se completó ${enumerar(completados)}. `
      : "";
    mostrarError(this.#form, "");
    this.#ayuda(`${textoCompletados}Precio en ${NOMBRE_TIENDA[entrada.tienda]}: ${precio}${textoPromos}.`, true);
  }
}
