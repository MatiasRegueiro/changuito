// Mantiene los precios al día: los actualiza (solos, la primera vez que se abre
// Changuito en el día) y ofrece lo que encontró el lector de paso.

import { comparaConDia, productosDePestania } from "./modelo.js";
import { linksDe, linksEncontrados, parecidosPorRevisar } from "./precios.js";
import { guardarPreferencia, leerPreferencia } from "./preferencias.js";
import { anotar } from "./registro.js";
import { esDeHoy, plural } from "./texto.js";
import { avisar } from "./ui/avisos.js";

const ENTRE_INTENTOS = 10 * 60_000; // Si la actualización del día falla, cuándo se vuelve a probar.

export class PreciosAlDia {
  #precios;
  #lector;
  #lista;
  #al;

  /**
   * `lista()` es la que se está viendo. `al`: cargarLinks(cambios) (devuelve
   * true si había), revisarParecidos() y fallo(error).
   */
  constructor({ precios, lector, lista, al }) {
    this.#precios = precios;
    this.#lector = lector;
    this.#lista = lista;
    this.#al = al;
  }

  /** Los productos de la lista que se comparan con Día (los de Carrefour). */
  #comparables() {
    const { datos } = this.#lista();
    return datos.pestanias.filter(comparaConDia).flatMap(({ id }) => productosDePestania(datos, id));
  }

  /** Lo que falta revisar: [{ producto, parecido }]. */
  parecidos() {
    return this.#lista()?.datos ? parecidosPorRevisar(this.#comparables(), this.#precios.actual) : [];
  }

  /**
   * Actualiza todos los precios (o espera a que termine la actualización en
   * curso). De paso, el lector busca en Día los productos de Carrefour.
   * `sola`: no la pidió la persona, así que se avisa lo justo.
   */
  async actualizar({ sola = false } = {}) {
    const lista = this.#lista();
    try {
      await this.#lector.actualizarTodo();
    } catch (error) {
      if (!sola) {
        this.#al.fallo(error);
        return;
      }
      anotar(`No se pudieron actualizar los precios: ${error}`);
      avisar(`No se pudieron actualizar los precios: ${enMinuscula(error.message)} Se vuelve a intentar solo.`);
      return;
    }
    // Si mientras tanto se pasó a la lista de otra persona, se deja para cuando la abra.
    if (lista !== this.#lista() || !lista.datos) return;
    if (!this.cargarLinksEncontrados() && !this.#ofrecerParecidos() && !sola) avisar("Precios actualizados.");
  }

  /**
   * La primera vez que se abre Changuito en el día (o se vuelve a él), los precios se
   * actualizan solos. Si quedó abierto desde ayer, a medianoche no: recién cuando la
   * persona `volvio`. Lo que ya se intentó hoy, sí se reintenta.
   */
  actualizarUnaVezPorDia({ volvio }) {
    const ultimoIntento = Number(leerPreferencia("intentoDePrecios", 0)) || 0;
    if (!volvio && !esDeHoy(ultimoIntento)) return;
    if (esDeHoy(this.#precios.actual.actualizado) || this.#lector.actualizandoTodo) return;
    if (Date.now() - ultimoIntento < ENTRE_INTENTOS) return;
    if (!linksDe(this.#lista().datos.productos).size) return;
    guardarPreferencia("intentoDePrecios", Date.now());
    this.actualizar({ sola: true });
  }

  /**
   * Carga en la lista los links que encontró el lector: el mismo producto en
   * Día y la dirección nueva de los que la tienda movió. Devuelve true si había.
   */
  cargarLinksEncontrados() {
    const comparables = new Set(this.#comparables().map(({ id }) => id));
    return this.#al.cargarLinks(linksEncontrados(this.#lista().datos.productos, this.#precios.actual, comparables));
  }

  /** Avisa si hay productos parecidos de Día nuevos para revisar. Devuelve true si avisó. */
  #ofrecerParecidos() {
    const cantidad = this.parecidos().length;
    const avisados = leerPreferencia("parecidosAvisados", 0);
    guardarPreferencia("parecidosAvisados", cantidad);
    if (cantidad <= avisados) return false;
    avisar(`Hay ${plural(cantidad, "producto parecido", "productos parecidos")} en Día para revisar.`, {
      accion: () => this.#al.revisarParecidos(),
      etiqueta: "Revisar",
      duracion: 12_000,
    });
    return true;
  }
}

function enMinuscula(texto) {
  // Los nombres propios («GitHub») quedan como están.
  return /^\p{Lu}\p{Ll}*\p{Lu}/u.test(texto) ? texto : texto[0].toLocaleLowerCase("es") + texto.slice(1);
}
