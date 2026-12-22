// "Service worker": guarda la página en el dispositivo, así abre al instante y
// sin conexión. `VERSION` y `ARCHIVOS` los completa construir.mjs.
//
// Los datos no pasan por acá: las listas y los precios los guarda la app, y
// acceso.json se pide siempre a la red (dice quién puede entrar).

/* global VERSION, ARCHIVOS */

const CAJA = `changuito-${VERSION}`;
const RAIZ = new URL("./", self.location).pathname;
const CON_RESUMEN = /-[A-Z0-9]{8}\.\w+$/;

self.addEventListener("install", (evento) => evento.waitUntil(guardar()));
self.addEventListener("activate", (evento) => evento.waitUntil(borrarAnteriores()));

async function guardar() {
  const caja = await caches.open(CAJA);
  await Promise.all(ARCHIVOS.map(async (archivo) => {
    // Los que tienen el resumen en el nombre no cambian: si ya estaban, se reutilizan.
    const igual = CON_RESUMEN.test(archivo) && (await caches.match(archivo));
    if (igual) {
      await caja.put(archivo, igual);
      return;
    }
    // Con la versión en la dirección, GitHub Pages no contesta con una copia vieja.
    const respuesta = await fetch(`${archivo}?v=${VERSION}`, { cache: "no-store" });
    if (!respuesta.ok) throw new Error(`No se pudo bajar ${archivo} (${respuesta.status}).`);
    await caja.put(archivo, respuesta);
  }));
  // Reemplaza a la versión anterior sin esperar a que se cierre la página: lo que
  // está abierto ya tiene todo cargado, y al recargar se usa la nueva.
  await self.skipWaiting();
}

async function borrarAnteriores() {
  const cajas = await caches.keys();
  await Promise.all(cajas.filter((nombre) => nombre !== CAJA).map((nombre) => caches.delete(nombre)));
}

self.addEventListener("fetch", (evento) => {
  const { method, mode, url } = evento.request;
  const { origin, pathname } = new URL(url);
  if (method !== "GET" || origin !== self.location.origin) return;
  const archivo = mode === "navigate" && pathname === RAIZ ? "index.html" : pathname.slice(RAIZ.length);
  if (!ARCHIVOS.includes(archivo)) return;
  evento.respondWith(
    caches.match(archivo, { cacheName: CAJA }).then((guardado) => guardado ?? fetch(evento.request)),
  );
});
