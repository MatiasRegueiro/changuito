// Se ejecuta antes de dibujar la página: aplica el tema elegido en Ajustes (o
// el del dispositivo), sin parpadeo, y no deja que Changuito se muestre dentro
// de otra página.
"use strict";

(() => {
  const raiz = document.documentElement;
  if (window.top !== window.self) raiz.dataset.enMarco = "";

  const oscuro = matchMedia("(prefers-color-scheme: dark)");
  function aplicarTema() {
    let tema = null;
    try {
      tema = JSON.parse(localStorage.getItem("changuito:tema"));
    } catch {
      // Sin almacenamiento: se usa el del dispositivo.
    }
    if (tema !== "claro" && tema !== "oscuro") tema = oscuro.matches ? "oscuro" : "claro";
    raiz.dataset.tema = tema;
    // La barra del celular, del color del papel (--papel en estilos.css).
    document.querySelector('meta[name="theme-color"]').content = tema === "oscuro" ? "#121827" : "#fbfcfd";
  }
  aplicarTema();
  oscuro.addEventListener("change", aplicarTema);
  window.addEventListener("changuito:tema", aplicarTema); // Lo avisa Ajustes al cambiarlo.
})();
