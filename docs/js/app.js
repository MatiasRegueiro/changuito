// Changuito: arranque de la app y coordinación entre pantalla y datos.

import { Lista, Precios } from "./almacen.js";
import { administrador, esAdministrador, listaDe, nombreVisible, usuariosDe } from "./cifrado.js";
import { LectorDePrecios } from "./corridas.js";
import { NOMBRE_TIENDA } from "./enlaces.js";
import { ErrorDeRed, ErrorDeToken, GitHub, rutaDeLista } from "./github.js";
import {
  comparaConDia,
  descripcion,
  nuevoId,
  ordenAlfabetico,
  pestaniaDeProducto,
  productosDePestania,
  siguienteCategoria,
  siguienteProducto,
} from "./modelo.js";
import { estadoDePrecios, linksDeDiaEncontrados } from "./precios.js";
import { guardarPreferencia, leerPreferencia } from "./preferencias.js";
import { cerrarSesion, guardarSesion, leerAccesoPublicado, leerAviso, leerSesion } from "./sesion.js";
import { formatearFechaCon, formatearFechaCorta, plural } from "./texto.js";
import { mostrarAcceso, mostrarConfiguracion } from "./ui/acceso.js";
import { DialogoCarrito } from "./ui/carrito.js";
import { DialogoCategorias } from "./ui/categorias.js";
import { DialogoCuenta } from "./ui/cuenta.js";
import { $, $$, avisar, confirmar, crear } from "./ui/dom.js";
import { VistaLista } from "./ui/lista.js";
import { DialogoPestania } from "./ui/pestanias.js";
import { DialogoProducto } from "./ui/producto.js";

const REFRESCO = 2 * 60_000;
const ESPERA_ENTRE_REFRESCOS = 5000;

conectarTema();
iniciar();

async function iniciar() {
  if (document.documentElement.hasAttribute("data-en-marco")) return;
  const sesion = leerSesion();
  if (sesion) {
    abrirAplicacion(sesion);
    return;
  }
  let acceso;
  try {
    acceso = await leerAccesoPublicado();
  } catch {
    mostrarAcceso({}, entrar, "No se pudo cargar la página completa. Revisá Internet y recargá.");
    return;
  }
  if (usuariosDe(acceso).length) mostrarAcceso(acceso, entrar, leerAviso());
  else mostrarConfiguracion(entrar);
}

function entrar(sesion) {
  guardarSesion(sesion);
  abrirAplicacion(sesion);
}

// --- Tema claro / oscuro -------------------------------------------------------------

function conectarTema() {
  const raiz = document.documentElement;
  const pintar = () => {
    for (const boton of $$(".cambiar-tema")) {
      const oscuro = raiz.dataset.tema === "oscuro";
      boton.setAttribute("aria-pressed", String(oscuro));
      boton.title = oscuro ? "Pasar al modo claro" : "Pasar al modo oscuro";
    }
  };
  for (const boton of $$(".cambiar-tema")) {
    boton.addEventListener("click", () => {
      raiz.dataset.tema = raiz.dataset.tema === "oscuro" ? "claro" : "oscuro";
      guardarPreferencia("tema", raiz.dataset.tema);
      pintar();
    });
  }
  pintar();
}

// --- La aplicación ------------------------------------------------------------------

function abrirAplicacion(sesionInicial) {
  let sesion = sesionInicial;
  $("#pantalla-lista").hidden = false;
  $("#nombre-usuario").textContent = sesion.nombre;
  $("#abrir-cuenta").setAttribute("aria-label", `Ajustes (${sesion.nombre})`);
  const github = new GitHub(sesion.token);
  /** Copia en esta compu de lo último leído de GitHub, para abrir al instante. */
  const memoria = (clave) => ({
    leer: () => leerPreferencia(`copia:${clave}`, null),
    guardar: (valor) => guardarPreferencia(`copia:${clave}`, valor),
  });
  const precios = new Precios({ github, repo: sesion.repoDatos, memoria: memoria("precios") });
  precios.usarCopia();
  const lector = new LectorDePrecios({ github, repo: sesion.repoDatos, precios });
  // Si no se pueden leer los precios, la lista se muestra igual (sin precios).
  const preciosIniciales = precios.cargar().catch(() => false);
  preciosIniciales.then((cambiaron) => {
    if (cambiaron && lista?.datos) {
      vista.redibujar();
      mostrarEstadoDePrecios();
    }
  });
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
    pestaniaElegida: () => mostrarEstadoDePrecios(),
    desmarcarTodo: () => desmarcar(false),
    desmarcarUrgentes: () => desmarcar(true),
    // Primero se cargan los que el lector ya encontró; el resto se busca al actualizar.
    buscarEnDia: () => actualizarPrecios(completarLinksDeDia()),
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
    // Las cantidades son de cada compu, por lista (no se guardan en la lista).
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
  const dialogoPestania = new DialogoPestania({ lista, al: { elegir: (id) => vista.elegirPestania(id) } });
  const cuenta = new DialogoCuenta({
    sesion,
    github,
    al: {
      tokenNuevo(token) {
        // Lo más simple y seguro: guardar la sesión con el token nuevo y recargar.
        sesion = { ...sesion, token };
        guardarSesion(sesion);
        location.reload();
      },
      rol: (admin, adminNombre) => actualizarRol(admin, adminNombre),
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
        if (!lista?.datos || !hacer({ tipo: "orden", orden: alfabetico ? "alfabetico" : "libre" })) return;
        avisar(
          alfabetico
            ? "Listo: categorías y productos se ordenan alfabéticamente."
            : "Orden libre: acomodá categorías y productos arrastrándolos.",
        );
      },
    },
  });

  // --- Ver una lista (la propia o la de otra persona) --------------------------------

  /** Muestra la lista `idLista`. Antes guarda lo pendiente de la anterior. */
  async function verLista(idLista) {
    const anterior = lista;
    if (anterior) {
      await anterior.guardarAhora();
      if (anterior.hayCambiosSinGuardar) {
        avisar("Los últimos cambios todavía no se guardaron: revisá la conexión y probá de nuevo.");
        $("#ver-lista").value = idListaVista;
        return;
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
    });
    conectarLista(nueva);
    lista = nueva;
    for (const dialogo of [producto, categorias, dialogoPestania]) dialogo.ponerLista(nueva);
    vista.ponerLista(idLista);
    $("#ver-lista-caja").classList.toggle("ajena", idLista !== sesion.lista);
    // Si hay una copia en esta compu, se muestra ya y se puede usar; los cambios
    // de GitHub se suman cuando llegan. Si no, no se puede tocar hasta que cargue.
    const zonas = [$("#contenido"), $(".fila-pestanias"), $(".barra-lista")];
    const conCopia = nueva.usarCopia();
    if (conCopia) {
      vista.mostrar(nueva.datos, precios);
      mostrarEstadoDePrecios();
    } else {
      for (const zona of zonas) zona.inert = true;
      $("#estado-precios").textContent = "Cargando…";
    }
    try {
      const { descartados, cambio } = await nueva.cargar();
      if (lista !== nueva) return; // Mientras cargaba, se eligió otra lista.
      if (descartados) avisar(`Se ignoraron ${plural(descartados, "dato dañado", "datos dañados")} de la lista.`);
      if (!cambio && conCopia) {
        ocultarBanda("cargar");
        return;
      }
    } catch (error) {
      if (lista !== nueva) return;
      if (!conCopia) $("#estado-precios").textContent = "";
      mostrarErrorDeGitHub(error, "cargar");
      return;
    }
    for (const zona of zonas) zona.inert = false;
    ocultarBanda("cargar");
    vista.mostrar(nueva.datos, precios);
    mostrarEstadoDePrecios();
  }

  function conectarLista(observada) {
    const esLaActual = () => observada === lista;
    observada.addEventListener("cambio", (evento) => {
      if (!esLaActual()) return;
      vista.mostrar(observada.datos, precios);
      if (categorias.abierto) categorias.actualizar();
      if (evento.detail.origen === "remoto") avisar("La lista se actualizó con cambios de otra compu.");
      mostrarEstadoDePrecios();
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

  $("#actualizar-precios").addEventListener("click", () => actualizarPrecios());

  /**
   * Actualiza todos los precios; de paso, el lector busca en Día los productos
   * de Carrefour. `yaCargados`: links de Día que se acaban de cargar (se suman
   * al aviso del final).
   */
  function actualizarPrecios(yaCargados = []) {
    if (yaCargados.length) avisarLinksDeDia(yaCargados);
    if (lector.actualizandoTodo) return;
    lector.actualizarTodo().then(
      () => {
        const cargados = [...yaCargados, ...completarLinksDeDia()];
        if (cargados.length) avisarLinksDeDia(cargados, "Precios actualizados. ");
        else avisar("Precios actualizados.");
      },
      (error) => mostrarErrorDeGitHub(error, "precios"),
    );
  }

  /**
   * Carga en la lista los links de Día que encontró el lector (por código de
   * barras) para productos de Carrefour que no tenían. Devuelve los cambios
   * hechos: [{ id, dia }].
   */
  function completarLinksDeDia() {
    if (!lista?.datos) return [];
    const datos = lista.datos;
    const productos = datos.productos.filter((p) => comparaConDia(pestaniaDeProducto(datos, p)));
    const cambios = linksDeDiaEncontrados(productos, precios.actual);
    return cambios.length && hacer({ tipo: "completarDia", cambios }) ? cambios : [];
  }

  function avisarLinksDeDia(cambios, prefijo = "") {
    const cuantos = plural(cambios.length, "producto");
    avisar(`${prefijo}Se encontraron en Día ${cuantos} de Carrefour.`, {
      // Deshacer quita solo esos links (lo demás del producto queda como está).
      accion: () => {
        for (const { id, dia } of cambios) {
          const producto = lista.datos.productos.find((p) => p.id === id);
          if (producto?.dia === dia) hacer({ tipo: "producto", producto: { ...producto, dia: "" } });
        }
      },
    });
  }
  lector.addEventListener("estado", mostrarEstadoDePrecios);
  lector.addEventListener("precios", () => {
    vista.redibujar();
    mostrarEstadoDePrecios();
  });

  function mostrarEstadoDePrecios() {
    const boton = $("#actualizar-precios");
    const actualizando = lector.actualizandoTodo;
    boton.disabled = actualizando;
    boton.classList.toggle("actualizando", actualizando);
    $("span", boton).textContent = actualizando ? "Actualizando…" : "Actualizar precios";
    // Resumido debajo del botón; el texto completo, al pasar el mouse.
    const estado = $("#estado-precios");
    const poner = (corto, completo = corto) => {
      estado.textContent = corto;
      estado.title = completo;
    };
    const pestania = lista?.datos && pestaniaActual();
    let fallidos = [];
    if (!pestania) {
      poner("");
    } else if (actualizando) {
      poner("Consultando las tiendas…", "Consultando las tiendas: tarda alrededor de un minuto.");
    } else if (!pestania.tienda) {
      poner("Sin tienda online", `${pestania.nombre} no tiene tienda online: no muestra precios.`);
    } else {
      const resultado = estadoDePrecios(productosDePestania(lista.datos, pestania.id), precios.actual);
      const actualizado = precios.actual.actualizado;
      const tienda = NOMBRE_TIENDA[pestania.tienda];
      if (!resultado.conLink) {
        poner(`Sin links de ${tienda}`, `Para ver precios, agregá el link de ${tienda} a los productos.`);
      } else if (!actualizado) {
        poner("Sin consultar", "Los precios todavía no se consultaron.");
      } else {
        const { conError } = resultado;
        poner(
          `${formatearFechaCorta(actualizado)}${conError ? ` · ${conError} sin actualizar` : ""}`,
          `Precios ${formatearFechaCon(actualizado)}` +
            (conError ? `, ${plural(conError, "no se pudo actualizar", "no se pudieron actualizar")}.` : "."),
        );
        fallidos = resultado.fallidos;
      }
    }
    mostrarFallidos(fallidos);
    carrito.actualizar();
  }

  /** Ícono al lado del estado: al pasar el mouse (o tocarlo), cuáles no se pudieron actualizar. */
  function mostrarFallidos(fallidos) {
    const caja = $("#fallidos");
    caja.hidden = fallidos.length === 0;
    if (caja.hidden) caja.classList.remove("abierto");
    const detalle = $("#detalle-fallidos");
    detalle.replaceChildren(
      crear("span", { clase: "dp-titulo", texto: "No se pudieron actualizar:" }),
      ...fallidos.map(({ producto, tienda, error }) => {
        const item = crear("button", { clase: "fallido", atributos: { type: "button" } });
        item.dataset.id = producto.id;
        item.append(
          crear("span", { clase: "fallido-nombre", texto: `${descripcion(producto)} (${NOMBRE_TIENDA[tienda]})` }),
          crear("span", { clase: "fallido-error", texto: error }),
        );
        return item;
      }),
    );
  }

  function cerrarFallidos() {
    $("#fallidos").classList.remove("abierto");
    $(".ver-fallidos").setAttribute("aria-expanded", "false");
  }

  $(".ver-fallidos").addEventListener("click", () => {
    const abierto = $("#fallidos").classList.toggle("abierto");
    $(".ver-fallidos").setAttribute("aria-expanded", String(abierto));
  });
  $("#detalle-fallidos").addEventListener("click", (evento) => {
    const item = evento.target.closest(".fallido");
    if (!item) return;
    cerrarFallidos();
    vista.senalar(item.dataset.id);
  });
  document.addEventListener("click", (evento) => {
    if (!evento.target.closest?.("#fallidos")) cerrarFallidos();
  });
  document.addEventListener("keydown", (evento) => {
    if (evento.key === "Escape") cerrarFallidos();
  });

  // --- Errores de conexión o de token: una banda arriba de la lista -------------------

  let bandaActual = "";
  function mostrarErrorDeGitHub(error, origen) {
    const banda = $("#banda");
    const boton = $("button", banda);
    bandaActual = origen;
    if (error instanceof ErrorDeToken && !sesion.admin) {
      const quien = sesion.adminNombre || "quien administra Changuito";
      $("p", banda).textContent = `${error.message} Avisale a ${quien} para que cargue uno nuevo.`;
      boton.hidden = true;
      banda.hidden = false;
      return;
    }
    if (error instanceof ErrorDeToken) {
      $("p", banda).textContent =
        `${error.message} Creá uno nuevo (paso 3 de la guía) y cargalo en Ajustes → Token de GitHub.`;
      boton.textContent = "Cargar token nuevo";
      boton.onclick = () => cuenta.abrir({ seccion: "token" });
    } else {
      const prefijo = origen === "guardar" ? "No se pudieron guardar los últimos cambios. " : "";
      $("p", banda).textContent = `${prefijo}${error.message}`;
      boton.textContent = "Reintentar";
      boton.onclick = () => {
        ocultarBanda(origen);
        if (origen === "guardar") lista.reintentar();
        else if (origen === "cargar") verLista(idListaVista);
        else $("#actualizar-precios").click();
      };
    }
    boton.hidden = false;
    banda.hidden = false;
  }

  function ocultarBanda(origen) {
    if (bandaActual === origen) $("#banda").hidden = true;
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

  function actualizarRol(admin, adminNombre) {
    if (admin === sesion.admin && adminNombre === sesion.adminNombre) return;
    sesion = { ...sesion, admin, adminNombre };
    guardarSesion(sesion);
    cuenta.ponerSesion(sesion);
  }

  // Si a esta persona la borraron, se le cierra la sesión; y se repasa su rol.
  leerAccesoPublicado()
    .then((acceso) => {
      const usuarios = usuariosDe(acceso);
      if (!usuarios.length) return;
      if (!usuarios.some((usuario) => usuario.clave === sesion.clave)) {
        cerrarSesion(`${sesion.nombre} ya no está en Changuito: pedile a ${nombreVisible(administrador(acceso))} que te vuelva a sumar.`);
        location.reload();
        return;
      }
      actualizarRol(esAdministrador(acceso, sesion.clave), nombreVisible(administrador(acceso)));
      mostrarPersonas(acceso);
    })
    .catch(() => {
      // Sin conexión: se revisa la próxima vez.
    });

  // --- Carga inicial y mantenerse al día con otras compus -----------------------------

  verLista(sesion.lista).then(() => lector.reanudar());

  let ultimoRefresco = Date.now();
  async function refrescar() {
    if (document.hidden || Date.now() - ultimoRefresco < ESPERA_ENTRE_REFRESCOS) return;
    if (producto.abierto || !lista?.datos) return;
    ultimoRefresco = Date.now();
    try {
      await lista.refrescar();
      if (await precios.cargar()) {
        vista.redibujar();
        mostrarEstadoDePrecios();
      }
      ocultarBanda("cargar");
    } catch (error) {
      if (!(error instanceof ErrorDeRed)) mostrarErrorDeGitHub(error, "cargar");
    }
  }
  window.addEventListener("focus", refrescar);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) lista?.guardarAhora();
    else refrescar();
  });
  setInterval(refrescar, REFRESCO);
  window.addEventListener("online", () => {
    if (lista?.error) lista.reintentar();
  });
  window.addEventListener("beforeunload", (evento) => {
    if (lista?.hayCambiosSinGuardar) {
      lista.guardarAhora();
      evento.preventDefault();
    }
  });
}
