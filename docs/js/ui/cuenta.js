// Diálogo "Ajustes": tema, orden de la lista (alfabético o libre), cambiar la
// contraseña y salir. La persona administradora además ve a todas las personas,
// puede sumar perfiles (con una lista vacía o una copia de la suya), ponerles
// una contraseña nueva, borrarlos (con su lista) y reemplazar el token de GitHub.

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
import { guardarPreferencia, leerPreferencia } from "../preferencias.js";
import { guardarAcceso, leerAcceso } from "../sesion.js";
import { $, $$, confirmar, crear, mostrarError, prepararDialogo } from "./dom.js";

export class DialogoCuenta {
  #dialogo = $("#dialogo-cuenta");
  #sesion;
  #github;
  #al;

  /**
   * `al.tokenNuevo(token)` se llama al reemplazar el token,
   * `al.rol(admin, adminNombre)` cuando se sabe quién administra,
   * `al.personas(acceso)` cuando se lee o cambia la lista de personas,
   * `al.orden()` devuelve { alfabetico, de } de la lista que se ve (o null si
   * no cargó), `al.ponerOrden(alfabetico)` lo cambia y `al.salir()` cierra la
   * sesión.
   */
  constructor({ sesion, github, al }) {
    this.#sesion = sesion;
    this.#github = github;
    this.#al = al;
    prepararDialogo(this.#dialogo);
    $("#orden-alfabetico").addEventListener("change", (evento) => {
      this.#al.ponerOrden(evento.target.checked);
      this.#mostrarOrden();
    });
    $("#tema").addEventListener("change", (evento) => {
      guardarPreferencia("tema", evento.target.value || undefined);
      window.dispatchEvent(new Event("changuito:tema")); // Lo aplica inicio.js.
    });
    $("#salir").addEventListener("click", () => this.#al.salir());
    this.#alEnviar("#form-contrasenia", () => this.#cambiarContrasenia());
    this.#alEnviar("#form-persona", () => this.#agregarPersona());
    this.#alEnviar("#form-clave-ajena", () => this.#cambiarContraseniaAjena());
    this.#alEnviar("#form-token", () => this.#reemplazarToken());
    $("#lista-personas").addEventListener("click", (evento) => {
      const boton = evento.target.closest("button");
      if (boton) this.#trabajar(boton, () => this.#borrarPersona(boton.dataset.clave, boton.dataset.nombre));
    });
  }

  abrir({ seccion = null } = {}) {
    $("#cuenta-nombre").textContent = this.#sesion.nombre;
    this.#mensaje("", "");
    this.#limpiar();
    for (const detalles of $$("details", this.#dialogo)) {
      detalles.open = detalles.querySelector(`#form-${seccion}`) !== null;
    }
    this.#mostrarOpcionesDeAdmin(this.#sesion.admin === true);
    this.#mostrarOrden();
    $("#tema").value = leerPreferencia("tema", "");
    this.#dialogo.showModal();
    this.#cargarPersonas();
  }

  #limpiar() {
    for (const formulario of $$("form", this.#dialogo)) formulario.reset();
    // Para que el navegador sepa de quién es la contraseña que se escribe.
    for (const campo of $$('[name="usuario"]', this.#dialogo)) campo.value = this.#sesion.nombre;
  }

  #mostrarOrden() {
    const orden = this.#al.orden();
    const casilla = $("#orden-alfabetico");
    casilla.disabled = !orden;
    casilla.checked = orden?.alfabetico ?? true;
    const deQuien = orden?.de ? ` (lista de ${orden.de})` : "";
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
            texto: "Borrar",
            atributos: { type: "button", "aria-label": `Borrar a ${nombreVisible(usuario)}` },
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
  async #modificarAcceso({ contrasenia, cambio, mensaje, soloAdmin, github = this.#github }) {
    const { acceso, sha } = await leerAcceso(github, this.#sesion.repoSitio);
    if (soloAdmin && !esAdministrador(acceso, this.#sesion.clave)) {
      throw new Error(`Solo ${nombreVisible(administrador(acceso))} puede hacer esto.`);
    }
    const { clave } = this.#sesion;
    const { token, renovar } = await abrirAcceso(acceso, clave, contrasenia);
    if (renovar) await cambiarContrasenia(acceso, token, clave, contrasenia);
    await cambio(acceso, token);
    await guardarAcceso(github, this.#sesion.repoSitio, acceso, sha, mensaje);
  }

  async #cambiarContrasenia() {
    const nueva = validarContrasenia($("#cuenta-nueva").value, $("#cuenta-repetir").value);
    await this.#modificarAcceso({
      contrasenia: $("#cuenta-actual").value,
      cambio: (acceso, token) => cambiarContrasenia(acceso, token, this.#sesion.clave, nueva),
      mensaje: `Cambio de contraseña de ${this.#sesion.nombre}`,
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
        mensaje: `${this.#sesion.nombre} sumó a una persona`,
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
      mensaje: `${this.#sesion.nombre} le cambió la contraseña a ${nombre}`,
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

  async #borrarPersona(clave, nombre) {
    const seguro = await confirmar(
      `¿Borrar a ${nombre}? Se borra también su lista. No va a poder volver a entrar, y si ` +
        "tiene Changuito abierto, se le cierra la próxima vez que lo abra.",
      "Borrar",
    );
    if (!seguro) return "";
    const { acceso, sha } = await leerAcceso(this.#github, this.#sesion.repoSitio);
    if (!esAdministrador(acceso, this.#sesion.clave)) {
      throw new Error(`Solo ${nombreVisible(administrador(acceso))} puede borrar personas.`);
    }
    const lista = listaDe(usuariosDe(acceso).find((u) => u.clave === clave));
    quitarUsuario(acceso, clave);
    await guardarAcceso(this.#github, this.#sesion.repoSitio, acceso, sha, `${this.#sesion.nombre} borró a ${nombre}`);
    if (lista) await this.#borrarLista(lista, nombre);
    await this.#cargarPersonas();
    return `Listo: se borró a ${nombre}. Si no querés que pueda seguir usando el token que ya tenía, reemplazalo acá abajo.`;
  }

  async #borrarLista(id, nombre) {
    const ruta = rutaDeLista(id);
    try {
      const { sha } = await this.#github.leer(this.#sesion.repoDatos, ruta);
      await this.#github.borrar(this.#sesion.repoDatos, ruta, sha, `Lista de ${nombre} borrada`);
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
      mensaje: "Token de GitHub reemplazado",
      soloAdmin: true,
      github: new GitHub(token),
    });
    this.#al.tokenNuevo(token);
    return "Listo: se guardó el token nuevo.";
  }
}
