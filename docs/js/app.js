// Changuito: arranque de la app y coordinación entre pantalla y datos.

import { guardarPagina } from "./actualizaciones.js";
import { Lista, Precios } from "./almacen.js";
import { administrador, esAdministrador, listaDe, nombreVisible, usuariosDe } from "./cifrado.js";
import { LectorDePrecios } from "./corridas.js";
import { depurar } from "./depurar.js";
import { ErrorDeRed, ErrorDeToken, GitHub, rutaDeLista } from "./github.js";
import {
  comparaConDia,
  descripcion,
  nuevoId,
  ordenAlfabetico,
  productosDePestania,
  siguienteCategoria,
  siguienteProducto,
} from "./modelo.js";
import { linksDe, linksEncontrados, parecidosPorRevisar } from "./precios.js";
import { guardarPreferencia, leerPreferencia } from "./preferencias.js";
import { cerrarSesion, guardarSesion, leerAccesoPublicado, leerAviso, leerSesion } from "./sesion.js";
import { esDeHoy, plural } from "./texto.js";
import { mostrarAcceso, mostrarConfiguracion } from "./ui/acceso.js";
import { DialogoCarrito } from "./ui/carrito.js";
import { DialogoCategorias } from "./ui/categorias.js";
import { DialogoCuenta } from "./ui/cuenta.js";
import { $, avisar, confirmar, crear } from "./ui/dom.js";
import { EstadoDePrecios } from "./ui/estado-precios.js";
import { VistaLista } from "./ui/lista.js";
import { DialogoParecidos } from "./ui/parecidos.js";
import { DialogoPestania } from "./ui/pestanias.js";
import { DialogoProducto } from "./ui/producto.js";

const REFRESCO = 2 * 60_000;
const ESPERA_ENTRE_REFRESCOS = 5000;

iniciar();

async function iniciar() {
  if (document.documentElement.hasAttribute("data-en-marco")) return;
  guardarPagina(() =>
    avisar("Hay una versión nueva de Changuito.", {
      accion: () => location.reload(),
      etiqueta: "Actualizar",
      duracion: 20_000,
    }));
  const sesion = await leerSesion();
  if (sesion) {
    abrirAplicacion(sesion);
    return;
  }
  try {
    if (usuariosDe(await leerAccesoPublicado()).length) mostrarAcceso(entrar, leerAviso());
    else mostrarConfiguracion(entrar);
  } catch (error) {
    mostrarAcceso(entrar, error.message);
  }
}

async function entrar(sesion) {
  await guardarSesion(sesion); // Antes de seguir: si se recarga enseguida, no hay que volver a entrar.
  abrirAplicacion(sesion);
}

// --- La aplicación ------------------------------------------------------------------

function abrirAplicacion(sesionInicial) {
  let sesion = sesionInicial;
  $("#pantalla-lista").hidden = false;
  $("#nombre-usuario").textContent = sesion.nombre;
  $("#abrir-cuenta").setAttribute("aria-label", `Ajustes (${sesion.nombre})`);
  const github = new GitHub(sesion.token);
  /** Lo último leído de GitHub queda en el dispositivo, para abrir al instante y sin conexión. */
  const memoria = (clave) => ({
    leer: () => leerPreferencia(`copia:${clave}`, null),
    guardar: (valor) => guardarPreferencia(`copia:${clave}`, valor),
  });
  const precios = new Precios({ github, repo: sesion.repoDatos, memoria: memoria("precios") });
  precios.usarCopia();
  const lector = new LectorDePrecios({ github, repo: sesion.repoDatos, precios });
  // Si no se pueden leer los precios, la lista se muestra igual (sin precios).
  const preciosAlDia = precios.cargar().then(
    (cambiaron) => {
      if (cambiaron) mostrarPrecios();
      return true;
    },
    () => false,
  );
  let lista = null; // La lista que se está viendo (la propia o, para quien administra, otra).
  let idListaVista = sesion.lista;

  /** Aplica una operación; ante un error lo avisa. Devuelve true si se aplicó. */
  function hacer(operacion) {
    try {
      const avisos = lista.hacer(operacion);
      if (avisos.length) avisar(avisos.join(" "));
      return true;
    } catch (error) {
      avisar(error.message);
      return false;
    }
  }

  const pestaniaActual = () => vista.pestaniaActual;

  const vista = new VistaLista({
    cambiarEstado: (id, estado) => hacer({ tipo: "estado", id, estado }),
    editar: (id) => producto.abrir({ id }),
    agregar: (opciones) => producto.abrir({ ...opciones, pestania: pestaniaActual().id }),
    categorias: () => categorias.abrir(pestaniaActual().id),
    editarPestania: (id) => dialogoPestania.abrir(id),
    pestaniaElegida: () => actualizarTotales(),
    desmarcarTodo: () => desmarcar(false),
    desmarcarUrgentes: () => desmarcar(true),
    buscarEnDia: () => actualizarPrecios(),
    revisarParecidos: () => parecidos.abrir(),
    mover(id, categoria, antesDe = null) {
      const antes = lista.datos.productos.find((p) => p.id === id);
      const siguiente = siguienteProducto(lista.datos, id);
      if (!hacer({ tipo: "mover", id, categoria, antesDe })) return;
      vista.senalar(id);
      if (antes.categoria === categoria) return; // Solo cambió de lugar en su categoría.
      const destino = lista.datos.categorias.find((c) => c.id === categoria);
      avisar(`«${antes.nombre}» pasó a ${destino.nombre}.`, {
        accion: () =>
          hacer({ tipo: "mover", id, categoria: antes.categoria, antesDe: siguiente }) && vista.senalar(id),
      });
    },
    moverCategoria(id, idPestania, antesDe = null) {
      const datos = lista.datos;
      const categoria = datos.categorias.find((c) => c.id === id);
      const siguiente = siguienteCategoria(datos, id);
      const productos = datos.productos.filter((p) => p.categoria === id);
      if (!hacer({ tipo: "moverCategoria", id, pestania: idPestania, antesDe })) return;
      if (categoria.pestania === idPestania) return; // Solo cambió de lugar en la pestaña.
      const pestania = lista.datos.pestanias.find((p) => p.id === idPestania);
      avisar(`«${categoria.nombre}» pasó a ${pestania.nombre} (${plural(productos.length, "producto")}).`, {
        accion() {
          // Si se juntó con otra categoría, se vuelve a crear; después vuelve a su
          // lugar y sus productos recuperan la categoría y los links.
          const sigue = lista.datos.categorias.some((c) => c.id === id);
          if (!sigue && !hacer({ tipo: "categoria", categoria })) return;
          if (!hacer({ tipo: "moverCategoria", id, pestania: categoria.pestania, antesDe: siguiente })) return;
          for (const producto of productos) hacer({ tipo: "producto", producto });
        },
      });
    },
    moverAPestania(id, idPestania) {
      const antes = lista.datos.productos.find((p) => p.id === id);
      const categoriaNueva = { id: nuevoId("c") };
      if (!hacer({ tipo: "moverAPestania", id, pestania: idPestania, categoriaNueva })) return;
      const movido = lista.datos.productos.find((p) => p.id === id);
      const categoria = lista.datos.categorias.find((c) => c.id === movido.categoria);
      const pestania = lista.datos.pestanias.find((p) => p.id === idPestania);
      const creada = categoria.id === categoriaNueva.id;
      avisar(`«${antes.nombre}» pasó a ${pestania.nombre} (${categoria.nombre}).`, {
        accion() {
          // Vuelve como estaba (con sus links) y se borra la categoría si se había creado.
          if (hacer({ tipo: "producto", producto: antes }) && creada) {
            hacer({ tipo: "borrarCategoria", id: categoriaNueva.id });
          }
        },
      });
    },
  });

  /** Desmarca (del todo) los productos marcados de la pestaña, o solo los urgentes; con Deshacer. */
  async function desmarcar(soloUrgentes) {
    const pestania = pestaniaActual();
    const marcados = productosDePestania(lista.datos, pestania.id).filter((p) =>
      soloUrgentes ? p.estado === "urgente" : p.estado !== "no_falta");
    if (!marcados.length) return;
    const cuales = soloUrgentes
      ? plural(marcados.length, "producto urgente", "productos urgentes")
      : plural(marcados.length, "producto marcado", "productos marcados");
    const boton = soloUrgentes ? "Desmarcar urgentes" : "Desmarcar todo";
    if (!(await confirmar(`¿Desmarcar ${cuales} en ${pestania.nombre}?`, boton))) return;
    if (!hacer({ tipo: "estados", cambios: marcados.map(({ id }) => ({ id, estado: "no_falta" })) })) return;
    avisar(`Se ${marcados.length === 1 ? "desmarcó" : "desmarcaron"} ${plural(marcados.length, "producto")}.`, {
      accion: () => hacer({ tipo: "estados", cambios: marcados.map(({ id, estado }) => ({ id, estado })) }),
    });
  }

  const producto = new DialogoProducto({
    lista,
    precios,
    lector,
    al: {
      guardar(nuevo, esNuevo, categoriaNueva) {
        if (categoriaNueva && !hacer({ tipo: "categoria", categoria: categoriaNueva })) return;
        if (!hacer({ tipo: "producto", producto: nuevo })) return;
        vista.senalar(nuevo.id);
        avisar(esNuevo ? `Se agregó «${descripcion(nuevo)}».` : "Cambios guardados.");
      },
      eliminar(eliminado) {
        if (!hacer({ tipo: "borrarProducto", id: eliminado.id })) return;
        avisar(`Se eliminó «${eliminado.nombre}».`, {
          accion: () => hacer({ tipo: "producto", producto: eliminado }) && vista.senalar(eliminado.id),
        });
      },
    },
  });
  const categorias = new DialogoCategorias({ lista });
  const carrito = new DialogoCarrito({
    obtener: () => (lista?.datos ? { datos: lista.datos, pestania: pestaniaActual(), precios: precios.actual } : null),
    // Las cantidades son de cada dispositivo, por lista (no se guardan en la lista).
    cantidades: {
      leer() {
        const todas = leerPreferencia("carrito", {});
        const deLaLista = todas && typeof todas === "object" ? todas[idListaVista] : null;
        return deLaLista && typeof deLaLista === "object" ? deLaLista : {};
      },
      guardar(valores) {
        const todas = leerPreferencia("carrito", {});
        const nuevas = todas && typeof todas === "object" ? todas : {};
        guardarPreferencia("carrito", { ...nuevas, [idListaVista]: valores });
      },
    },
  });
  const parecidos = new DialogoParecidos({
    obtener: parecidosDeLaLista,
    al: {
      aceptar: (id, link) => hacer({ tipo: "enlaces", cambios: [{ id, campo: "dia", de: "", a: link }] }),
      descartar: (id, link) => hacer({ tipo: "descartarDia", id, link }),
    },
  });
  const estadoDePrecios = new EstadoDePrecios({
    actualizar: () => actualizarPrecios(),
    elegir: (id) => vista.senalar(id),
  });
  const dialogoPestania = new DialogoPestania({ lista, al: { elegir: (id) => vista.elegirPestania(id) } });
  const cuenta = new DialogoCuenta({
    sesion,
    github,
    al: {
      tokenNuevo(token) {
        github.ponerToken(token);
        cambiarSesion({ token });
        ocultarBanda(bandaActual);
        verLista(idListaVista);
      },
      salir,
      rol: (admin, adminNombre) => cambiarSesion({ admin, adminNombre }),
      personas: (acceso) => mostrarPersonas(acceso),
      orden() {
        if (!lista?.datos) return null;
        const ajena = idListaVista !== sesion.lista;
        return {
          alfabetico: ordenAlfabetico(lista.datos),
          de: ajena ? $("#ver-lista").selectedOptions[0]?.textContent ?? "" : "",
        };
      },
      ponerOrden(alfabetico) {
        if (lista?.datos) hacer({ tipo: "orden", orden: alfabetico ? "alfabetico" : "libre" });
      },
    },
  });

  // --- Ver una lista (la propia o la de otra persona) --------------------------------

  /**
   * Muestra la lista `idLista`. Antes guarda lo pendiente de la anterior.
   * Devuelve true si quedó al día con GitHub.
   */
  async function verLista(idLista) {
    const anterior = lista;
    if (anterior) {
      await anterior.guardarAhora();
      if (anterior.hayCambiosSinGuardar) {
        avisar("Los últimos cambios todavía no se guardaron: revisá la conexión y probá de nuevo.");
        $("#ver-lista").value = idListaVista;
        return false;
      }
    }
    idListaVista = idLista;
    $("#ver-lista").value = idLista;
    const nueva = new Lista({
      github,
      repo: sesion.repoDatos,
      ruta: rutaDeLista(idLista),
      usuario: sesion.nombre,
      memoria: memoria(idLista),
      memoriaDePendientes: memoria(`pendientes:${idLista}`),
    });
    conectarLista(nueva);
    lista = nueva;
    for (const dialogo of [producto, categorias, dialogoPestania]) dialogo.ponerLista(nueva);
    vista.ponerLista(idLista);
    $("#ver-lista-caja").classList.toggle("ajena", idLista !== sesion.lista);
    // Si hay una copia en el dispositivo, se muestra ya y se puede usar; los cambios
    // de GitHub se suman cuando llegan. Si no, no se puede tocar hasta que cargue.
    const zonas = [$("#contenido"), $(".fila-pestanias"), $(".barra-lista")];
    const conCopia = nueva.usarCopia();
    if (conCopia) mostrarLista();
    else for (const zona of zonas) zona.inert = true;
    $("#cargando").hidden = conCopia;
    try {
      const { descartados, cambio } = await nueva.cargar();
      if (lista !== nueva) return false; // Mientras cargaba, se eligió otra lista.
      if (descartados) avisar(`Se ignoraron ${plural(descartados, "dato dañado", "datos dañados")} de la lista.`);
      if (cambio || !conCopia) mostrarLista();
    } catch (error) {
      if (lista === nueva) mostrarErrorDeGitHub(error, "cargar");
      return false;
    } finally {
      if (lista === nueva) $("#cargando").hidden = true;
    }
    for (const zona of zonas) zona.inert = false;
    ocultarBanda("cargar");
    return true;
  }

  function mostrarLista() {
    vista.mostrar(lista.datos, precios);
    actualizarTotales();
  }

  function conectarLista(observada) {
    const esLaActual = () => observada === lista;
    observada.addEventListener("cambio", (evento) => {
      if (!esLaActual()) return;
      mostrarLista();
      if (categorias.abierto) categorias.actualizar();
      if (evento.detail.origen === "remoto") avisar("La lista se actualizó con cambios de otro dispositivo.");
    });
    observada.addEventListener("rechazadas", (evento) => {
      const [primera] = evento.detail.rechazadas;
      if (esLaActual()) avisar(`Un cambio no se pudo guardar: ${primera.motivo}`, { duracion: 9000 });
    });
    observada.addEventListener("guardado", () => esLaActual() && ocultarBanda("guardar"));
    observada.addEventListener("error", (evento) => {
      if (esLaActual()) mostrarErrorDeGitHub(evento.detail.error, "guardar");
    });
  }

  /** Selector "Lista de" para quien administra (si hay más de una persona). */
  function mostrarPersonas(acceso) {
    const caja = $("#ver-lista-caja");
    const select = $("#ver-lista");
    const personas = usuariosDe(acceso).filter((usuario) => listaDe(usuario));
    caja.hidden = !sesion.admin || personas.length < 2;
    select.replaceChildren(
      ...personas.map((usuario) =>
        crear("option", {
          texto: usuario.clave === sesion.clave ? `${nombreVisible(usuario)} (vos)` : nombreVisible(usuario),
          atributos: { value: listaDe(usuario) },
        })),
    );
    select.value = idListaVista;
    // Si la lista que se estaba viendo ya no está (borraron a esa persona), se vuelve a la propia.
    const sigue = !caja.hidden && personas.some((usuario) => listaDe(usuario) === idListaVista);
    if (!sigue && idListaVista !== sesion.lista) verLista(sesion.lista);
  }

  $("#ver-lista").addEventListener("change", (evento) => verLista(evento.target.value));

  // --- Precios ---------------------------------------------------------------------

  /** Los productos de la lista que se comparan con Día (los de Carrefour). */
  function comparables() {
    const { pestanias } = lista.datos;
    return pestanias.filter(comparaConDia).flatMap(({ id }) => productosDePestania(lista.datos, id));
  }

  function parecidosDeLaLista() {
    return lista?.datos ? parecidosPorRevisar(comparables(), precios.actual) : [];
  }

  /**
   * Actualiza todos los precios (o espera a que termine la actualización en
   * curso). De paso, el lector busca en Día los productos de Carrefour.
   * `sola`: no la pidió la persona, así que solo se avisa si hay algo para ver.
   */
  async function actualizarPrecios({ sola = false } = {}) {
    try {
      await lector.actualizarTodo();
    } catch (error) {
      if (sola) depurar("No se pudieron actualizar los precios:", error);
      else mostrarErrorDeGitHub(error, "precios");
      return;
    }
    if (!lista.datos) return;
    if (!cargarLinksEncontrados() && !ofrecerParecidos() && !sola) avisar("Precios actualizados.");
  }

  /** La primera vez que se abre Changuito en el día, los precios se actualizan solos. */
  function actualizarUnaVezPorDia() {
    const hoy = new Date().toDateString();
    if (esDeHoy(precios.actual.actualizado) || leerPreferencia("intentoDePrecios", "") === hoy) return;
    if (!linksDe(lista.datos.productos).size) return;
    guardarPreferencia("intentoDePrecios", hoy);
    actualizarPrecios({ sola: true });
  }

  /**
   * Carga en la lista los links que encontró el lector: el mismo producto en
   * Día y la dirección nueva de los que la tienda movió. Devuelve true si avisó.
   */
  function cargarLinksEncontrados() {
    const { productos } = lista.datos;
    const cambios = linksEncontrados(productos, precios.actual, new Set(comparables().map(({ id }) => id)));
    if (!cambios.length || !hacer({ tipo: "enlaces", cambios })) return false;
    const deDia = cambios.filter(({ de }) => !de);
    if (!deDia.length) {
      avisar(`Se corrigió el link de ${plural(cambios.length, "producto")} que la tienda cambió de lugar.`);
      return true;
    }
    avisar(`Se encontraron en Día ${plural(deDia.length, "producto")} de Carrefour.`, {
      accion: () => hacer({ tipo: "enlaces", cambios: deDia.map(({ id, campo, de, a }) => ({ id, campo, de: a, a: de })) }),
    });
    return true;
  }

  /** Avisa si hay productos parecidos de Día nuevos para revisar. Devuelve true si avisó. */
  function ofrecerParecidos() {
    const cantidad = parecidosDeLaLista().length;
    const avisados = leerPreferencia("parecidosAvisados", 0);
    guardarPreferencia("parecidosAvisados", cantidad);
    if (cantidad <= avisados) return false;
    avisar(`Hay ${plural(cantidad, "producto parecido", "productos parecidos")} en Día para revisar.`, {
      accion: () => parecidos.abrir(),
      etiqueta: "Revisar",
      duracion: 12_000,
    });
    return true;
  }

  function mostrarPrecios() {
    vista.redibujar();
    precios.cambiados.clear(); // Los que cambiaron se resaltan una sola vez.
    actualizarTotales();
  }

  /** Lo que depende de los precios y no está en las filas: el botón, el aviso y el carrito. */
  function actualizarTotales() {
    estadoDePrecios.mostrar({
      fase: lector.fase,
      precios: precios.actual,
      datos: lista?.datos ?? null,
      pestania: pestaniaActual(),
    });
    vista.ponerParecidos(parecidosDeLaLista().length);
    carrito.actualizar();
  }

  lector.addEventListener("estado", actualizarTotales);
  lector.addEventListener("precios", mostrarPrecios);

  // --- Errores de conexión o de token: una banda arriba de la lista -------------------

  let bandaActual = ""; // Qué falló: "cargar", "guardar", "precios" o "conexión".

  function mostrarErrorDeGitHub(error, origen) {
    const banda = $("#banda");
    const mensaje = $("p", banda);
    const boton = $("button", banda);
    const sinConexion = error instanceof ErrorDeRed && Boolean(lista?.datos);
    bandaActual = sinConexion ? "conexión" : origen;
    boton.hidden = sinConexion; // Se reintenta solo.
    if (sinConexion) {
      mensaje.textContent = "Sin conexión: podés seguir usando la lista. Los cambios se guardan cuando vuelva Internet.";
    } else if (error instanceof ErrorDeToken) {
      // Quizás ya hay uno nuevo: se lee al volver a entrar.
      mensaje.textContent = sesion.admin
        ? `${error.message} Creá uno nuevo (paso 3 de la guía) y cargalo. Si ya lo cargaste en otro dispositivo, salí y volvé a entrar.`
        : `${error.message} Salí y volvé a entrar; si sigue igual, avisale a ${sesion.adminNombre || "quien administra Changuito"}.`;
      boton.textContent = sesion.admin ? "Cargar token nuevo" : "Salir";
      boton.onclick = sesion.admin ? () => cuenta.abrir({ seccion: "token" }) : salir;
    } else {
      const prefijo = origen === "guardar" ? "No se pudieron guardar los últimos cambios. " : "";
      mensaje.textContent = `${prefijo}${error.message}`;
      boton.textContent = "Reintentar";
      boton.onclick = () => {
        ocultarBanda(origen);
        if (origen === "guardar") lista.reintentar();
        else if (origen === "cargar") verLista(idListaVista);
        else actualizarPrecios();
      };
    }
    banda.hidden = false;
  }

  /** Esconde la banda si es por `origen` o por falta de conexión (si algo anduvo, hay conexión). */
  function ocultarBanda(origen) {
    if ([origen, "conexión"].includes(bandaActual)) $("#banda").hidden = true;
  }

  // --- Barra superior ----------------------------------------------------------------

  $("#agregar-producto").addEventListener("click", () => producto.abrir({ pestania: pestaniaActual().id }));
  $("#abrir-cuenta").addEventListener("click", () => cuenta.abrir());
  document.addEventListener("keydown", (evento) => {
    const escribiendo = evento.target.closest("input, select, textarea, dialog");
    if (evento.key === "/" && !escribiendo && !evento.ctrlKey && !evento.metaKey && !evento.altKey) {
      evento.preventDefault();
      vista.enfocarBuscador();
    }
  });

  async function salir() {
    await lista?.guardarAhora();
    const sinGuardar = "Hay cambios que no se llegaron a guardar. Si salís ahora, se pierden.";
    if (lista?.hayCambiosSinGuardar && !(await confirmar(sinGuardar, "Salir igual"))) return;
    await cerrarSesion();
    location.reload();
  }

  function cambiarSesion(cambios) {
    if (Object.entries(cambios).every(([campo, valor]) => sesion[campo] === valor)) return;
    sesion = { ...sesion, ...cambios };
    guardarSesion(sesion);
    cuenta.ponerSesion(sesion);
  }

  // Si a esta persona la borraron, se le cierra la sesión; y se repasa su rol.
  leerAccesoPublicado()
    .then(async (acceso) => {
      const usuarios = usuariosDe(acceso);
      if (!usuarios.length) return;
      if (!usuarios.some((usuario) => usuario.clave === sesion.clave)) {
        await cerrarSesion(`${sesion.nombre} ya no está en Changuito: pedile a ${nombreVisible(administrador(acceso))} que te vuelva a sumar.`);
        location.reload();
        return;
      }
      cambiarSesion({
        admin: esAdministrador(acceso, sesion.clave),
        adminNombre: nombreVisible(administrador(acceso)),
      });
      mostrarPersonas(acceso);
    })
    .catch(() => {
      // Sin conexión: se revisa la próxima vez.
    });

  // --- Carga inicial y mantenerse al día ---------------------------------------------

  Promise.all([verLista(sesion.lista), preciosAlDia]).then((alDia) => {
    lector.reanudar();
    if (lector.actualizandoTodo) actualizarPrecios({ sola: true }); // La pidió antes de recargar.
    if (alDia.every(Boolean)) alEstarAlDia();
  });

  function alEstarAlDia() {
    if (idListaVista !== sesion.lista) return; // La lista de otra persona se completa en su dispositivo.
    cargarLinksEncontrados();
    actualizarUnaVezPorDia();
  }

  let ultimoRefresco = Date.now();
  async function refrescar(evento) {
    const recien = Date.now() - ultimoRefresco < ESPERA_ENTRE_REFRESCOS;
    if (document.hidden || (recien && evento?.type !== "online")) return;
    if (producto.abierto || !lista?.datos) return;
    ultimoRefresco = Date.now();
    try {
      if (lista.hayCambiosSinGuardar) await lista.reintentar();
      else await lista.refrescar();
      if (await precios.cargar()) mostrarPrecios();
      ocultarBanda("cargar");
      alEstarAlDia();
    } catch (error) {
      if (!(error instanceof ErrorDeRed)) mostrarErrorDeGitHub(error, "cargar");
    }
  }
  window.addEventListener("focus", refrescar);
  window.addEventListener("online", refrescar);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) lista?.guardarAhora();
    else refrescar();
  });
  setInterval(() => refrescar(), REFRESCO);
}
