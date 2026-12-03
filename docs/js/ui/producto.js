// Diálogo para agregar o editar un producto, con "Traer datos" desde la tienda.

import { NOMBRE_TIENDA, normalizarEnlace } from "../enlaces.js";
import { armarProducto, nuevoId, sugerirNombre } from "../modelo.js";
import { resumir } from "../precios.js";
import { compararTextos, formatearCantidad, formatearPrecio } from "../texto.js";
import { $, confirmar, crear, mostrarError, prepararDialogo } from "./dom.js";

// Datos de la tienda que se reutilizan sin volver a consultar.
const VIGENCIA_DATOS = 6 * 60 * 60 * 1000;
const AYUDA_INICIAL =
  "Pegá el link del producto y tocá «Traer datos»: completa la marca, el tamaño y el precio.";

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

  /** `al` tiene guardar(producto, esNuevo) y eliminar(producto). */
  constructor({ lista, precios, lector, al }) {
    this.#lista = lista;
    this.#precios = precios;
    this.#lector = lector;
    this.#al = al;
    prepararDialogo(this.#dialogo);
    this.#form.addEventListener("submit", (evento) => {
      evento.preventDefault();
      this.#guardar();
    });
    $("#traer-datos").addEventListener("click", () => this.#traerDatos());
    $("#eliminar-producto").addEventListener("click", () => this.#eliminar());
    for (const nombre of ["carrefour", "dia"]) {
      this.#campo(nombre).addEventListener("change", () => this.#normalizarLink(nombre));
    }
  }

  get abierto() {
    return this.#dialogo.open;
  }

  /** Abre el diálogo: con `id` para editar; si no, para agregar. */
  abrir({ id = null, categoria = null, nombre = "" } = {}) {
    const datos = this.#lista.datos;
    const producto = id ? datos.productos.find((p) => p.id === id) : null;
    if (id && !producto) return;
    this.#id = producto?.id ?? null;
    this.#apertura += 1;
    this.#form.reset();
    mostrarError(this.#form, "");
    this.#ayuda(AYUDA_INICIAL);

    const select = this.#campo("categoria");
    select.replaceChildren(
      ...[...datos.categorias]
        .sort((a, b) => compararTextos(a.nombre, b.nombre))
        .map((c) => crear("option", { texto: c.nombre, atributos: { value: c.id } })),
    );

    const valores = producto ?? {
      nombre,
      marca: "",
      cantidad: null,
      unidad: null,
      categoria: categoria ?? "",
      estado: "falta",
      carrefour: "",
      dia: "",
    };
    this.#campo("nombre").value = valores.nombre;
    this.#campo("marca").value = valores.marca;
    this.#campo("cantidad").value = valores.cantidad ? formatearCantidad(valores.cantidad) : "";
    this.#campo("unidad").value = valores.unidad ?? "";
    if (valores.categoria) select.value = valores.categoria;
    this.#campo("estado").value = valores.estado;
    this.#campo("carrefour").value = valores.carrefour;
    this.#campo("dia").value = valores.dia;

    $("#titulo-producto").textContent = producto ? "Editar producto" : "Agregar producto";
    $('button[type="submit"]', this.#form).textContent = producto ? "Guardar cambios" : "Agregar producto";
    $("#eliminar-producto").hidden = !producto;
    this.#mostrarPreciosGuardados();
    this.#dialogo.showModal();
    this.#campo(producto ? "nombre" : "carrefour").focus();
  }

  #guardar() {
    let producto;
    try {
      producto = armarProducto(this.#leerCampos(), this.#lista.datos, this.#id ?? nuevoId("p"));
    } catch (error) {
      mostrarError(this.#form, error.message);
      return;
    }
    const esNuevo = this.#id === null;
    this.#dialogo.close();
    this.#al.guardar(producto, esNuevo);
  }

  async #eliminar() {
    const producto = this.#lista.datos.productos.find((p) => p.id === this.#id);
    if (!producto) return;
    if (await confirmar(`¿Eliminar «${producto.nombre}» de la lista?`)) {
      this.#dialogo.close();
      this.#al.eliminar(producto);
    }
  }

  #leerCampos() {
    const campos = {};
    for (const nombre of ["nombre", "marca", "cantidad", "unidad", "categoria", "estado", "carrefour", "dia"]) {
      campos[nombre] = this.#campo(nombre).value;
    }
    return campos;
  }

  #normalizarLink(nombre) {
    const campo = this.#campo(nombre);
    try {
      campo.value = normalizarEnlace(campo.value, nombre);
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
    const partes = [];
    for (const tienda of ["carrefour", "dia"]) {
      const resumen = resumir(this.#precios.entrada(this.#campo(tienda).value));
      if (resumen?.disponible) partes.push(`${NOMBRE_TIENDA[tienda]}: ${formatearPrecio(resumen.precio)}`);
    }
    if (partes.length) this.#ayuda(`Último precio: ${partes.join(" · ")}.`);
  }

  async #traerDatos() {
    const links = ["carrefour", "dia"].map((tienda) => this.#normalizarLink(tienda));
    if (links.includes(null)) return;
    const pedidos = links.filter(Boolean);
    if (!pedidos.length) {
      mostrarError(this.#form, "Pegá primero el link del producto en Carrefour (o en Día).");
      this.#campo("carrefour").focus();
      return;
    }
    const apertura = this.#apertura;
    const boton = $("#traer-datos");
    boton.disabled = true;
    const inicio = Date.now();
    const contar = () => {
      const segundos = Math.round((Date.now() - inicio) / 1000);
      this.#ayuda(`Consultando la tienda… ${segundos} s (tarda alrededor de medio minuto).`);
    };
    contar();
    const reloj = setInterval(contar, 1000);
    try {
      const entradas = await Promise.all(pedidos.map((link) => this.#entradaDe(link)));
      if (apertura !== this.#apertura || !this.#dialogo.open) return;
      this.#completar(entradas.find((entrada) => entrada && !entrada.error) ?? entradas[0]);
    } catch (error) {
      if (apertura === this.#apertura) {
        this.#ayuda(AYUDA_INICIAL);
        mostrarError(this.#form, `No se pudieron traer los datos: ${error.message}`);
      }
    } finally {
      clearInterval(reloj);
      boton.disabled = false;
    }
  }

  async #entradaDe(link) {
    const guardada = this.#precios.entrada(link);
    const reciente = guardada && !guardada.error &&
      Date.now() - Date.parse(guardada.consultado) < VIGENCIA_DATOS;
    return reciente ? guardada : this.#lector.traer(link);
  }

  #completar(entrada) {
    if (!entrada || entrada.error) {
      this.#ayuda(AYUDA_INICIAL);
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
      this.#campo("cantidad").value = formatearCantidad(entrada.cantidad);
      this.#campo("unidad").value = entrada.unidad;
      completados.push("el tamaño");
    }
    const resumen = resumir(entrada);
    const precio = resumen.disponible ? formatearPrecio(resumen.precio) : "sin stock";
    const promos = resumen.promos.filter((p) => !p.aplicada && !p.conTarjeta).map((p) => p.etiqueta);
    const textoPromos = promos.length ? ` (${promos.join(", ")})` : "";
    const textoCompletados = completados.length
      ? `Se completó ${completados.join(", ").replace(/, ([^,]*)$/, " y $1")}. `
      : "";
    mostrarError(this.#form, "");
    this.#ayuda(`${textoCompletados}Precio en ${NOMBRE_TIENDA[entrada.tienda]}: ${precio}${textoPromos}.`, true);
  }
}
