// Pantallas para entrar y para la configuración inicial.

import {
  abrirAcceso,
  administrador,
  crearAcceso,
  esAdministrador,
  listaDe,
  nombreVisible,
  validarContrasenia,
  validarNombreUsuario,
  validarToken,
} from "../cifrado.js";
import { ErrorDeToken, GitHub, NoEncontrado, validarRepo } from "../github.js";
import { guardarAcceso, leerAcceso, leerAccesoPublicado, renovarAcceso } from "../sesion.js";
import { ErrorDeValidacion, limpiar } from "../texto.js";
import { $, mostrarError } from "./dom.js";

const USUARIO_GITHUB = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;

/** Pantalla "Entrar". Llama a `alEntrar(sesion)` con usuario y contraseña correctos. */
export function mostrarAcceso(alEntrar, mensaje = "") {
  const pantalla = $("#pantalla-acceso");
  const formulario = $("#form-acceso");
  pantalla.hidden = false;
  mostrarError(formulario, mensaje);
  const nombre = $("#acceso-usuario");
  const contrasenia = $("#acceso-contrasenia");
  nombre.focus();
  conectarVerContrasenia(contrasenia, $("#ver-contrasenia"));
  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const boton = $('button[type="submit"]', formulario);
    boton.disabled = true;
    boton.textContent = "Entrando…";
    try {
      // Se lee ahora (no al abrir): pueden haber sumado a la persona hace un minuto.
      const acceso = await leerAccesoPublicado();
      const { usuario, token, renovar } = await abrirAcceso(acceso, nombre.value, contrasenia.value);
      const { lista } = usuario;
      if (!lista) {
        throw new ErrorDeValidacion(
          `Tu usuario no tiene una lista asignada: pedile a ${nombreVisible(administrador(acceso))} que te vuelva a sumar.`,
        );
      }
      const sesion = {
        nombre: usuario.nombre,
        clave: usuario.clave,
        lista,
        token,
        repoDatos: validarRepo(acceso.repo_datos),
        repoSitio: validarRepo(acceso.repo_sitio),
        admin: esAdministrador(acceso, usuario.clave),
        adminNombre: nombreVisible(administrador(acceso)),
      };
      if (renovar) renovarAcceso(sesion, contrasenia.value);
      formulario.reset(); // La contraseña no queda en la página.
      pantalla.hidden = true;
      alEntrar(sesion);
    } catch (error) {
      mostrarError(formulario, error.message);
      contrasenia.select();
    } finally {
      boton.disabled = false;
      boton.textContent = "Entrar";
    }
  });
}

/** El botón que muestra u oculta lo que se escribe en `campo`. */
function conectarVerContrasenia(campo, boton) {
  const mostrar = (visible) => {
    campo.type = visible ? "text" : "password";
    boton.textContent = visible ? "Ocultar" : "Mostrar";
    boton.setAttribute("aria-label", `${boton.textContent} la contraseña`);
  };
  boton.addEventListener("click", () => {
    mostrar(campo.type === "password");
    campo.focus();
  });
  // Al enviar vuelve a ocultarse (y el navegador la reconoce para guardarla).
  campo.form.addEventListener("submit", () => mostrar(false));
}

/** Configuración inicial: comprueba el token, crea acceso.json y entra. */
export function mostrarConfiguracion(alEntrar) {
  const pantalla = $("#pantalla-configurar");
  const formulario = $("#form-configurar");
  const progreso = $(".progreso", formulario);
  pantalla.hidden = false;
  $("#conf-github").focus();
  formulario.addEventListener("submit", async (evento) => {
    evento.preventDefault();
    const boton = $('button[type="submit"]', formulario);
    boton.disabled = true;
    mostrarError(formulario, "");
    try {
      const pedido = leerConfiguracion();
      const sesion = await configurar(pedido, (texto) => {
        progreso.textContent = texto;
      });
      pantalla.hidden = true;
      alEntrar(sesion);
    } catch (error) {
      mostrarError(formulario, error.message);
      formulario.scrollIntoView({ block: "start" });
    } finally {
      boton.disabled = false;
      progreso.textContent = "";
    }
  });
}

function leerConfiguracion() {
  const usuario = limpiar($("#conf-github").value);
  if (!USUARIO_GITHUB.test(usuario)) {
    throw new ErrorDeValidacion("Revisá tu usuario de GitHub (solo letras, números y guiones).");
  }
  const repoSitio = validarRepoEscrito(usuario, $("#conf-repo-sitio").value);
  const repoDatos = validarRepoEscrito(usuario, $("#conf-repo-datos").value);
  if (repoSitio === repoDatos) {
    throw new ErrorDeValidacion("La página y los datos tienen que estar en repositorios distintos.");
  }
  const token = validarToken($("#conf-token").value);
  const usuarios = [];
  for (const numero of [1, 2]) {
    const nombre = $(`#conf-nombre-${numero}`).value;
    const clave = $(`#conf-clave-${numero}`).value;
    const repetida = $(`#conf-repetir-${numero}`).value;
    if (numero === 2 && !nombre.trim() && !clave && !repetida) continue;
    usuarios.push({
      nombre: validarNombreUsuario(nombre),
      contrasenia: validarContrasenia(clave, repetida),
    });
  }
  return { token, repoSitio, repoDatos, usuarios };
}

function validarRepoEscrito(usuario, nombre) {
  try {
    return validarRepo(`${usuario}/${limpiar(nombre)}`);
  } catch {
    throw new ErrorDeValidacion(`El nombre de repositorio «${limpiar(nombre)}» no es válido.`);
  }
}

async function configurar({ token, repoSitio, repoDatos, usuarios }, avisar) {
  const github = new GitHub(token);

  avisar("Probando el token…");
  let datos;
  try {
    datos = await github.comprobarRepo(repoDatos);
  } catch (error) {
    throw traducir(error, `No encontré el repositorio ${repoDatos}, o el token no tiene acceso a él (paso 3 de la guía).`);
  }
  if (!datos.privado) {
    throw new ErrorDeValidacion(`El repositorio ${repoDatos} tiene que ser privado: ahí están las listas.`);
  }
  try {
    await github.comprobarLectorDePrecios(repoDatos);
  } catch (error) {
    throw traducir(
      error,
      `Falta el lector de precios en ${repoDatos} (subí los archivos de la carpeta changuito-datos, paso 2) ` +
        "o el token no tiene el permiso «Actions: Read and write».",
    );
  }
  try {
    await github.comprobarRepo(repoSitio);
  } catch (error) {
    throw traducir(error, `No encontré el repositorio ${repoSitio}, o el token no tiene acceso a él.`);
  }
  let shaAcceso = null;
  let listaAnterior = null;
  try {
    const anterior = await leerAcceso(github, repoSitio);
    shaAcceso = anterior.sha;
    // Al volver a configurar (por ejemplo, si quien administra se olvidó la
    // contraseña), su lista anterior se puede conservar: ver el README.
    listaAnterior = listaDe(anterior.acceso);
  } catch (error) {
    if (!(error instanceof NoEncontrado)) throw error; // Si no existe, se crea.
  }

  avisar("Cifrando el token con las contraseñas…");
  const [primera, ...resto] = usuarios;
  const acceso = await crearAcceso({
    token,
    repoDatos,
    repoSitio,
    usuarios: [{ ...primera, lista: listaAnterior }, ...resto],
  });

  avisar("Guardando…");
  try {
    await guardarAcceso(github, repoSitio, acceso, shaAcceso, "Configuración inicial de Changuito");
  } catch (error) {
    throw traducir(
      error,
      `El token no puede guardar en ${repoSitio}: necesita el permiso «Contents: Read and write» en los dos repositorios.`,
    );
  }
  const [admin] = acceso.usuarios;
  return {
    nombre: admin.nombre,
    clave: admin.clave,
    lista: admin.lista,
    token,
    repoDatos,
    repoSitio,
    admin: true,
    adminNombre: admin.nombre,
  };
}

function traducir(error, mensaje) {
  return error instanceof NoEncontrado || error instanceof ErrorDeToken
    ? new ErrorDeValidacion(mensaje)
    : error;
}
