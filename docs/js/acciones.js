// Lo que hace la persona con su lista, con su aviso y su «Deshacer».
//
// Cada acción es una operación sobre la lista que se está viendo (ver
// modelo.js). «Deshacer» vale solo para la lista donde se hizo: dos listas
// copiadas tienen los mismos productos y se podría cambiar la equivocada.

import { descripcion, nuevoId, productosDePestania, siguienteCategoria, siguienteProducto } from "./modelo.js";
import { plural } from "./texto.js";
import { avisar } from "./ui/avisos.js";
import { confirmar } from "./ui/dialogos.js";

export class Acciones {
  #lista;
  #senalar;

  /** `lista()` es la que se está viendo; `senalar(id)` muestra un producto en la pantalla. */
  constructor({ lista, senalar }) {
    this.#lista = lista;
    this.#senalar = senalar;
  }

  get #datos() {
    return this.#lista().datos;
  }

  /** Aplica una operación. Devuelve sus efectos (ver Lista.hacer) o null si no se pudo (y avisa). */
  #hacer(operacion) {
    try {
      return this.#lista().hacer(operacion);
    } catch (error) {
      avisar(error.message);
      return null;
    }
  }

  #avisarConDeshacer(texto, deshacer) {
    const lista = this.#lista();
    avisar(texto, { accion: () => lista === this.#lista() && deshacer() });
  }

  // --- Un producto --------------------------------------------------------------------

  cambiarEstado(id, estado) {
    this.#hacer({ tipo: "estado", id, estado });
  }

  guardarProducto(producto, { esNuevo, categoriaNueva }) {
    if (categoriaNueva && !this.#hacer({ tipo: "categoria", categoria: categoriaNueva })) return;
    if (!this.#hacer({ tipo: "producto", producto })) return;
    this.#senalar(producto.id);
    avisar(esNuevo ? `Se agregó «${descripcion(producto)}».` : "Cambios guardados.");
  }

  eliminarProducto(producto) {
    if (!this.#hacer({ tipo: "borrarProducto", id: producto.id })) return;
    this.#avisarConDeshacer(`Se eliminó «${producto.nombre}».`, () => this.#reponer(producto));
  }

  /** Vuelve a poner un producto como estaba. */
  #reponer(producto) {
    if (this.#hacer({ tipo: "producto", producto })) this.#senalar(producto.id);
  }

  /** A otra categoría de la pestaña, o a otro lugar de la misma. */
  mover(id, categoria, antesDe = null) {
    const antes = this.#datos.productos.find((p) => p.id === id);
    const siguiente = siguienteProducto(this.#datos, id);
    if (!this.#hacer({ tipo: "mover", id, categoria, antesDe })) return;
    this.#senalar(id);
    if (antes.categoria === categoria) return; // Solo cambió de lugar en su categoría.
    const destino = this.#datos.categorias.find((c) => c.id === categoria);
    this.#avisarConDeshacer(`«${antes.nombre}» pasó a ${destino.nombre}.`, () => {
      if (this.#hacer({ tipo: "mover", id, categoria: antes.categoria, antesDe: siguiente })) this.#senalar(id);
    });
  }

  /** A otra pestaña, a la categoría del mismo nombre (si no está, se crea). */
  moverAPestania(id, idPestania) {
    const antes = this.#datos.productos.find((p) => p.id === id);
    const categoriaNueva = { id: nuevoId("c") };
    const efectos = this.#hacer({ tipo: "moverAPestania", id, pestania: idPestania, categoriaNueva });
    if (!efectos) return;
    const { productos, categorias, pestanias } = this.#datos;
    const movido = productos.find((p) => p.id === id);
    const categoria = categorias.find((c) => c.id === movido.categoria);
    const pestania = pestanias.find((p) => p.id === idPestania);
    const sinLinks = efectos.sinLinks ? ", sin sus links" : "";
    this.#avisarConDeshacer(`«${antes.nombre}» pasó a ${pestania.nombre} (${categoria.nombre})${sinLinks}.`, () => {
      // Vuelve como estaba (con sus links) y se borra la categoría si se había creado.
      if (this.#hacer({ tipo: "producto", producto: antes }) && categoria.id === categoriaNueva.id) {
        this.#hacer({ tipo: "borrarCategoria", id: categoriaNueva.id });
      }
    });
  }

  // --- Varios a la vez ------------------------------------------------------------------

  /** Una categoría, con sus productos, a otra pestaña o a otro lugar de la suya. */
  moverCategoria(id, idPestania, antesDe = null) {
    const datos = this.#datos;
    const categoria = datos.categorias.find((c) => c.id === id);
    const siguiente = siguienteCategoria(datos, id);
    const productos = datos.productos.filter((p) => p.categoria === id);
    const efectos = this.#hacer({ tipo: "moverCategoria", id, pestania: idPestania, antesDe });
    if (!efectos || categoria.pestania === idPestania) return; // Si solo cambió de lugar, no se avisa.
    const pestania = datos.pestanias.find((p) => p.id === idPestania);
    const sinLinks = efectos.sinLinks
      ? `; ${plural(efectos.sinLinks, "quedó", "quedaron")} sin link`
      : "";
    this.#avisarConDeshacer(
      `«${categoria.nombre}» pasó a ${pestania.nombre} (${plural(productos.length, "producto")}${sinLinks}).`,
      () => {
        // Si se juntó con otra categoría, se vuelve a crear; después vuelve a su
        // lugar y sus productos recuperan la categoría y los links.
        const sigue = this.#datos.categorias.some((c) => c.id === id);
        if (!sigue && !this.#hacer({ tipo: "categoria", categoria })) return;
        if (!this.#hacer({ tipo: "moverCategoria", id, pestania: categoria.pestania, antesDe: siguiente })) return;
        this.#hacer({ tipo: "productos", productos });
      },
    );
  }

  /** Desmarca (del todo) los productos marcados de la pestaña, o solo los urgentes. */
  async desmarcar(pestania, { soloUrgentes }) {
    const marcados = productosDePestania(this.#datos, pestania.id).filter((p) =>
      soloUrgentes ? p.estado === "urgente" : p.estado !== "no_falta");
    if (!marcados.length) return;
    const cuales = soloUrgentes
      ? plural(marcados.length, "producto urgente", "productos urgentes")
      : plural(marcados.length, "producto marcado", "productos marcados");
    const boton = soloUrgentes ? "Desmarcar urgentes" : "Desmarcar todo";
    if (!(await confirmar(`¿Desmarcar ${cuales} en ${pestania.nombre}?`, boton))) return;
    const estados = (nuevo) => marcados.map(({ id, estado }) => ({ id, estado: nuevo ?? estado }));
    if (!this.#hacer({ tipo: "estados", cambios: estados("no_falta") })) return;
    const verbo = marcados.length === 1 ? "desmarcó" : "desmarcaron";
    this.#avisarConDeshacer(`Se ${verbo} ${plural(marcados.length, "producto")}.`, () =>
      this.#hacer({ tipo: "estados", cambios: estados() }));
  }

  ponerOrden(alfabetico) {
    this.#hacer({ tipo: "orden", orden: alfabetico ? "alfabetico" : "libre" });
  }

  /** Las tarjetas y los programas que tiene la persona: con ellos se eligen las promos. */
  ponerProgramas(programas) {
    this.#hacer({ tipo: "programas", programas });
  }

  // --- Links que encontró el lector de precios --------------------------------------------

  /** Carga los links encontrados (ver linksEncontrados en precios.js). Devuelve true si había. */
  cargarLinks(cambios) {
    if (!cambios.length || !this.#hacer({ tipo: "enlaces", cambios })) return false;
    const deDia = cambios.filter(({ de }) => !de);
    if (!deDia.length) {
      avisar(`Se corrigió el link de ${plural(cambios.length, "producto")} que la tienda cambió de lugar.`);
      return true;
    }
    const alReves = deDia.map(({ id, campo, de, a }) => ({ id, campo, de: a, a: de }));
    this.#avisarConDeshacer(`Se encontraron en Día ${plural(deDia.length, "producto")} de Carrefour.`, () =>
      this.#hacer({ tipo: "enlaces", cambios: alReves }));
    return true;
  }

  aceptarParecido(id, link) {
    this.#hacer({ tipo: "enlaces", cambios: [{ id, campo: "dia", de: "", a: link }] });
  }

  descartarParecido(id, link) {
    this.#hacer({ tipo: "descartarDia", id, link });
  }
}
