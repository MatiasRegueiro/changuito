// Diálogo "Cuenta": cambiar la contraseña y salir. La persona administradora
// además ve a todas las personas, puede sumar o borrar perfiles y reemplazar
// el token de GitHub.

import {
  abrirAcceso,
  administrador,
  agregarUsuario,
  cambiarContrasenia,
  cambiarToken,
  esAdministrador,
  fijarAdministrador,
  nombreVisible,
  quitarUsuario,
  usuariosDe,
  validarContrasenia,
  validarToken,
} from "../cifrado.js";
import { GitHub } from "../github.js";
import { cerrarSesion, guardarAcceso, leerAcceso } from "../sesion.js";
import { $, $$, confirmar, crear, mostrarError, prepararDialogo } from "./dom.js";

export class DialogoCuenta {
  #dialogo = $("#dialogo-cuenta");
  #sesion;
  #github;
  #al;

  /**
   * `al.tokenNuevo(token)` se llama al reemplazar el token y
   * `al.rol(admin, adminNombre)` cuando se sabe quién administra.
   */
  constructor({ sesion, github, al }) {
    this.#sesion = sesion;
    this.#github = github;
    this.#al = al;
    prepararDialogo(this.#dialogo);
    $("#salir").addEventListener("click", () => {
      cerrarSesion();
      location.reload();
    });
    this.#alEnviar("#form-contrasenia", () => this.#cambiarContrasenia());
    this.#alEnviar("#form-persona", () => this.#agregarPersona());
    this.#alEnviar("#form-token", () => this.#reemplazarToken());
    $("#lista-personas").addEventListener("click", (evento) => {
      const boton = evento.target.closest("button");
      if (boton) this.#trabajar(boton, () => this.#borrarPersona(boton.dataset.clave, boton.dataset.nombre));
    });
  }

  abrir({ seccion = null } = {}) {
    $("#cuenta-nombre").textContent = this.#sesion.nombre;
    this.#mensaje("", "");
    for (const formulario of $$("form", this.#dialogo)) formulario.reset();
    for (const detalles of $$("details", this.#dialogo)) {
      detalles.open = detalles.querySelector(`#form-${seccion}`) !== null;
    }
    this.#mostrarOpcionesDeAdmin(this.#sesion.admin === true);
    this.#dialogo.showModal();
    this.#cargarPersonas();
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
    boton.disabled = true;
    try {
      const listo = await tarea();
      this.#mensaje("", listo);
      if (listo) formulario?.reset();
    } catch (error) {
      this.#mensaje(error.message, "");
    } finally {
      boton.disabled = false;
    }
  }

  #mensaje(error, ok) {
    mostrarError(this.#dialogo, error);
    const aviso = $(".aviso-ok", this.#dialogo);
    aviso.textContent = ok;
    aviso.hidden = !ok;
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
    const claveAdmin = administrador(acceso)?.clave;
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
   * persona administradora) y aplica `cambio`.
   */
  async #modificarAcceso({ contrasenia, cambio, mensaje, soloAdmin, github = this.#github }) {
    const { acceso, sha } = await leerAcceso(github, this.#sesion.repoSitio);
    if (soloAdmin && !esAdministrador(acceso, this.#sesion.clave)) {
      throw new Error(`Solo ${nombreVisible(administrador(acceso))} puede hacer esto.`);
    }
    const { claveDeDatos } = await abrirAcceso(acceso, this.#sesion.clave, contrasenia);
    fijarAdministrador(acceso);
    await cambio(acceso, claveDeDatos);
    await guardarAcceso(github, this.#sesion.repoSitio, acceso, sha, mensaje);
  }

  async #cambiarContrasenia() {
    const nueva = validarContrasenia($("#cuenta-nueva").value, $("#cuenta-repetir").value);
    await this.#modificarAcceso({
      contrasenia: $("#cuenta-actual").value,
      cambio: (acceso, claveDeDatos) => cambiarContrasenia(acceso, claveDeDatos, this.#sesion.clave, nueva),
      mensaje: `Cambio de contraseña de ${this.#sesion.nombre}`,
    });
    return "Listo: la próxima vez entrá con la contraseña nueva.";
  }

  async #agregarPersona() {
    const nombre = $("#persona-nombre").value;
    const clave = $("#persona-clave").value;
    await this.#modificarAcceso({
      contrasenia: $("#persona-mia").value,
      cambio: (acceso, claveDeDatos) => agregarUsuario(acceso, claveDeDatos, nombre, clave),
      mensaje: `${this.#sesion.nombre} sumó a una persona`,
      soloAdmin: true,
    });
    await this.#cargarPersonas();
    return "Listo: ya puede entrar (puede tardar un par de minutos en funcionar).";
  }

  async #borrarPersona(clave, nombre) {
    const seguro = await confirmar(
      `¿Borrar a ${nombre}? No va a poder volver a entrar, y si tiene Changuito abierto, ` +
        "se le cierra la próxima vez que lo abra.",
      "Borrar",
    );
    if (!seguro) return "";
    const { acceso, sha } = await leerAcceso(this.#github, this.#sesion.repoSitio);
    if (!esAdministrador(acceso, this.#sesion.clave)) {
      throw new Error(`Solo ${nombreVisible(administrador(acceso))} puede borrar personas.`);
    }
    fijarAdministrador(acceso);
    quitarUsuario(acceso, clave);
    await guardarAcceso(this.#github, this.#sesion.repoSitio, acceso, sha, `${this.#sesion.nombre} borró a ${nombre}`);
    await this.#cargarPersonas();
    return `Listo: se borró a ${nombre}.`;
  }

  async #reemplazarToken() {
    const token = validarToken($("#token-nuevo").value);
    // Se usa el token nuevo para todo: el viejo puede haber vencido.
    await this.#modificarAcceso({
      contrasenia: $("#token-mia").value,
      cambio: (acceso, claveDeDatos) => cambiarToken(acceso, claveDeDatos, token),
      mensaje: "Token de GitHub reemplazado",
      soloAdmin: true,
      github: new GitHub(token),
    });
    this.#al.tokenNuevo(token);
    return "Listo: se guardó el token nuevo.";
  }
}
