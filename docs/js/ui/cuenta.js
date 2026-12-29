// Diálogo "Ajustes": tema, orden de la lista (alfabético o libre), cambiar la
// contraseña y salir. La persona administradora además ve a todas las personas,
// puede sumar perfiles (con una lista vacía o una copia de la suya), ponerles
// una contraseña nueva, eliminarlos (con su lista) y reemplazar el token de GitHub.

import {
  abrirAcceso,
  administrador,
  agregarUsuario,
  cambiarContrasenia,
  cambiarToken,
  esAdministrador,
  listaDe,
  nombreVisible,
  nuevoIdDeLista,
  quitarUsuario,
  usuariosDe,
  validarContrasenia,
  validarToken,
} from "../cifrado.js";
import { GitHub, NoEncontrado, rutaDeLista } from "../github.js";
import { copiaDesmarcada, datosVacios, validarDatos } from "../modelo.js";
import { PROGRAMAS } from "../precios.js";
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import { enConsola, ponerEnConsola } from "../registro.js";
import { guardarAcceso, leerAcceso } from "../sesion.js";
import { abrirDialogo, mostrarError, prepararDialogo } from "./dialogos.js";
import { $, $$, crear } from "./dom.js";

// El repositorio de la página es público: el historial no dice quién hizo qué.
const MENSAJE = "Acceso actualizado";
const LUGAR_MINIMO = 90; // px debajo del título de una sección para que se note que se abrió.

export class DialogoCuenta {
  #dialogo = $("#dialogo-cuenta");
  #sesion;
  #github;
  #al;
  #porEliminar = null; // { clave, nombre } de la persona, mientras se pide la contraseña.

  /**
   * `al.tokenNuevo(token)` se llama al reemplazar el token,
   * `al.rol(admin, adminNombre)` cuando se sabe quién administra,
   * `al.personas(acceso)` cuando se lee o cambia la lista de personas,
   * `al.ajustesDeLista()` devuelve { alfabetico, programas, de } de la lista que
   * se ve (o null si no cargó), `al.ponerOrden(alfabetico)` y
   * `al.ponerProgramas(programas)` los cambian, `al.informe()` devuelve el texto
   * de Diagnóstico y `al.salir()` cierra la sesión.
   */
  constructor({ sesion, github, al }) {
    this.#sesion = sesion;
    this.#github = github;
    this.#al = al;
    prepararDialogo(this.#dialogo);
    $("#orden-alfabetico").addEventListener("change", (evento) => {
      this.#al.ponerOrden(evento.target.checked);
      this.#mostrarAjustesDeLista();
    });
    $("#programas").append(...Object.keys(PROGRAMAS).map(casillaDePrograma));
    $("#programas").addEventListener("change", () => {
      const elegidos = $$("input:checked", $("#programas")).map(({ value }) => value);
      this.#al.ponerProgramas(elegidos);
    });
    $("#tema").addEventListener("change", (evento) => {
      guardarPreferencia("tema", evento.target.value || undefined);
      window.dispatchEvent(new Event("changuito:tema")); // Lo aplica inicio.js.
    });
    $("#salir").addEventListener("click", () => this.#al.salir());
    for (const seccion of $$("details", this.#dialogo)) {
      seccion.addEventListener("toggle", () => seccion.open && this.#acercar(seccion));
    }
    this.#conectarDiagnostico();
    this.#alEnviar("#form-contrasenia", () => this.#cambiarContrasenia());
    this.#alEnviar("#form-persona", () => this.#agregarPersona());
    this.#alEnviar("#form-clave-ajena", () => this.#cambiarContraseniaAjena());
    this.#alEnviar("#form-token", () => this.#reemplazarToken());
    this.#alEnviar("#form-eliminar", () => this.#eliminarPersona());
    $("#no-eliminar").addEventListener("click", () => this.#preguntarAntesDeEliminar(null));
    $("#lista-personas").addEventListener("click", ({ target }) => {
      if (target.dataset.clave) this.#preguntarAntesDeEliminar({ ...target.dataset });
    });
  }

  /** Si una sección se abre tan abajo que no se ve lo que tiene, la acerca. */
  #acercar(seccion) {
    const lugar = this.#dialogo.getBoundingClientRect().bottom - $("summary", seccion).getBoundingClientRect().bottom;
    if (lugar < LUGAR_MINIMO) seccion.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  /** El informe (se arma al abrir la sección) y el modo detallado, con su marca a la vista. */
  #conectarDiagnostico() {
    const texto = $("#informe");
    $("#seccion-diagnostico").addEventListener("toggle", ({ target }) => {
      if (target.open) texto.value = this.#al.informe();
    });
    $("#copiar-informe").addEventListener("click", async () => {
      texto.value = this.#al.informe();
      try {
        await navigator.clipboard.writeText(texto.value);
        this.#mensaje("", "Informe copiado.");
      } catch {
        texto.select(); // Sin permiso para copiar: queda elegido, para copiarlo a mano.
        this.#mensaje("El navegador no dejó copiarlo. Quedó seleccionado: copialo a mano.", "");
      }
    });
    const mostrar = () => {
      $("#en-consola").checked = enConsola();
      $("#marca-consola").hidden = !enConsola();
    };
    const poner = (activo) => {
      ponerEnConsola(activo);
      mostrar();
    };
    $("#en-consola").addEventListener("change", ({ target }) => poner(target.checked));
    $("#marca-consola button").addEventListener("click", () => poner(false));
    mostrar();
  }

  abrir({ seccion = null } = {}) {
    $("#cuenta-nombre").textContent = this.#sesion.nombre;
    this.#mensaje("", "");
    this.#limpiar();
    for (const detalles of $$("details", this.#dialogo)) {
      detalles.open = detalles.querySelector(`#form-${seccion}`) !== null;
    }
    this.#mostrarOpcionesDeAdmin(this.#sesion.admin === true);
    this.#mostrarAjustesDeLista();
    $("#tema").value = leerPreferencia("tema", "");
    abrirDialogo(this.#dialogo);
    this.#cargarPersonas();
  }

  #limpiar() {
    for (const formulario of $$("form", this.#dialogo)) formulario.reset();
    this.#preguntarAntesDeEliminar(null);
    // Para que el navegador sepa de quién es la contraseña que se escribe.
    for (const campo of $$('[name="usuario"]', this.#dialogo)) campo.value = this.#sesion.nombre;
  }

  /** El orden y las tarjetas son de cada lista: se ven igual en todos los dispositivos. */
  #mostrarAjustesDeLista() {
    const ajustes = this.#al.ajustesDeLista();
    const deQuien = ajustes?.de ? ` (lista de ${ajustes.de})` : "";
    const programas = $("#programas");
    programas.disabled = !ajustes;
    for (const casilla of $$("input", programas)) {
      casilla.checked = ajustes?.programas?.includes(casilla.value) ?? true;
    }
    $("#programas-ayuda").textContent =
      `Las promos que piden una tarjeta o un programa se tienen en cuenta solo si lo marcás${deQuien}.`;
    const casilla = $("#orden-alfabetico");
    casilla.disabled = !ajustes;
    casilla.checked = ajustes?.alfabetico ?? true;
    $("#orden-ayuda").textContent = (casilla.checked
      ? "Si lo desactivás, acomodás categorías y productos arrastrándolos"
      : "Acomodá categorías y productos arrastrándolos") + `${deQuien}.`;
  }

  ponerSesion(sesion) {
    this.#sesion = sesion;
  }

  #mostrarOpcionesDeAdmin(admin) {
    for (const seccion of $$("[data-solo-admin]", this.#dialogo)) seccion.hidden = !admin;
  }

  #alEnviar(selector, tarea) {
    const formulario = $(selector, this.#dialogo);
    formulario.addEventListener("submit", (evento) => {
      evento.preventDefault();
      this.#trabajar($('button[type="submit"]', formulario), tarea, formulario);
    });
  }

  async #trabajar(boton, tarea, formulario = null) {
    this.#mensaje("", "");
    const etiqueta = boton.textContent;
    boton.disabled = true;
    if (formulario) boton.textContent = "Un momento…"; // Comprobar la contraseña lleva un segundo.
    try {
      const listo = await tarea();
      this.#mensaje("", listo);
      if (listo) this.#limpiar();
    } catch (error) {
      this.#mensaje(error.message, "");
    } finally {
      boton.disabled = false;
      boton.textContent = etiqueta;
    }
  }

  #mensaje(error, ok) {
    mostrarError(this.#dialogo, error);
    const aviso = $(".aviso-ok", this.#dialogo);
    aviso.textContent = ok;
    aviso.hidden = !ok;
    if (ok) aviso.scrollIntoView({ block: "nearest" });
  }

  /** Lee acceso.json al día: actualiza el rol y la lista de personas. */
  async #cargarPersonas() {
    const lista = $("#lista-personas");
    let acceso;
    try {
      ({ acceso } = await leerAcceso(this.#github, this.#sesion.repoSitio));
    } catch (error) {
      lista.replaceChildren(crear("li", { clase: "ayuda", texto: `No se pudo leer la lista: ${error.message}` }));
      return;
    }
    const admin = esAdministrador(acceso, this.#sesion.clave);
    this.#mostrarOpcionesDeAdmin(admin);
    this.#al.rol(admin, nombreVisible(administrador(acceso)));
    this.#al.personas(acceso);
    const claveAdmin = administrador(acceso)?.clave;
    const otras = usuariosDe(acceso).filter((usuario) => usuario.clave !== this.#sesion.clave);
    $("#seccion-clave-ajena").hidden = otras.length === 0;
    $("#ajena-persona").replaceChildren(
      ...otras.map((usuario) => crear("option", { texto: nombreVisible(usuario), atributos: { value: usuario.clave } })),
    );
    lista.replaceChildren(
      ...usuariosDe(acceso).map((usuario) => {
        const fila = crear("li");
        fila.append(crear("span", { texto: nombreVisible(usuario) }));
        const notas = [
          usuario.clave === this.#sesion.clave ? "vos" : "",
          usuario.clave === claveAdmin ? "administra" : "",
        ].filter(Boolean);
        if (notas.length) fila.append(crear("span", { clase: "ayuda", texto: `(${notas.join(", ")})` }));
        if (usuario.clave !== this.#sesion.clave) {
          const boton = crear("button", {
            clase: "enlace enlace-peligro",
            texto: "Eliminar",
            atributos: { type: "button", "aria-label": `Eliminar a ${nombreVisible(usuario)}` },
          });
          boton.dataset.clave = usuario.clave;
          boton.dataset.nombre = nombreVisible(usuario);
          fila.append(boton);
        }
        return fila;
      }),
    );
  }

  /**
   * Lee acceso.json, comprueba la contraseña (y, si hace falta, que sea la
   * persona administradora), aplica `cambio(acceso, token)` y lo guarda.
   */
  async #modificarAcceso({ contrasenia, cambio, soloAdmin, github = this.#github }) {
    const { acceso, sha } = await leerAcceso(github, this.#sesion.repoSitio);
    if (soloAdmin && !esAdministrador(acceso, this.#sesion.clave)) {
      throw new Error(`Solo ${nombreVisible(administrador(acceso))} puede hacer esto.`);
    }
    const { token } = await abrirAcceso(acceso, this.#sesion.clave, contrasenia);
    await cambio(acceso, token);
    await guardarAcceso(github, this.#sesion.repoSitio, acceso, sha, MENSAJE);
  }

  async #cambiarContrasenia() {
    const nueva = validarContrasenia($("#cuenta-nueva").value, $("#cuenta-repetir").value);
    await this.#modificarAcceso({
      contrasenia: $("#cuenta-actual").value,
      cambio: (acceso, token) => cambiarContrasenia(acceso, token, this.#sesion.clave, nueva),
    });
    return "Listo: la próxima vez entrá con la contraseña nueva.";
  }

  async #agregarPersona() {
    const nombre = $("#persona-nombre").value;
    const clave = $("#persona-clave").value;
    const copiar = $("#persona-copia").checked;
    const lista = nuevoIdDeLista();
    let creada = false;
    try {
      await this.#modificarAcceso({
        contrasenia: $("#persona-mia").value,
        cambio: async (acceso, token) => {
          // Primero se valida la persona; la lista se crea antes de darle acceso.
          await agregarUsuario(acceso, token, nombre, clave, { lista });
          await this.#crearLista(lista, copiar, nombre);
          creada = true;
        },
        soloAdmin: true,
      });
    } catch (error) {
      // Si no se pudo dar el acceso, la lista nueva no le sirve a nadie.
      if (creada) await this.#borrarLista(lista, nombre).catch(() => {});
      throw error;
    }
    await this.#cargarPersonas();
    return "Listo: ya puede entrar (puede tardar un par de minutos en funcionar).";
  }

  /** Quien administra le pone una contraseña nueva a otra persona (si se la olvidó). */
  async #cambiarContraseniaAjena() {
    const select = $("#ajena-persona");
    const clave = select.value;
    const nombre = select.selectedOptions[0]?.textContent ?? "";
    if (!clave) throw new Error("Elegí a la persona.");
    const nueva = validarContrasenia($("#ajena-clave").value);
    await this.#modificarAcceso({
      contrasenia: $("#ajena-mia").value,
      cambio: (acceso, token) => cambiarContrasenia(acceso, token, clave, nueva),
      soloAdmin: true,
    });
    return `Listo: ${nombre} ya puede entrar con la contraseña nueva (puede tardar un par de minutos).`;
  }

  /** Crea el archivo de la lista de una persona nueva: vacía o copia de la propia. */
  async #crearLista(id, copiar, nombre) {
    const github = this.#github;
    const { repoDatos } = this.#sesion;
    let datos = datosVacios();
    if (copiar) {
      try {
        const propia = await github.leer(repoDatos, rutaDeLista(this.#sesion.lista));
        datos = copiaDesmarcada(validarDatos(propia.contenido).datos);
      } catch (error) {
        if (!(error instanceof NoEncontrado)) throw error;
      }
    }
    await github.guardar(repoDatos, rutaDeLista(id), datos, null, `Lista nueva de ${nombre}`);
  }

  /** Muestra el formulario para eliminar a `persona` ({ clave, nombre }); con null, lo esconde. */
  #preguntarAntesDeEliminar(persona) {
    this.#porEliminar = persona;
    $("#form-eliminar").hidden = !persona;
    if (!persona) return;
    this.#mensaje("", "");
    $("#eliminar-pregunta").textContent =
      `¿Eliminar a ${persona.nombre}? Se elimina también su lista. No va a poder volver a entrar, y si ` +
      "tiene Changuito abierto, se le cierra la próxima vez que lo abra.";
    $("#eliminar-mia").focus();
  }

  async #eliminarPersona() {
    const { clave, nombre } = this.#porEliminar;
    let lista = null;
    await this.#modificarAcceso({
      contrasenia: $("#eliminar-mia").value,
      cambio: (acceso) => {
        lista = listaDe(usuariosDe(acceso).find((usuario) => usuario.clave === clave));
        quitarUsuario(acceso, clave);
      },
      soloAdmin: true,
    });
    if (lista) await this.#borrarLista(lista, nombre);
    await this.#cargarPersonas();
    return `Listo: se eliminó a ${nombre}. Si no querés que pueda seguir usando el token que ya tenía, reemplazalo acá abajo.`;
  }

  async #borrarLista(id, nombre) {
    const ruta = rutaDeLista(id);
    try {
      const { sha } = await this.#github.leer(this.#sesion.repoDatos, ruta);
      await this.#github.borrar(this.#sesion.repoDatos, ruta, sha, `Lista de ${nombre} eliminada`);
    } catch (error) {
      if (!(error instanceof NoEncontrado)) throw error; // Nunca se creó: nada que borrar.
    }
  }

  async #reemplazarToken() {
    const token = validarToken($("#token-nuevo").value);
    // Se usa el token nuevo para todo: el viejo puede haber vencido.
    await this.#modificarAcceso({
      contrasenia: $("#token-mia").value,
      cambio: (acceso) => cambiarToken(acceso, token),
      soloAdmin: true,
      github: new GitHub(token),
    });
    this.#al.tokenNuevo(token);
    return "Listo: se guardó el token nuevo.";
  }
}

function casillaDePrograma(programa) {
  const etiqueta = crear("label", { clase: "casilla-opcion" });
  etiqueta.append(crear("input", { atributos: { type: "checkbox", value: programa } }), programa);
  return etiqueta;
}
