// Changuito: arranque de la app y coordinación entre pantalla y datos.

import { Lista, Precios } from "./almacen.js";
import { administrador, esAdministrador, nombreVisible, usuariosDe } from "./cifrado.js";
import { LectorDePrecios } from "./corridas.js";
import { ErrorDeRed, ErrorDeToken, GitHub } from "./github.js";
import { descripcion } from "./modelo.js";
import { estadoDePrecios } from "./precios.js";
import { guardarPreferencia } from "./preferencias.js";
import { cerrarSesion, guardarSesion, leerAccesoPublicado, leerAviso, leerSesion } from "./sesion.js";
import { formatearFecha, plural } from "./texto.js";
import { mostrarAcceso, mostrarConfiguracion } from "./ui/acceso.js";
import { DialogoCategorias } from "./ui/categorias.js";
import { DialogoCuenta } from "./ui/cuenta.js";
import { $, $$, avisar, confirmar } from "./ui/dom.js";
import { VistaLista } from "./ui/lista.js";
import { DialogoProducto } from "./ui/producto.js";

const REFRESCO = 2 * 60_000;
const ESPERA_ENTRE_REFRESCOS = 5000;

conectarTema();
iniciar();

async function iniciar() {
  if (document.documentElement.hasAttribute("data-en-marco")) return;
  const sesion = leerSesion();
  if (sesion) {
    abrirLista(sesion);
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
  abrirLista(sesion);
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

// --- La lista --------------------------------------------------------------------------

async function abrirLista(sesionInicial) {
  let sesion = sesionInicial;
  $("#pantalla-lista").hidden = false;
  const github = new GitHub(sesion.token);
  const lista = new Lista({ github, repo: sesion.repoDatos, usuario: sesion.nombre });
  const precios = new Precios({ github, repo: sesion.repoDatos });
  const lector = new LectorDePrecios({ github, repo: sesion.repoDatos, precios });
  $("#abrir-cuenta").textContent = sesion.nombre;

  const vista = new VistaLista({
    cambiarEstado: (id, estado) => hacer({ tipo: "estado", id, estado }),
    editar: (id) => producto.abrir({ id }),
    agregar: (opciones) => producto.abrir(opciones),
    categorias: () => categorias.abrir(),
    async desmarcarTodo() {
      const marcados = lista.datos.productos.filter((p) => p.estado !== "no_falta");
      if (!marcados.length) return;
      const texto = `¿Desmarcar ${plural(marcados.length, "producto marcado", "productos marcados")}?`;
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
        accion: () => hacer({ tipo: "mover", id, categoria: antes.categoria }) && vista.senalar(id),
      });
    },
  });

  const producto = new DialogoProducto({
    lista,
    precios,
    lector,
    al: {
      guardar(nuevo, esNuevo) {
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
    },
  });

  function hacer(operacion) {
    try {
      lista.hacer(operacion);
      return true;
    } catch (error) {
      avisar(error.message);
      return false;
    }
  }

  // Cambios de la lista (propios o de la otra compu).
  lista.addEventListener("cambio", (evento) => {
    vista.mostrar(lista.datos, precios);
    if (categorias.abierto) categorias.actualizar();
    if (evento.detail.origen === "remoto") avisar("La lista se actualizó con cambios de la otra compu.");
    mostrarEstadoDePrecios();
  });
  lista.addEventListener("rechazadas", (evento) => {
    const [primera] = evento.detail.rechazadas;
    avisar(`Un cambio no se pudo guardar: ${primera.motivo}`, { duracion: 9000 });
  });
  lista.addEventListener("guardado", () => ocultarBanda("guardar"));
  lista.addEventListener("error", (evento) => mostrarErrorDeGitHub(evento.detail.error, "guardar"));

  // Precios.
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
    if (!lista.datos) return;
    const { conLink, conError } = estadoDePrecios(lista.datos, precios.actual);
    const actualizado = precios.actual.actualizado;
    if (actualizando) {
      estado.textContent = "Consultando Carrefour y Día… tarda alrededor de un minuto.";
    } else if (!conLink) {
      estado.textContent = "Para ver precios, agregá el link de Carrefour a los productos.";
    } else if (!actualizado) {
      estado.textContent = "Los precios todavía no se consultaron.";
    } else {
      const errores = conError ? ` · ${plural(conError, "no se pudo actualizar", "no se pudieron actualizar")}` : "";
      estado.textContent = `Precios ${formatearFecha(actualizado)}${errores}`;
    }
  }

  // Errores de conexión o de token: una banda arriba de la lista.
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
        else if (origen === "cargar") location.reload();
        else $("#actualizar-precios").click();
      };
    }
    boton.hidden = false;
    banda.hidden = false;
  }

  function ocultarBanda(origen) {
    if (bandaActual === origen) $("#banda").hidden = true;
  }

  // Barra superior.
  $("#agregar-producto").addEventListener("click", () => producto.abrir());
  $("#abrir-categorias").addEventListener("click", () => categorias.abrir());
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
    })
    .catch(() => {
      // Sin conexión: se revisa la próxima vez.
    });

  // Carga inicial.
  $("#estado-precios").textContent = "Cargando la lista…";
  try {
    const [{ descartados }] = await Promise.all([lista.cargar(), precios.cargar()]);
    if (descartados) avisar(`Se ignoraron ${plural(descartados, "dato dañado", "datos dañados")} de la lista.`);
  } catch (error) {
    $("#estado-precios").textContent = "";
    mostrarErrorDeGitHub(error, "cargar");
    return;
  }
  vista.mostrar(lista.datos, precios);
  mostrarEstadoDePrecios();
  lector.reanudar();

  // Mantenerse al día con la otra compu.
  let ultimoRefresco = Date.now();
  async function refrescar() {
    if (document.hidden || Date.now() - ultimoRefresco < ESPERA_ENTRE_REFRESCOS) return;
    if (producto.abierto) return;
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
    if (document.hidden) lista.guardarAhora();
    else refrescar();
  });
  setInterval(refrescar, REFRESCO);
  window.addEventListener("online", () => {
    if (lista.error) lista.reintentar();
  });
  window.addEventListener("beforeunload", (evento) => {
    if (lista.hayCambiosSinGuardar) {
      lista.guardarAhora();
      evento.preventDefault();
    }
  });
}
