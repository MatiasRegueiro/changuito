// Diálogo "Cuenta": cambiar la contraseña, sumar o quitar personas,
// reemplazar el token de GitHub y salir.

import {
  abrirAcceso,
  agregarUsuario,
  cambiarToken,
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

  /** `al.tokenNuevo(token)` se llama cuando se reemplaza el token. */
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
      if (boton) this.#trabajar(boton, () => this.#quitarPersona(boton.dataset.clave, boton.dataset.nombre));
    });
  }

  abrir({ seccion = null } = {}) {
    $("#cuenta-nombre").textContent = this.#sesion.nombre;
    this.#mensaje("", "");
    for (const formulario of $$("form", this.#dialogo)) formulario.reset();
    for (const detalles of $$("details", this.#dialogo)) {
      detalles.open = detalles.querySelector(`#form-${seccion}`) !== null;
    }
    this.#dialogo.showModal();
    this.#cargarPersonas();
  }

  ponerGitHub(github, sesion) {
    this.#github = github;
    this.#sesion = sesion;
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
      formulario?.reset();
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

  async #cargarPersonas() {
    const lista = $("#lista-personas");
    try {
      const { acceso } = await leerAcceso(this.#github, this.#sesion.repoSitio);
      lista.replaceChildren(
        ...usuariosDe(acceso).map((usuario) => {
          const fila = crear("li");
          fila.append(crear("span", { texto: nombreVisible(usuario) }));
          if (usuario.clave === this.#sesion.clave) {
            fila.append(crear("span", { clase: "ayuda", texto: "(vos)" }));
          } else {
            const boton = crear("button", {
              clase: "enlace enlace-peligro",
              texto: "Quitar",
              atributos: { type: "button" },
            });
            boton.dataset.clave = usuario.clave;
            boton.dataset.nombre = nombreVisible(usuario);
            fila.append(boton);
          }
          return fila;
        }),
      );
    } catch (error) {
      lista.replaceChildren(crear("li", { clase: "ayuda", texto: `No se pudo leer la lista: ${error.message}` }));
    }
  }

  /** Lee acceso.json, comprueba la contraseña y aplica `cambio`. */
  async #modificarAcceso(contrasenia, cambio, mensaje, github = this.#github) {
    const { acceso, sha } = await leerAcceso(github, this.#sesion.repoSitio);
    const { claveDeDatos } = await abrirAcceso(acceso, this.#sesion.clave, contrasenia);
    await cambio(acceso, claveDeDatos);
    await guardarAcceso(github, this.#sesion.repoSitio, acceso, sha, mensaje);
  }

  async #cambiarContrasenia() {
    const actual = $("#cuenta-actual").value;
    const nueva = validarContrasenia($("#cuenta-nueva").value, $("#cuenta-repetir").value);
    await this.#modificarAcceso(
      actual,
      async (acceso, claveDeDatos) => {
        quitarUsuario(acceso, this.#sesion.clave);
        await agregarUsuario(acceso, claveDeDatos, this.#sesion.nombre, nueva);
      },
      `Cambio de contraseña de ${this.#sesion.nombre}`,
    );
    return "Listo: la próxima vez entrá con la contraseña nueva.";
  }

  async #agregarPersona() {
    const nombre = $("#persona-nombre").value;
    const clave = $("#persona-clave").value;
    await this.#modificarAcceso(
      $("#persona-mia").value,
      (acceso, claveDeDatos) => agregarUsuario(acceso, claveDeDatos, nombre, clave),
      `${this.#sesion.nombre} sumó a una persona`,
    );
    await this.#cargarPersonas();
    return "Listo: ya puede entrar (puede tardar un par de minutos en funcionar).";
  }

  async #quitarPersona(clave, nombre) {
    const seguro = await confirmar(
      `¿Quitar a ${nombre}? No va a poder volver a entrar. Si sigue con la sesión abierta en ` +
        "su compu, para cortarle el acceso del todo reemplazá también el token.",
      "Quitar",
    );
    if (!seguro) return "";
    const { acceso, sha } = await leerAcceso(this.#github, this.#sesion.repoSitio);
    quitarUsuario(acceso, clave);
    await guardarAcceso(this.#github, this.#sesion.repoSitio, acceso, sha, `${this.#sesion.nombre} quitó a ${nombre}`);
    await this.#cargarPersonas();
    return `Listo: ${nombre} ya no puede entrar.`;
  }

  async #reemplazarToken() {
    const token = validarToken($("#token-nuevo").value);
    // Se usa el token nuevo para todo: el viejo puede haber vencido.
    const github = new GitHub(token);
    await this.#modificarAcceso(
      $("#token-mia").value,
      (acceso, claveDeDatos) => cambiarToken(acceso, claveDeDatos, token),
      "Token de GitHub reemplazado",
      github,
    );
    this.#al.tokenNuevo(token);
    return "Listo: se guardó el token nuevo.";
  }
}
