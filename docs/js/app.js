// Changuito: arranque de la página y coordinación entre la pantalla y los datos.
//
// Lo que hace la persona con la lista está en acciones.js; los precios, en
// precios-al-dia.js; y qué pasa cuando GitHub no contesta, en conexion.js.

import { Acciones } from "./acciones.js";
import { guardarPagina } from "./actualizaciones.js";
import { Lista, Precios } from "./almacen.js";
import { administrador, esAdministrador, listaDe, nombreVisible, usuariosDe } from "./cifrado.js";
import { Conexion, mantenerAlDia } from "./conexion.js";
import { LectorDePrecios } from "./corridas.js";
import { ErrorDeRed, GitHub, rutaDeLista } from "./github.js";
import { ordenAlfabetico } from "./modelo.js";
import { PreciosAlDia } from "./precios-al-dia.js";
import { linksDe } from "./precios.js";
import { guardarPreferencia, leerPreferencia } from "./preferencias.js";
import { anotar, anotarErrores, informe } from "./registro.js";
import { cerrarSesion, guardarSesion, leerAccesoPublicado, leerAviso, leerSesion } from "./sesion.js";
import { formatearFechaCon, plural } from "./texto.js";
import { mostrarAcceso, mostrarConfiguracion } from "./ui/acceso.js";
import { avisar, cerrarAviso } from "./ui/avisos.js";
import { DialogoCarrito } from "./ui/carrito.js";
import { DialogoCategorias } from "./ui/categorias.js";
import { DialogoCuenta } from "./ui/cuenta.js";
import { confirmar } from "./ui/dialogos.js";
import { $, crear } from "./ui/dom.js";
import { EstadoDePrecios } from "./ui/estado-precios.js";
import { VistaLista } from "./ui/lista.js";
import { DialogoParecidos } from "./ui/parecidos.js";
import { DialogoPestania } from "./ui/pestanias.js";
import { DialogoProducto } from "./ui/producto.js";

iniciar();

async function iniciar() {
  if (document.documentElement.hasAttribute("data-en-marco")) return;
  anotarErrores();
  guardarPagina(() =>
    avisar("Hay una versión nueva de Changuito.", {
      accion: () => location.reload(),
      etiqueta: "Actualizar",
      duracion: 20_000,
    }));
  const sesion = await leerSesion();
  if (sesion) {
    new Aplicacion(sesion).abrir();
    return;
  }
  // Se puede empezar a escribir ya. Si resulta que todavía no hay personas, se configura.
  mostrarAcceso(entrar, leerAviso());
  const acceso = await leerAccesoPublicado().catch(() => null); // Se vuelve a leer al entrar.
  if (acceso && !usuariosDe(acceso).length) mostrarConfiguracion(entrar);
}

async function entrar(sesion) {
  await guardarSesion(sesion); // Antes de seguir: si se recarga enseguida, no hay que volver a entrar.
  new Aplicacion(sesion).abrir();
}

/** Lo último leído de GitHub queda en el dispositivo, para abrir al instante y sin conexión. */
const memoria = (clave) => ({
  leer: () => leerPreferencia(`copia:${clave}`, null),
  guardar: (valor) => guardarPreferencia(`copia:${clave}`, valor),
});

class Aplicacion {
  #sesion;
  #github;
  #precios;
  #lector;
  #lista = null; // La que se está viendo: la propia o, para quien administra, otra.
  #idLista;
  #vista;
  #producto;
  #categorias;
  #carrito;
  #cuenta;
  #estadoDePrecios;
  #conexion;
  #alDia;

  constructor(sesion) {
    this.#sesion = sesion;
    this.#idLista = sesion.lista;
    this.#github = new GitHub(sesion.token);
    this.#precios = new Precios({ github: this.#github, repo: sesion.repoDatos, memoria: memoria("precios") });
    this.#lector = new LectorDePrecios({ github: this.#github, repo: sesion.repoDatos, precios: this.#precios });
    this.#conectar();
  }

  /** Une cada parte de la pantalla con lo que hace. */
  #conectar() {
    const lista = () => this.#lista;
    const pestania = () => this.#vista.pestaniaActual;
    const acciones = new Acciones({ lista, senalar: (id) => this.#vista.senalar(id) });

    const parecidos = new DialogoParecidos({
      obtener: () => this.#alDia.parecidos(),
      al: {
        aceptar: (id, link) => acciones.aceptarParecido(id, link),
        descartar: (id, link) => acciones.descartarParecido(id, link),
      },
    });
    this.#producto = new DialogoProducto({
      lista,
      precios: this.#precios,
      lector: this.#lector,
      al: {
        guardar: (producto, detalles) => acciones.guardarProducto(producto, detalles),
        eliminar: (producto) => acciones.eliminarProducto(producto),
      },
    });
    this.#categorias = new DialogoCategorias({ lista });
    const dialogoPestania = new DialogoPestania({ lista, al: { elegir: (id) => this.#vista.elegirPestania(id) } });
    this.#vista = new VistaLista({
      cambiarEstado: (id, estado) => acciones.cambiarEstado(id, estado),
      mover: (...destino) => acciones.mover(...destino),
      moverCategoria: (...destino) => acciones.moverCategoria(...destino),
      moverAPestania: (id, destino) => acciones.moverAPestania(id, destino),
      desmarcarTodo: () => acciones.desmarcar(pestania(), { soloUrgentes: false }),
      desmarcarUrgentes: () => acciones.desmarcar(pestania(), { soloUrgentes: true }),
      editar: (id) => this.#producto.abrir({ id }),
      agregar: (opciones) => this.#producto.abrir({ ...opciones, pestania: pestania().id }),
      categorias: () => this.#categorias.abrir(pestania().id),
      editarPestania: (id) => dialogoPestania.abrir(id),
      pestaniaElegida: () => this.#actualizarTotales(),
      buscarEnDia: () => this.#alDia.actualizar(),
      revisarParecidos: () => parecidos.abrir(),
    });
    this.#carrito = new DialogoCarrito({
      obtener: () =>
        (this.#lista?.datos
          ? { datos: this.#lista.datos, pestania: pestania(), precios: this.#precios.actual }
          : null),
      cantidades: this.#cantidadesDelCarrito(),
    });
    this.#estadoDePrecios = new EstadoDePrecios({
      actualizar: () => this.#alDia.actualizar(),
      elegir: (id) => this.#vista.senalar(id),
    });
    this.#cuenta = new DialogoCuenta({
      sesion: this.#sesion,
      github: this.#github,
      al: {
        tokenNuevo: (token) => {
          this.#github.ponerToken(token);
          this.#cambiarSesion({ token });
          this.#conexion.anduvo();
          this.#verLista(this.#idLista);
        },
        salir: () => this.#salir(),
        rol: (admin, adminNombre) => this.#cambiarSesion({ admin, adminNombre }),
        personas: (acceso) => this.#mostrarPersonas(acceso),
        ajustesDeLista: () => this.#ajustesDeLaLista(),
        ponerOrden: (alfabetico) => acciones.ponerOrden(alfabetico),
        ponerProgramas: (programas) => acciones.ponerProgramas(programas),
        informe: () => informe(this.#estado()),
      },
    });
    this.#conexion = new Conexion({
      hayLista: () => Boolean(this.#lista?.datos),
      sesion: () => this.#sesion,
      cargarToken: () => this.#cuenta.abrir({ seccion: "token" }),
      salir: () => this.#salir(),
      cargar: () => this.#verLista(this.#idLista),
      guardar: () => this.#lista.reintentar(),
      precios: () => this.#alDia.actualizar(),
    });
    this.#alDia = new PreciosAlDia({
      precios: this.#precios,
      lector: this.#lector,
      lista,
      al: {
        cargarLinks: (cambios) => acciones.cargarLinks(cambios),
        revisarParecidos: () => parecidos.abrir(),
        fallo: (error) => this.#conexion.fallo(error, "precios"),
      },
    });
    this.#lector.addEventListener("estado", () => this.#actualizarTotales());
    this.#lector.addEventListener("precios", () => this.#mostrarPrecios());

    $("#ver-lista").addEventListener("change", (evento) => this.#verLista(evento.target.value));
    $("#agregar-producto").addEventListener("click", () => this.#producto.abrir({ pestania: pestania().id }));
    $("#abrir-cuenta").addEventListener("click", () => this.#cuenta.abrir());
    document.addEventListener("keydown", (evento) => {
      const escribiendo = evento.target.closest("input, select, textarea, dialog");
      if (evento.key === "/" && !escribiendo && !evento.ctrlKey && !evento.metaKey && !evento.altKey) {
        evento.preventDefault();
        this.#vista.enfocarBuscador();
      }
    });
  }

  /** Las cantidades del carrito son de cada dispositivo, por lista (no se guardan en la lista). */
  #cantidadesDelCarrito() {
    const objeto = (valor) => (valor && typeof valor === "object" ? valor : {});
    return {
      leer: () => objeto(objeto(leerPreferencia("carrito", {}))[this.#idLista]),
      guardar: (valores) =>
        guardarPreferencia("carrito", { ...objeto(leerPreferencia("carrito", {})), [this.#idLista]: valores }),
    };
  }

  /** Para el informe de Diagnóstico: cuánto hay de cada cosa, sin nombres. */
  #estado() {
    const { datos, hayCambiosSinGuardar } = this.#lista ?? {};
    const { actualizado, links } = this.#precios.actual;
    const conError = [...links.values()].filter(({ error }) => error).length;
    return [
      datos
        ? `Lista ${this.#idLista === this.#sesion.lista ? "propia" : "de otra persona"}: ` +
          `${plural(datos.pestanias.length, "pestaña")}, ${plural(datos.categorias.length, "categoría")}, ` +
          `${plural(datos.productos.length, "producto")} y ${plural(linksDe(datos.productos).size, "link")}, ` +
          `en orden ${ordenAlfabetico(datos) ? "alfabético" : "libre"}`
        : "Lista sin cargar",
      hayCambiosSinGuardar ? "Con cambios sin guardar" : "Todo guardado",
      `${plural(links.size, "precio")} ${formatearFechaCon(actualizado) || "(nunca se actualizaron todos)"}, ${conError} con error`,
    ];
  }

  #ajustesDeLaLista() {
    if (!this.#lista?.datos) return null;
    const ajena = this.#idLista !== this.#sesion.lista;
    return {
      alfabetico: ordenAlfabetico(this.#lista.datos),
      programas: this.#lista.datos.ajustes.programas,
      de: ajena ? $("#ver-lista").selectedOptions[0]?.textContent ?? "" : "",
    };
  }

  async abrir() {
    $("#pantalla-lista").hidden = false;
    $("#nombre-usuario").textContent = this.#sesion.nombre;
    $("#abrir-cuenta").setAttribute("aria-label", `${this.#sesion.nombre}: ajustes`);
    this.#precios.usarCopia();
    mantenerAlDia({ refrescar: (motivo) => this.#refrescar(motivo), guardar: () => this.#lista?.guardarAhora() });
    this.#repasarAcceso();
    const [listaAlDia, preciosAlDia] = await Promise.all([this.#verLista(this.#sesion.lista), this.#leerPrecios()]);
    this.#lector.reanudar();
    if (this.#lector.actualizandoTodo) this.#alDia.actualizar({ sola: true }); // La pidió antes de recargar.
    if (listaAlDia && preciosAlDia) this.#alEstarAlDia({ volvio: true });
  }

  // --- Ver una lista (la propia o la de otra persona) --------------------------------------

  /**
   * Muestra la lista `idLista`. Antes guarda lo pendiente de la anterior.
   * Devuelve true si quedó al día con GitHub.
   */
  async #verLista(idLista) {
    if (this.#lista) {
      await this.#lista.guardarAhora();
      if (this.#lista.hayCambiosSinGuardar) {
        if (idLista !== this.#idLista) {
          avisar("Los últimos cambios todavía no se guardaron: revisá la conexión y probá de nuevo.");
          $("#ver-lista").value = this.#idLista;
        }
        return false;
      }
    }
    cerrarAviso(); // Su «Deshacer» era para la lista anterior.
    this.#idLista = idLista;
    $("#ver-lista").value = idLista;
    $("#ver-lista-caja").classList.toggle("ajena", idLista !== this.#sesion.lista);
    const lista = new Lista({
      github: this.#github,
      repo: this.#sesion.repoDatos,
      ruta: rutaDeLista(idLista),
      usuario: this.#sesion.nombre,
      memoria: memoria(idLista),
      memoriaDePendientes: memoria(`pendientes:${idLista}`),
    });
    this.#conectarLista(lista);
    this.#lista = lista;
    this.#vista.ponerLista(idLista);
    // Si hay una copia en el dispositivo, se muestra ya y se puede usar; los cambios
    // de GitHub se suman cuando llegan. Si no, no hay nada que tocar hasta que cargue.
    if (lista.usarCopia()) this.#mostrarLista();
    else this.#esperarLista();
    try {
      const { descartados, cambio } = await lista.cargar();
      if (this.#lista !== lista) return false; // Mientras cargaba, se eligió otra.
      if (descartados) avisar(`Se ignoraron ${plural(descartados, "dato dañado", "datos dañados")} de la lista.`);
      if (cambio) this.#mostrarLista();
    } catch (error) {
      if (this.#lista === lista) {
        $("#cargando").hidden = true;
        this.#conexion.fallo(error, "cargar");
      }
      return false;
    }
    this.#conexion.anduvo("cargar");
    return true;
  }

  /** Mientras no hay nada para mostrar, no queda a la vista la lista anterior. */
  #esperarLista() {
    this.#vista.vaciar();
    this.#dejarUsar(false);
    $("#cargando").hidden = false;
    this.#actualizarTotales();
  }

  #mostrarLista() {
    if ($("#contenido").inert) anotar(`Lista a la vista, a los ${Math.round(performance.now())} ms de abrir la página`);
    $("#cargando").hidden = true;
    this.#dejarUsar(true);
    this.#vista.mostrar(this.#lista.datos, this.#precios);
    this.#actualizarTotales();
  }

  #dejarUsar(sePuede) {
    for (const zona of ["#contenido", ".fila-pestanias", ".barra-lista"]) $(zona).inert = !sePuede;
  }

  #conectarLista(lista) {
    const alPasar = (tipo, hacer) =>
      lista.addEventListener(tipo, ({ detail }) => lista === this.#lista && hacer(detail));
    alPasar("cambio", ({ origen }) => {
      this.#mostrarLista();
      if (this.#categorias.abierto) this.#categorias.actualizar();
      if (origen === "remoto") avisar("La lista se actualizó con cambios de otro dispositivo.");
    });
    alPasar("rechazadas", ({ rechazadas }) =>
      avisar(`Un cambio no se pudo guardar: ${rechazadas[0].motivo}`, { duracion: 9000 }));
    alPasar("guardado", () => this.#conexion.anduvo("guardar"));
    alPasar("error", ({ error }) => this.#conexion.fallo(error, "guardar"));
  }

  /** Selector «Lista de», para quien administra (si hay más de una persona). */
  #mostrarPersonas(acceso) {
    const caja = $("#ver-lista-caja");
    const personas = usuariosDe(acceso).filter((usuario) => listaDe(usuario));
    caja.hidden = !this.#sesion.admin || personas.length < 2;
    $("#ver-lista").replaceChildren(
      ...personas.map((usuario) => {
        const vos = usuario.clave === this.#sesion.clave ? " (vos)" : "";
        return crear("option", { texto: `${nombreVisible(usuario)}${vos}`, atributos: { value: listaDe(usuario) } });
      }),
    );
    $("#ver-lista").value = this.#idLista;
    // Si la que se estaba viendo ya no está (eliminaron a esa persona), se vuelve a la propia.
    const sigue = !caja.hidden && personas.some((usuario) => listaDe(usuario) === this.#idLista);
    if (!sigue && this.#idLista !== this.#sesion.lista) this.#verLista(this.#sesion.lista);
  }

  // --- Precios ----------------------------------------------------------------------------

  /** Relee los precios. Devuelve false si no se pudo: la lista se muestra igual. */
  async #leerPrecios() {
    try {
      if (await this.#precios.cargar()) this.#mostrarPrecios();
      return true;
    } catch {
      return false;
    }
  }

  #mostrarPrecios() {
    this.#vista.redibujar();
    this.#precios.cambiados.clear(); // Los que cambiaron se resaltan una sola vez.
    this.#actualizarTotales();
  }

  /** Lo que depende de los precios y no está en las filas: el botón, el aviso y el carrito. */
  #actualizarTotales() {
    this.#estadoDePrecios.mostrar({
      fase: this.#lector.fase(),
      precios: this.#precios.actual,
      datos: this.#lista?.datos ?? null,
      pestania: this.#vista.pestaniaActual,
    });
    this.#vista.ponerParecidos(this.#alDia.parecidos().length);
    this.#carrito.actualizar();
  }

  // --- Sesión y mantenerse al día ------------------------------------------------------------

  async #salir() {
    await this.#lista?.guardarAhora();
    const sinGuardar = "Hay cambios que no se llegaron a guardar. Si salís ahora, se pierden.";
    if (this.#lista?.hayCambiosSinGuardar && !(await confirmar(sinGuardar, "Salir igual"))) return;
    await cerrarSesion();
    location.reload();
  }

  #cambiarSesion(cambios) {
    if (Object.entries(cambios).every(([campo, valor]) => this.#sesion[campo] === valor)) return;
    this.#sesion = { ...this.#sesion, ...cambios };
    guardarSesion(this.#sesion);
    this.#cuenta.ponerSesion(this.#sesion);
  }

  /** Si a esta persona la eliminaron, se le cierra la sesión; y se repasa su rol. */
  async #repasarAcceso() {
    let acceso;
    try {
      acceso = await leerAccesoPublicado();
    } catch {
      return; // Sin conexión: se revisa la próxima vez.
    }
    const usuarios = usuariosDe(acceso);
    if (!usuarios.length) return;
    const { nombre, clave } = this.#sesion;
    const quien = nombreVisible(administrador(acceso));
    if (!usuarios.some((usuario) => usuario.clave === clave)) {
      await cerrarSesion(`${nombre} ya no está en Changuito: pedile a ${quien} que te vuelva a sumar.`);
      location.reload();
      return;
    }
    this.#cambiarSesion({ admin: esAdministrador(acceso, clave), adminNombre: quien });
    this.#mostrarPersonas(acceso);
  }

  #alEstarAlDia({ volvio }) {
    if (this.#idLista !== this.#sesion.lista) return; // La de otra persona se completa en su dispositivo.
    this.#alDia.cargarLinksEncontrados();
    this.#alDia.actualizarUnaVezPorDia({ volvio });
  }

  async #refrescar({ volvio }) {
    if (this.#producto.abierto) return;
    // Si la lista no había llegado a cargar (por ejemplo, sin conexión), se vuelve a pedir.
    if (!this.#lista?.datos) {
      const [listaAlDia, preciosAlDia] = await Promise.all([this.#verLista(this.#idLista), this.#leerPrecios()]);
      if (listaAlDia && preciosAlDia) this.#alEstarAlDia({ volvio });
      return;
    }
    try {
      if (this.#lista.hayCambiosSinGuardar) await this.#lista.reintentar();
      else await this.#lista.refrescar();
      if (await this.#precios.cargar()) this.#mostrarPrecios();
      this.#conexion.anduvo("cargar");
      this.#alEstarAlDia({ volvio });
    } catch (error) {
      if (!(error instanceof ErrorDeRed)) this.#conexion.fallo(error, "cargar");
    }
  }
}
