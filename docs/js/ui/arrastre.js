// Arrastrar productos y categorías, con el mouse o con el dedo (manteniendo
// apretado).
//
// Productos: a otra categoría o a otra pestaña; en el orden libre, también a
// un lugar exacto (una raya muestra dónde va a quedar). Categorías (de su
// título): a otra pestaña, con todos sus productos; en el orden libre,
// también a otro lugar de la pestaña.

import { $, $$, crear, sinSalirse } from "./dom.js";

const TIPO_ARRASTRE = "application/x-changuito";
// Al arrastrar cerca del borde de la pantalla, la lista se desliza sola.
const BORDE_DESLIZAR = 90; // px desde el borde (o desde la barra fija)
const VELOCIDAD_MAXIMA = 26; // px por cuadro
const ESPERA_TOQUE = 400; // ms manteniendo apretado para empezar a arrastrar con el dedo
const TOLERANCIA_TOQUE = 10; // px que se puede mover el dedo mientras espera

export class Arrastre {
  #hoja;
  #pestanias;
  #contexto;
  #al;
  #alSoltar;
  #arrastrado = null; // { tipo: "producto" | "categoria", id, origen }
  #punteroY = null;
  #ultimoMovimiento = 0;
  #cuadro = 0;
  #toque = null; // Arrastre con el dedo en curso.

  /**
   * `contexto()` devuelve { pestania, libre }: la pestaña que se ve y si el
   * orden es libre. `al`: mover(id, categoria, antesDe),
   * moverCategoria(id, pestania, antesDe) y moverAPestania(id, pestania).
   * `alSoltar()` se llama cuando se termina de arrastrar, se haya movido algo o no.
   */
  constructor({ hoja, pestanias, contexto, al, alSoltar }) {
    this.#hoja = hoja;
    this.#pestanias = pestanias;
    this.#contexto = contexto;
    this.#al = al;
    this.#alSoltar = alSoltar;
    this.#conectarMouse();
    this.#conectarToques();
  }

  /**
   * true mientras se arrastra (o se mantiene apretado algo para empezar): si se
   * vuelve a dibujar la lista, el navegador corta el arrastre.
   */
  get activo() {
    return Boolean(this.#arrastrado || this.#toque);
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
    if (!this.#arrastrado) return;
    this.#arrastrado = null;
    document.removeEventListener("dragover", this.#seguirPuntero);
    cancelAnimationFrame(this.#cuadro);
    this.#limpiarMarcas();
    for (const elemento of $$(".arrastrando")) elemento.classList.remove("arrastrando");
    setTimeout(this.#alSoltar); // Después de mover, si se soltó sobre otro lugar.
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
    return boton && this.#arrastrado && boton.dataset.pestania !== this.#contexto().pestania ? boton : null;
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
      if (!this.#contexto().libre || seccion.dataset.categoria === id) return null;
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
    if (!this.#contexto().libre) {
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
    // Primero se da por terminado: mientras se arrastra no se vuelve a dibujar la lista.
    if (this.#toque) this.#cancelarToque();
    else this.#alTerminarArrastre();
    if (!arrastrado || (!boton && !destino)) return false;
    if (boton) {
      const pestania = boton.dataset.pestania;
      if (arrastrado.tipo === "categoria") this.#al.moverCategoria(arrastrado.id, pestania, null);
      else this.#al.moverAPestania(arrastrado.id, pestania);
    } else if (arrastrado.tipo === "categoria") {
      this.#al.moverCategoria(arrastrado.id, this.#contexto().pestania, destino.antesDe);
    } else {
      this.#al.mover(arrastrado.id, destino.categoria, destino.antesDe);
    }
    return true;
  }

  #conectarMouse() {
    this.#hoja.addEventListener("dragstart", (evento) => this.#alEmpezarArrastre(evento));
    this.#hoja.addEventListener("dragend", () => this.#alTerminarArrastre());
    for (const zona of [this.#hoja, this.#pestanias]) {
      zona.addEventListener("dragover", (evento) => {
        if (!this.#seguirArrastre(evento.target, evento.clientY)) return;
        evento.preventDefault();
        evento.dataTransfer.dropEffect = "move";
      });
      zona.addEventListener("dragleave", (evento) => {
        if (!zona.contains(evento.relatedTarget)) this.#limpiarMarcas();
      });
      zona.addEventListener("drop", (evento) => {
        if (this.#soltar(evento.target, evento.clientY)) evento.preventDefault();
      });
    }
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
    this.#moverFantasma(toque);
  }

  /** El dedo queda en el medio del borde de abajo del cartelito. */
  #moverFantasma({ fantasma, x, y }) {
    const { offsetWidth: ancho, offsetHeight: alto } = fantasma;
    fantasma.style.translate = `${sinSalirse(x - ancho / 2, ancho)}px ${y - alto}px`;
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
    this.#moverFantasma(toque);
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
  }

  #cancelarToque() {
    const toque = this.#toque;
    if (!toque) return;
    clearTimeout(toque.espera);
    toque.fantasma?.remove();
    this.#toque = null;
    if (toque.arrastrando) this.#alTerminarArrastre();
    else setTimeout(this.#alSoltar);
  }
}

/** El siguiente hermano que coincide con `selector`, está a la vista y no es el que se arrastra. */
function siguienteVisible(elemento, selector, esElArrastrado) {
  let otro = elemento.nextElementSibling;
  while (otro && (!otro.matches(selector) || otro.hidden || esElArrastrado(otro))) {
    otro = otro.nextElementSibling;
  }
  return otro;
}
