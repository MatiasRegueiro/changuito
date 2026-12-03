// Changuito: arranque de la app y coordinación entre pantalla y datos.

import { Lista, Precios } from "./almacen.js";
import { administrador, esAdministrador, listaDe, nombreVisible, usuariosDe } from "./cifrado.js";
import { LectorDePrecios } from "./corridas.js";
import { NOMBRE_TIENDA } from "./enlaces.js";
import { ErrorDeRed, ErrorDeToken, GitHub, rutaDeLista } from "./github.js";
import { descripcion, nuevoId, productosDePestania } from "./modelo.js";
import { estadoDePrecios } from "./precios.js";
import { guardarPreferencia } from "./preferencias.js";
import { cerrarSesion, guardarSesion, leerAccesoPublicado, leerAviso, leerSesion } from "./sesion.js";
import { formatearFecha, plural } from "./texto.js";
import { mostrarAcceso, mostrarConfiguracion } from "./ui/acceso.js";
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
  $("#abrir-cuenta").textContent = sesion.nombre;
  const github = new GitHub(sesion.token);
  const precios = new Precios({ github, repo: sesion.repoDatos });
  const lector = new LectorDePrecios({ github, repo: sesion.repoDatos, precios });
  // Si no se pueden leer los precios, la lista se muestra igual (sin precios).
  const preciosIniciales = precios.cargar().catch(() => false);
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
    async desmarcarTodo() {
      const pestania = pestaniaActual();
      const marcados = productosDePestania(lista.datos, pestania.id).filter((p) => p.estado !== "no_falta");
      if (!marcados.length) return;
      const texto = `¿Desmarcar ${plural(marcados.length, "producto marcado", "productos marcados")} en ${pestania.nombre}?`;
      if (!(await confirmar(texto, "Desmarcar todo"))) return;
      if (!hacer({ tipo: "estados", cambios: marcados.map(({ id }) => ({ id, estado: "no_falta" })) })) return;
      avisar(`Se ${marcados.length === 1 ? "desmarcó" : "desmarcaron"} ${plural(marcados.length, "producto")}.`, {
        accion: () => hacer({ tipo: "estados", cambios: marcados.map(({ id, estado }) => ({ id, estado })) }),
      });
    },
    mover(id, categoria) {
      const antes = lista.datos.productos.find((p) => p.id === id);
      if (!hacer({ tipo: "mover", id, categoria })) return;
      vista.senalar(id);
      const destino = lista.datos.categorias.find((c) => c.id === categoria);
      avisar(`«${antes.nombre}» pasó a ${destino.nombre}.`, {
        accion: () => hacer({ tipo: "producto", producto: antes }) && vista.senalar(id),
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
    const nueva = new Lista({ github, repo: sesion.repoDatos, ruta: rutaDeLista(idLista), usuario: sesion.nombre });
    conectarLista(nueva);
    lista = nueva;
    for (const dialogo of [producto, categorias, dialogoPestania]) dialogo.ponerLista(nueva);
    vista.ponerLista(idLista);
    $("#ver-lista-caja").classList.toggle("ajena", idLista !== sesion.lista);
    // Mientras carga, no se puede tocar la lista.
    const zonas = [$("#contenido"), $(".fila-pestanias"), $(".barra-lista")];
    for (const zona of zonas) zona.inert = true;
    $("#estado-precios").textContent = "Cargando la lista…";
    try {
      const [{ descartados }] = await Promise.all([nueva.cargar(), preciosIniciales]);
      if (lista !== nueva) return; // Mientras cargaba, se eligió otra lista.
      if (descartados) avisar(`Se ignoraron ${plural(descartados, "dato dañado", "datos dañados")} de la lista.`);
    } catch (error) {
      if (lista !== nueva) return;
      $("#estado-precios").textContent = "";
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

  $("#actualizar-precios").addEventListener("click", () => {
    lector.actualizarTodo().then(
      () => avisar("Precios actualizados."),
      (error) => mostrarErrorDeGitHub(error, "precios"),
    );
  });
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
    const estado = $("#estado-precios");
    const pestania = lista?.datos && pestaniaActual();
    if (!pestania) return;
    const actualizado = precios.actual.actualizado;
    if (actualizando) {
      estado.textContent = "Consultando las tiendas… tarda alrededor de un minuto.";
    } else if (!pestania.tienda) {
      estado.textContent = `${pestania.nombre} no tiene tienda online: no muestra precios.`;
    } else {
      const { conLink, conError } = estadoDePrecios(productosDePestania(lista.datos, pestania.id), precios.actual);
      if (!conLink) {
        estado.textContent = `Para ver precios, agregá el link de ${NOMBRE_TIENDA[pestania.tienda]} a los productos.`;
      } else if (!actualizado) {
        estado.textContent = "Los precios todavía no se consultaron.";
      } else {
        const errores = conError ? `, ${plural(conError, "no se pudo actualizar", "no se pudieron actualizar")}` : "";
        estado.textContent = `Precios ${formatearFecha(actualizado)}${errores}`;
      }
    }
  }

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
        `${error.message} Creá uno nuevo (paso 3 de la guía) y cargalo en Cuenta → Token de GitHub.`;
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
  $("#abrir-categorias").addEventListener("click", () => {
    if (lista?.datos) categorias.abrir(pestaniaActual().id);
  });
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
