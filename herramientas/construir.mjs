// Arma la página que se publica, en sitio/, a partir de docs/:
//
//   - un solo archivo de JavaScript y uno de CSS, achicados y con un resumen de
//     su contenido en el nombre: el navegador puede guardarlos para siempre y
//     nunca usa uno viejo;
//   - argon2.js, el trabajador que comprueba las contraseñas;
//   - sw.js, que guarda la página en el dispositivo (ver herramientas/sw.js).
//
// Uso: npm run construir

import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const COPIAS = {
  "docs/icono.svg": "icono.svg",
  "docs/iconos": "iconos",
  "docs/changuito.webmanifest": "changuito.webmanifest",
  "docs/acceso.json": "acceso.json",
  "docs/fuentes/LICENCIAS": "LICENCIAS",
  "node_modules/hash-wasm/LICENSE": "LICENCIAS/hash-wasm.txt",
};
const CON_RESUMEN = "[name]-[hash]";

/** Arma la página en la carpeta `destino`. Devuelve los nombres de sus archivos. */
export async function construir(destino = join(RAIZ, "sitio")) {
  await rm(destino, { recursive: true, force: true });
  await mkdir(destino, { recursive: true });

  const armar = (opciones) =>
    build({ bundle: true, minify: true, target: "es2024", absWorkingDir: RAIZ, outdir: destino, ...opciones });
  const armados = await Promise.all([
    armar({
      entryPoints: ["docs/js/app.js", "docs/css/estilos.css"],
      format: "esm",
      loader: { ".woff2": "file" },
      entryNames: CON_RESUMEN,
      assetNames: CON_RESUMEN,
      metafile: true,
    }),
    // inicio.js va antes de dibujar la página: no es un módulo.
    armar({ entryPoints: ["docs/js/inicio.js"], format: "iife", entryNames: CON_RESUMEN, metafile: true }),
    armar({ entryPoints: { argon2: "docs/js/argon2-trabajador.js" }, format: "iife" }),
  ]);
  const nombres = new Map(); // "css/estilos.css" → "estilos-ABC123.css"
  for (const { outputs } of armados.flatMap(({ metafile }) => metafile ?? [])) {
    for (const [salida, { inputs, entryPoint }] of Object.entries(outputs)) {
      const origen = entryPoint ?? Object.keys(inputs)[0];
      nombres.set(relative("docs", origen), basename(salida));
    }
  }
  for (const [origen, copia] of Object.entries(COPIAS)) {
    await cp(join(RAIZ, origen), join(destino, copia), { recursive: true });
  }

  const html = conNombresNuevos(await readFile(join(RAIZ, "docs/index.html"), "utf8"), nombres);
  const plantilla = await readFile(join(RAIZ, "herramientas/sw.js"), "utf8");
  // Todo menos acceso.json, que se pide siempre a la red (y las licencias, que no usa la página).
  const guardados = (await readdir(destino, { recursive: true, withFileTypes: true }))
    .filter((archivo) => archivo.isFile())
    .map((archivo) => relative(destino, join(archivo.parentPath, archivo.name)).replaceAll("\\", "/"))
    .filter((archivo) => archivo !== "acceso.json" && !archivo.startsWith("LICENCIAS/"))
    .sort();
  const contenidos = await Promise.all(guardados.map((archivo) => readFile(join(destino, archivo))));
  const { version: numero } = JSON.parse(await readFile(join(RAIZ, "package.json"), "utf8"));
  const resumen = createHash("sha256").update(html).update(plantilla).update(numero);
  for (const contenido of contenidos) resumen.update(contenido);
  const version = resumen.digest("hex").slice(0, 12);

  await writeFile(
    join(destino, "index.html"),
    html.replace("<html ", `<html data-version="${numero}-${version}" `),
  );
  await armar({
    stdin: { contents: plantilla, resolveDir: RAIZ, sourcefile: "sw.js" },
    define: { VERSION: JSON.stringify(version), ARCHIVOS: JSON.stringify(["index.html", ...guardados]) },
    outdir: undefined,
    outfile: join(destino, "sw.js"),
  });
  return ["index.html", "sw.js", ...guardados];
}

/** index.html con los archivos armados y sin sangrías. */
function conNombresNuevos(html, nombres) {
  return html
    .replace(/(href|src)="((?:css|js|fuentes)\/[^"]+)"/g, (_, atributo, ruta) => {
      if (!nombres.has(ruta)) throw new Error(`index.html usa ${ruta}, que no se armó.`);
      return `${atributo}="${nombres.get(ruta)}"`;
    })
    .replace(/\n\s+/g, "\n");
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const archivos = await construir();
  console.log(`Listo: ${archivos.length} archivos en sitio/.`);
}
