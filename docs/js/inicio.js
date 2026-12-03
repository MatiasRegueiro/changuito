// Se ejecuta antes de dibujar la página: aplica el tema guardado (sin
// parpadeo) y no deja que Changuito se muestre dentro de otra página.
"use strict";

(() => {
  const raiz = document.documentElement;
  if (window.top !== window.self) raiz.dataset.enMarco = "";
  let tema = null;
  try {
    tema = JSON.parse(localStorage.getItem("changuito:tema"));
  } catch {
    // Sin almacenamiento: se usa el tema del sistema.
  }
  if (tema !== "claro" && tema !== "oscuro") {
    tema = matchMedia("(prefers-color-scheme: dark)").matches ? "oscuro" : "claro";
  }
  raiz.dataset.tema = tema;
})();
