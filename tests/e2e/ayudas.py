"""Lo que hace una persona con la página: entrar, abrir menús, arrastrar, esperar."""

from __future__ import annotations

import os
import re
import tempfile
from collections.abc import Callable
from pathlib import Path

from playwright.sync_api import FloatRect, Locator, Page, expect

CAPTURAS = Path(os.environ.get("CAPTURAS") or Path(tempfile.gettempdir()) / "changuito-capturas")
# Con qué navegador se prueba: chromium, firefox o webkit (el motor de Safari).
MOTOR = os.environ.get("MOTOR") or "chromium"
CLAVES = {"Matías": "mate con tostadas", "Sofi": "otra frase larga"}


def captura(page: Page, nombre: str) -> None:
    """Guarda la pantalla en ``$CAPTURAS`` (para mirarla, no se compara)."""
    CAPTURAS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(CAPTURAS / f"{nombre}.png"))


def hasta_que(page: Page, condicion: Callable[[], object], que: str, limite: int = 6000) -> None:
    """Espera a que se cumpla algo fuera de la pantalla (por ejemplo, un guardado)."""
    for _ in range(limite // 50):
        if condicion():
            return
        page.wait_for_timeout(50)  # Mientras tanto se atienden los pedidos.
    raise AssertionError(f"No pasó en {limite} ms: {que}")


def entrar(page: Page, nombre: str = "Matías", clave: str = "") -> None:
    """Escribe nombre y contraseña, y espera a ver la lista."""
    page.fill("#acceso-usuario", nombre)
    page.fill("#acceso-contrasenia", clave or CLAVES[nombre])
    page.click("#form-acceso button[type=submit]")
    expect(page.locator("#pantalla-lista")).to_be_visible(timeout=15000)


def salir(page: Page) -> None:
    """Ajustes → Salir."""
    page.click("#abrir-cuenta")
    page.click("#salir")
    expect(page.locator("#pantalla-acceso")).to_be_visible(timeout=10000)


def producto(page: Page, nombre: str) -> Locator:
    """La fila de un producto."""
    return page.locator(".producto:not(.yendose)").filter(
        has=page.locator(".principal", has_text=re.compile(f"^{re.escape(nombre)}$"))
    )


def categoria(page: Page, nombre: str) -> Locator:
    """Una categoría, por su título."""
    return page.locator(f'.categoria:has(h2:text-is("{nombre}"))')


def pestania(page: Page, nombre: str) -> Locator:
    """El separador de un comercio."""
    return page.locator("#pestanias .pestania", has_text=nombre)


def aviso(page: Page) -> Locator:
    """El aviso del pie («Deshacer»)."""
    return page.locator("#notificacion")


def deshacer(page: Page) -> None:
    """Toca el botón del aviso."""
    page.locator("#notificacion button").click()


def abrir_producto(page: Page, nombre: str) -> None:
    """Abre un producto para editarlo."""
    fila = producto(page, nombre)
    fila.hover()
    fila.locator(".editar").click()
    expect(page.locator("#dialogo-producto")).to_be_visible()


def guardar_producto(page: Page) -> None:
    """Toca «Guardar cambios» o «Agregar producto»."""
    page.locator("#dialogo-producto button[type=submit]").click()


def confirmar(page: Page) -> None:
    """Acepta la pregunta que está abierta."""
    page.click('#dialogo-confirmar [data-valor="si"]')


def abrir_ajustes(page: Page, *secciones: str) -> Locator:
    """Abre Ajustes y las secciones pedidas; devuelve el diálogo."""
    page.click("#abrir-cuenta")
    dialogo = page.locator("#dialogo-cuenta")
    expect(dialogo).to_be_visible()
    for seccion in secciones:
        dialogo.locator("summary", has_text=seccion).click()
    return dialogo


def menu(page: Page, opcion: str | None = None) -> Locator:
    """Abre «Más acciones»; si se da ``opcion``, la elige."""
    page.click("#abrir-acciones")
    lista = page.locator("#menu-acciones")
    expect(lista).to_be_visible()
    if opcion is None:
        return lista
    elegida = lista.locator(f'[data-menu="{opcion}"]')
    elegida.click()
    expect(lista).to_be_hidden()
    return elegida


def quieta(page: Page) -> None:
    """Espera a que la página termine de deslizarse y las animaciones, de verse."""
    page.evaluate("""async () => {
      const limite = performance.now() + 5000;
      for (let iguales = 0, antes = NaN; iguales < 10; antes = scrollY) {
        await new Promise((listo) => requestAnimationFrame(listo));
        const enMarcha = document.getAnimations().filter((a) => a.playState === "running");
        iguales = scrollY === antes && !enMarcha.length ? iguales + 1 : 0;
        if (performance.now() < limite) continue;
        const cuales = enMarcha.map(({ animationName, transitionProperty, effect }) =>
          `${animationName ?? transitionProperty} en ${effect.target.className}`);
        throw new Error(`La página no se queda quieta (en ${scrollY}): ${cuales.join("; ")}`);
      }
    }""")


def caja_de(elemento: Locator) -> FloatRect:
    """Dónde está un elemento, cuando termina de deslizarse hasta su lugar."""
    elemento.element_handle().wait_for_element_state("stable")
    caja = elemento.bounding_box()
    assert caja is not None, f"no está a la vista: {elemento}"
    return caja


def arrastrar(page: Page, origen: Locator, destino: Locator, altura: float = 0.5) -> None:
    """Arrastra con el mouse, paso a paso, como una persona.

    ``altura`` es dónde se suelta dentro del destino (0 arriba, 1 abajo).
    """
    empezar_a_arrastrar(page, origen)
    b = caja_de(destino)
    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] * altura, steps=8)
    page.mouse.move(b["x"] + b["width"] / 2 + 2, b["y"] + b["height"] * altura, steps=2)
    page.mouse.up()


def empezar_a_arrastrar(page: Page, origen: Locator) -> None:
    """Agarra ``origen`` con el mouse y lo mueve un poco, sin soltarlo."""
    a = caja_de(origen)
    page.mouse.move(a["x"] + 5, a["y"] + a["height"] / 2)
    page.mouse.down()
    page.mouse.move(a["x"] + 15, a["y"] + a["height"] / 2, steps=3)


TOCAR = """([tipo, x, y]) => {
  if (tipo === "touchStart") window.tocado = document.elementFromPoint(x, y);
  if (!window.tocado) throw new Error(`(${x}, ${y}) no está en la pantalla, de ${innerHeight} px`);
  const evento = new Event(tipo.toLowerCase(), { bubbles: true, cancelable: true });
  evento.touches = tipo === "touchEnd" ? [] : [{ clientX: x, clientY: y }];
  window.tocado.dispatchEvent(evento);
}"""


class Dedo:
    """Un dedo sobre la pantalla de un celular.

    En Chrome el toque es de verdad: el navegador decide si desplaza la página, marca
    o arrastra. Los otros no lo permiten: ahí la página recibe los eventos del toque.
    """

    def __init__(self, page: Page) -> None:
        self.page = page
        self.cdp = page.context.new_cdp_session(page) if MOTOR == "chromium" else None

    def _tocar(self, tipo: str, x: float = 0, y: float = 0) -> None:
        if not self.cdp:
            self.page.evaluate(TOCAR, [tipo, x, y])
            return
        puntos = [] if tipo == "touchEnd" else [{"x": x, "y": y}]
        self.cdp.send("Input.dispatchTouchEvent", {"type": tipo, "touchPoints": puntos})

    def apoyar(self, x: float, y: float, espera: int = 550) -> None:
        """Apoya el dedo y lo deja quieto ``espera`` ms."""
        self._tocar("touchStart", x, y)
        self.page.wait_for_timeout(espera)

    def mover(self, x: float, y: float) -> None:
        """Lleva el dedo hasta ese punto."""
        self._tocar("touchMove", x, y)

    def levantar(self) -> None:
        """Saca el dedo de la pantalla."""
        self._tocar("touchEnd")

    def arrastrar(self, origen: Locator, destino: Locator, altura: float = 0.5) -> None:
        """Mantiene apretado ``origen`` y lo lleva hasta ``destino``."""
        a = caja_de(origen)
        x0, y0 = a["x"] + a["width"] / 2, a["y"] + a["height"] / 2
        self.apoyar(x0, y0)
        b = caja_de(destino)
        x1, y1 = b["x"] + b["width"] / 2, b["y"] + b["height"] * altura
        for paso in range(1, 11):
            self.mover(x0 + (x1 - x0) * paso / 10, y0 + (y1 - y0) * paso / 10)
            self.page.wait_for_timeout(16)
        b = caja_de(destino)  # Por si la página se deslizó.
        self.mover(b["x"] + b["width"] / 2, b["y"] + b["height"] * altura)
        self.page.wait_for_timeout(60)
        self.levantar()
