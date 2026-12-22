// Datos inventados y reemplazos que usan varias pruebas.

// Tokens armados por partes, para que no parezcan reales.
export const TOKEN = ["github", "pat", "A1b2C3d4E5".repeat(8)].join("_");
export const OTRO_TOKEN = ["github", "pat", "Z9y8X7w6V5".repeat(8)].join("_");

/**
 * Node no tiene los trabajadores del navegador: este corre el mismo programa
 * (argon2-trabajador.js) sin salir de la prueba. En el navegador lo prueba
 * tests/e2e/prueba_completa.py.
 */
globalThis.self = {};
await import("../docs/js/argon2-trabajador.js");
const programa = globalThis.self;
delete globalThis.self;

export class Trabajador {
  static abiertos = 0;

  constructor(ruta) {
    this.ruta = ruta;
    Trabajador.abiertos += 1;
  }

  postMessage(data) {
    globalThis.self = { postMessage: (respuesta) => this.onmessage({ data: respuesta }) };
    programa.onmessage({ data });
  }

  terminate() {
    Trabajador.abiertos -= 1;
  }
}

globalThis.Worker = Trabajador;
