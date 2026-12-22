// Menú desplegable accesible: se abre con su botón, se recorre con las
// flechas, se cierra con Escape, al elegir una opción o al tocar afuera.

import { $$ } from "./dom.js";

/**
 * Conecta `boton` (con aria-haspopup="menu") con `menu` (role="menu").
 * `alAbrir()` se llama antes de mostrarlo (para actualizar sus opciones) y
 * `alElegir(opcion)` con la opción elegida (el elemento con role menuitem…).
 */
export function prepararMenu(boton, menu, { alAbrir, alElegir }) {
  const opciones = () => $$('[role^="menuitem"]', menu).filter((opcion) => opcion.offsetParent !== null);

  function abrir(foco = 0) {
    alAbrir?.();
    menu.hidden = false;
    acomodarRayas(menu);
    boton.setAttribute("aria-expanded", "true");
    const lista = opciones();
    lista.at(foco)?.focus();
  }

  function cerrar(devolverFoco = false) {
    if (menu.hidden) return;
    menu.hidden = true;
    boton.setAttribute("aria-expanded", "false");
    if (devolverFoco) boton.focus();
  }

  boton.addEventListener("click", () => (menu.hidden ? abrir() : cerrar()));
  boton.addEventListener("keydown", (evento) => {
    if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      abrir(evento.key === "ArrowDown" ? 0 : -1);
    }
  });
  menu.addEventListener("keydown", (evento) => {
    const lista = opciones();
    const actual = lista.indexOf(document.activeElement);
    const mover = { ArrowDown: 1, ArrowUp: -1 }[evento.key];
    if (mover) {
      evento.preventDefault();
      lista[(actual + mover + lista.length) % lista.length]?.focus();
    } else if (evento.key === "Home" || evento.key === "End") {
      evento.preventDefault();
      lista.at(evento.key === "Home" ? 0 : -1)?.focus();
    } else if (evento.key === "Escape") {
      evento.preventDefault();
      evento.stopPropagation();
      cerrar(true);
    } else if (evento.key === "Tab") {
      cerrar();
    }
  });
  menu.addEventListener("click", (evento) => {
    const opcion = evento.target.closest('[role^="menuitem"]');
    if (!opcion) return;
    cerrar(true);
    alElegir(opcion);
  });
  document.addEventListener("pointerdown", (evento) => {
    if (!menu.contains(evento.target) && !boton.contains(evento.target)) cerrar();
  });
  return { cerrar };
}

/** Muestra solo las rayas que separan algo: ni al principio, ni al final, ni dos seguidas. */
function acomodarRayas(menu) {
  let hayAntes = false;
  let raya = null;
  for (const elemento of menu.children) {
    if (elemento.matches('[role="separator"]')) {
      elemento.hidden = true;
      if (hayAntes) raya = elemento;
    } else if (elemento.offsetParent !== null) {
      if (raya) raya.hidden = false;
      raya = null;
      hayAntes = true;
    }
  }
}
