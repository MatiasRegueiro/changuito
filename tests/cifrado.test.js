import assert from "node:assert/strict";
import { test } from "node:test";

import {
  abrirAcceso,
  administrador,
  agregarUsuario,
  cambiarContrasenia,
  cambiarToken,
  esAdministrador,
  crearAcceso,
  listaDe,
  nuevoIdDeLista,
  quitarUsuario,
  usuariosDe,
  validarContrasenia,
  validarNombreUsuario,
  validarToken,
} from "../docs/js/cifrado.js";
import { accesoConPbkdf2, OTRO_TOKEN, TOKEN, Trabajador } from "./ayudas.js";

const acceso = await crearAcceso({
  token: TOKEN,
  repoDatos: "matias/changuito-datos",
  repoSitio: "matias/changuito",
  usuarios: [
    { nombre: "Matías", contrasenia: "mate con tostadas" },
    { nombre: "Sofi", contrasenia: "otra frase larga" },
  ],
});

test("acceso.json no contiene el token ni las contraseñas", () => {
  const texto = JSON.stringify(acceso);
  assert.ok(!texto.includes(TOKEN));
  assert.ok(!texto.includes("github_pat_"));
  assert.ok(!texto.includes("tostadas"));
  assert.deepEqual(usuariosDe(acceso).map((u) => [u.clave, u.nombre]), [["matias", "Matías"], ["sofi", "Sofi"]]);
  assert.deepEqual(acceso.usuarios[0].argon2, { memoria: 65_536, vueltas: 3 });
  assert.notEqual(acceso.usuarios[0].sal, acceso.usuarios[1].sal);
});

test("cada persona entra con su contraseña", async () => {
  const matias = await abrirAcceso(acceso, "  MATIAS ", "mate con tostadas");
  assert.equal(matias.token, TOKEN);
  assert.deepEqual(matias.usuario, { clave: "matias", nombre: "Matías", lista: listaDe(usuariosDe(acceso)[0]) });
  assert.equal((await abrirAcceso(acceso, "Sofi", "otra frase larga")).token, TOKEN);
});

test("usuario o contraseña incorrectos", async () => {
  await assert.rejects(abrirAcceso(acceso, "Matías", "otra frase larga"), /incorrectos/);
  await assert.rejects(abrirAcceso(acceso, "Nadie", "mate con tostadas"), /incorrectos/);
  await assert.rejects(abrirAcceso(acceso, "__proto__", "x"), /incorrectos/);
  await assert.rejects(abrirAcceso({}, "Matías", "mate con tostadas"), /incorrectos/);
});

test("una entrada copiada a otro nombre no sirve", async () => {
  const trucho = structuredClone(acceso);
  trucho.usuarios.push({ ...trucho.usuarios[0], clave: "intruso", nombre: "Intruso" });
  await assert.rejects(abrirAcceso(trucho, "Intruso", "mate con tostadas"), /incorrectos/);
});

test("números absurdos en el archivo se rechazan sin hacer la cuenta", async () => {
  const casos = [
    { argon2: { memoria: 4_000_000, vueltas: 3 } },
    { argon2: { memoria: 65_536, vueltas: 0 } },
    { argon2: { memoria: "65536", vueltas: 3 } },
    { argon2: {} },
    { argon2: undefined, iteraciones: 1e12 },
    { argon2: undefined },
  ];
  for (const cambios of casos) {
    const daniado = structuredClone(acceso);
    Object.assign(daniado.usuarios[0], cambios);
    await assert.rejects(abrirAcceso(daniado, "Matías", "mate con tostadas"), /dañado/, JSON.stringify(cambios));
  }
});

test("si el navegador no puede hacer la cuenta, no dice que la contraseña está mal", async (t) => {
  t.after(() => {
    globalThis.Worker = Trabajador;
  });
  const casos = {
    "no pudo reservar la memoria": (trabajador) => trabajador.onmessage({ data: { error: "RangeError: sin memoria" } }),
    "no se pudo bajar el programa": (trabajador) => trabajador.onerror({}),
  };
  for (const [caso, falla] of Object.entries(casos)) {
    globalThis.Worker = class extends Trabajador {
      postMessage() {
        setImmediate(() => falla(this));
      }
    };
    await assert.rejects(abrirAcceso(acceso, "Matías", "mate con tostadas"), /navegador no pudo/, caso);
  }
  globalThis.Worker = undefined;
  await assert.rejects(abrirAcceso(acceso, "Matías", "mate con tostadas"), /navegador no pudo/);
  assert.equal(Trabajador.abiertos, 0, "se cierran siempre");
});

test("un archivo de una versión más nueva pide actualizar la página", async () => {
  await assert.rejects(abrirAcceso({ ...acceso, version: 99 }, "Matías", "mate con tostadas"), /versión nueva/);
});

test("cambiar el token no obliga a cambiar contraseñas; sumar y quitar personas", async () => {
  const copia = structuredClone(acceso);
  const { token } = await abrirAcceso(copia, "Matías", "mate con tostadas");
  assert.equal(token, TOKEN);
  await cambiarToken(copia, OTRO_TOKEN);
  assert.equal((await abrirAcceso(copia, "Sofi", "otra frase larga")).token, OTRO_TOKEN);

  await agregarUsuario(copia, OTRO_TOKEN, "Abuela", "la contraseña de la abuela");
  assert.equal((await abrirAcceso(copia, "abuela", "la contraseña de la abuela")).token, OTRO_TOKEN);
  await assert.rejects(agregarUsuario(copia, token, "SOFI", "una frase cualquiera"), /Ya hay una persona/);

  quitarUsuario(copia, "sofi");
  await assert.rejects(abrirAcceso(copia, "Sofi", "otra frase larga"), /incorrectos/);
});

test("cada persona tiene su propia lista", async () => {
  const [matias, sofi] = usuariosDe(acceso);
  assert.ok(listaDe(matias));
  assert.ok(listaDe(sofi));
  assert.notEqual(listaDe(matias), listaDe(sofi));
  const copia = structuredClone(acceso);
  const { token } = await abrirAcceso(copia, "Matías", "mate con tostadas");
  await agregarUsuario(copia, token, "Abuela", "la contraseña de la abuela", { lista: "l-abuela1234" });
  assert.equal(listaDe(usuariosDe(copia).at(-1)), "l-abuela1234");
  await cambiarContrasenia(copia, token, "matias", "otra frase distinta");
  assert.equal(listaDe(usuariosDe(copia)[0]), listaDe(matias), "cambiar la contraseña no cambia la lista");
  assert.match(nuevoIdDeLista(), /^l-[a-z0-9]{10}$/);
  assert.equal(listaDe({ lista: "../acceso" }), null);
  assert.equal(listaDe({}), null);
});

test("validaciones de nombre, contraseña y token", () => {
  assert.equal(validarNombreUsuario(" Matías  "), "Matías");
  assert.throws(() => validarNombreUsuario("<script>"), /solo puede tener/);
  assert.throws(() => validarContrasenia("corta"), /al menos 10/);
  assert.throws(() => validarContrasenia("mate con tostadas", "mate con tostada"), /no coinciden/);
  assert.equal(validarToken(` ${TOKEN} `), TOKEN);
  assert.throws(() => validarToken("hola"), /token/);
  assert.throws(() => validarToken(`${TOKEN}<`), /token/);
});

test("la primera persona administra; cambiar la contraseña no le quita el rol", async () => {
  assert.ok(esAdministrador(acceso, "matias"));
  assert.ok(!esAdministrador(acceso, "sofi"));
  assert.equal(administrador({ usuarios: [] }), null);
  assert.ok(!esAdministrador(null, "matias"));
  const copia = structuredClone(acceso);
  const { token } = await abrirAcceso(copia, "Matías", "mate con tostadas");
  await cambiarContrasenia(copia, token, "matias", "otra frase distinta");
  assert.ok(esAdministrador(copia, "matias"));
  assert.deepEqual(copia.usuarios.map((u) => u.clave), ["matias", "sofi"], "no cambia el orden");
  await assert.rejects(abrirAcceso(copia, "Matías", "mate con tostadas"), /incorrectos/);
  assert.equal((await abrirAcceso(copia, "Matías", "otra frase distinta")).token, TOKEN);
  await assert.rejects(cambiarContrasenia(copia, token, "nadie", "otra frase distinta"), /ya no está/);
});

test("quien ya no está no puede leer el token nuevo, ni con una copia vieja del archivo", async () => {
  const conSofi = structuredClone(acceso);
  const nuevo = structuredClone(acceso);
  quitarUsuario(nuevo, "sofi");
  await cambiarToken(nuevo, OTRO_TOKEN);
  // Sofi conserva su entrada (y su contraseña): solo abre el token viejo.
  assert.equal((await abrirAcceso(conSofi, "Sofi", "otra frase larga")).token, TOKEN);
  const mezclado = { ...conSofi, usuarios: [{ ...conSofi.usuarios[1], token: nuevo.usuarios[0].token }] };
  await assert.rejects(abrirAcceso(mezclado, "Sofi", "otra frase larga"), /dañado/);
  assert.equal((await abrirAcceso(nuevo, "Matías", "mate con tostadas")).token, OTRO_TOKEN);
});

test("las entradas con PBKDF2 se abren y pasan a Argon2id de a una persona", async () => {
  const viejo = accesoConPbkdf2();
  const abierto = await abrirAcceso(viejo, "Matías", "mate con tostadas");
  assert.deepEqual([abierto.token, abierto.renovar], [TOKEN, true]);
  await assert.rejects(abrirAcceso(viejo, "Matías", "otra frase larga"), /incorrectos/);

  await cambiarContrasenia(viejo, abierto.token, "matias", "mate con tostadas");
  const [matias, sofi] = viejo.usuarios;
  assert.equal(viejo.version, 3);
  assert.deepEqual([matias.iteraciones, matias.argon2, matias.admin], [undefined, { memoria: 65_536, vueltas: 3 }, true]);
  assert.equal(sofi.iteraciones, 600_000, "a Sofi no se la toca");
  const renovado = await abrirAcceso(viejo, "Matías", "mate con tostadas");
  assert.deepEqual([renovado.token, renovado.renovar], [TOKEN, false]);

  // Cambiar el token sirve para las dos.
  await cambiarToken(viejo, OTRO_TOKEN);
  for (const [nombre, contrasenia] of [["Matías", "mate con tostadas"], ["Sofi", "otra frase larga"]]) {
    assert.equal((await abrirAcceso(viejo, nombre, contrasenia)).token, OTRO_TOKEN);
  }
});
