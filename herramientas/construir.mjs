// Arma la página que se publica, en sitio/, a partir de docs/:
//
//   - un solo archivo de JavaScript y uno de CSS, achicados;
//   - cada archivo lleva en el nombre un resumen de su contenido, así el
//     navegador puede guardarlo para siempre y nunca usa uno viejo;
//   - sw.js, que guarda la página en el dispositivo (ver herramientas/sw.js).
//
// Uso: npm run construir

import { createHash } from "node:crypto";
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { build } from "esbuild";

const RAIZ = fileURLToPath(new URL("..", import.meta.url));
const DOCS = join(RAIZ, "docs");
const COPIAS = ["icono.svg", "iconos", "changuito.webmanifest", "acceso.json", "fuentes/LICENCIAS"];
const COMUNES = {
  bundle: true,
  minify: true,
  target: "es2024",
  entryNames: "[name]-[hash]",
  assetNames: "[name]-[hash]",
  metafile: true,
  absWorkingDir: RAIZ,
};

/** Arma la página en la carpeta `destino`. Devuelve los nombres de sus archivos. */
export async function construir(destino = join(RAIZ, "sitio")) {
  await rm(destino, { recursive: true, force: true });
  await mkdir(destino, { recursive: true });

  const armados = await Promise.all([
    build({
      ...COMUNES,
      entryPoints: ["docs/js/app.js", "docs/css/estilos.css"],
      format: "esm",
      loader: { ".woff2": "file" },
      outdir: destino,
    }),
    // inicio.js va antes de dibujar la página: no es un módulo.
    build({ ...COMUNES, entryPoints: ["docs/js/inicio.js"], format: "iife", outdir: destino }),
  ]);
  const nombres = new Map(); // "css/estilos.css" → "estilos-ABC123.css"
  for (const { metafile } of armados) {
    for (const [salida, { inputs, entryPoint }] of Object.entries(metafile.outputs)) {
      const origen = entryPoint ?? Object.keys(inputs)[0];
      nombres.set(relative("docs", origen), basename(salida));
    }
  }

  const copiar = (ruta) => cp(join(DOCS, ruta), join(destino, basename(ruta)), { recursive: true });
  await Promise.all(COPIAS.map(copiar));

  const html = conNombresNuevos(await readFile(join(DOCS, "index.html"), "utf8"), nombres);
  const plantilla = await readFile(join(RAIZ, "herramientas/sw.js"), "utf8");
  // Todo menos acceso.json, que se pide siempre a la red (y las licencias, que no usa la página).
  const guardados = (await readdir(destino, { recursive: true, withFileTypes: true }))
    .filter((archivo) => archivo.isFile())
    .map((archivo) => relative(destino, join(archivo.parentPath, archivo.name)).replaceAll("\\", "/"))
    .filter((archivo) => archivo !== "acceso.json" && !archivo.startsWith("LICENCIAS/"))
    .sort();
  const contenidos = await Promise.all(guardados.map((archivo) => readFile(join(destino, archivo))));
  const resumen = createHash("sha256").update(html).update(plantilla);
  for (const contenido of contenidos) resumen.update(contenido);
  const version = resumen.digest("hex").slice(0, 12);

  await writeFile(join(destino, "index.html"), html.replace("<html ", `<html data-version="${version}" `));
  await build({
    stdin: { contents: plantilla, resolveDir: RAIZ },
    minify: true,
    define: { VERSION: JSON.stringify(version), ARCHIVOS: JSON.stringify(["index.html", ...guardados]) },
    outfile: join(destino, "sw.js"),
  });
  return ["index.html", "sw.js", ...guardados];
}

/** index.html con los archivos armados, sin precargas de módulos, comentarios ni sangrías. */
function conNombresNuevos(html, nombres) {
  return html
    .replace(/ *<link rel="modulepreload"[^>]*>\n/g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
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
