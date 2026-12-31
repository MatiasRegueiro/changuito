# ruff: noqa
"""Temporal: por qué Firefox no se desliza hasta el producto."""

import json

import pytest
from ayudas import MOTOR, guardar_producto
from conftest import CELULAR, Abrir

PROBAR = """async ([clase, modo, ancla, cuanto]) => {
  const espera = (ms) => new Promise((r) => setTimeout(r, ms));
  const hoja = document.querySelector("#hoja");
  if (ancla) document.documentElement.style.overflowAnchor = "none";
  scrollTo(0, 0); await espera(200);
  const fila = [...document.querySelectorAll(".producto")].at(-1);
  const recorrido = [];
  const anotar = () => recorrido.push(Math.round(scrollY));
  addEventListener("scroll", anotar);
  const antes = document.documentElement.scrollHeight;
  if (clase) hoja.classList.add("entera");
  const entera = document.documentElement.scrollHeight;
  fila.scrollIntoView({ block: "nearest", behavior: modo });
  if (clase) setTimeout(() => hoja.classList.remove("entera"), cuanto);
  await espera(2500);
  removeEventListener("scroll", anotar);
  return { clase, modo, ancla, cuanto, antes, entera, despues: document.documentElement.scrollHeight,
    y: scrollY, fila: Math.round(fila.getBoundingClientRect().top),
    recorrido: recorrido.filter((_, i, l) => i < 3 || i > l.length - 4), pasos: recorrido.length };
}"""


@pytest.mark.skipif(MOTOR != "firefox", reason="es para Firefox")
def test_diagnostico(abrir: Abrir) -> None:
    salida = []
    for variante in (
        [False, "smooth", False, 0],
        [True, "smooth", False, 1000],
        [True, "auto", False, 1000],
        [True, "smooth", True, 1000],
        [True, "auto", False, 50],
        [True, "smooth", False, 5000],
    ):
        page = abrir(**CELULAR)
        salida.append(page.evaluate(PROBAR, variante))
        page.context.close()
    for opciones in ({}, CELULAR):
        page = abrir(**opciones)
        page.evaluate(
            """() => { window.recorrido = [];
              const inicio = performance.now();
              const nota = (que) => recorrido.push(`${Math.round(performance.now() - inicio)} ${que} ${Math.round(scrollY)}`);
              addEventListener("scroll", () => nota("scroll"));
              const viejo = Element.prototype.scrollIntoView;
              Element.prototype.scrollIntoView = function (o) { nota(`pide ${this.className || this.id} ${Math.round(this.getBoundingClientRect().top)} de ${document.documentElement.scrollHeight}`); return viejo.call(this, o); };
              const foco = HTMLElement.prototype.focus;
              HTMLElement.prototype.focus = function (o) { nota(`foco ${this.id || this.className}`); return foco.call(this, o); };
            }"""
        )
        page.click("#agregar-producto")
        page.fill("#producto-nombre", f"Vinagre {len(opciones)}")
        opciones_ = page.locator("#producto-categoria option:not([hidden])").all_text_contents()
        page.select_option("#producto-categoria", label=opciones_[-2])
        guardar_producto(page)
        page.wait_for_timeout(3000)
        r = page.evaluate("recorrido")
        salida.append({"recorrido": r[:14] + ["…"] + r[-8:], "y": page.evaluate("scrollY")})
        page.context.close()
    raise AssertionError("\n" + "\n".join(json.dumps(s, ensure_ascii=False) for s in salida))
