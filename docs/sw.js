// Solo hace falta si la página se vuelve a publicar desde docs/, sin construir:
// da de baja el "service worker" de la versión construida (herramientas/sw.js)
// y borra lo que guardó, para que nadie se quede con una página vieja.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (evento) => evento.waitUntil(darDeBaja()));

async function darDeBaja() {
  for (const nombre of await caches.keys()) await caches.delete(nombre);
  await self.registration.unregister();
  for (const pagina of await self.clients.matchAll()) pagina.navigate(pagina.url);
}
