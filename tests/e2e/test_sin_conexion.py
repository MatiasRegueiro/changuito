"""Sin Internet, y al pasar a una versión nueva de la página."""

from __future__ import annotations

import re
import shutil
from collections.abc import Iterator
from pathlib import Path

import pytest
from ayudas import MOTOR, aviso, captura, hasta_que, producto
from conftest import Abrir
from playwright.sync_api import Page, expect
from simulacion import SITIO, GitHubSimulado, servir

VERSION = re.compile(r'data-version="[\d.]+-([\w-]+)"')


@pytest.fixture
def copia(tmp_path: Path) -> Path:
    """Una copia de la página, para publicar «otra versión»."""
    return shutil.copytree(SITIO, tmp_path / "sitio")


class Internet:
    """La conexión: cuando se corta, no contestan ni la página publicada ni GitHub."""

    def __init__(self, copia: Path, github: GitHubSimulado) -> None:
        self.copia = copia
        self.github = github
        self.servidor, self.direccion = servir(copia)

    def _apagar(self) -> None:
        self.servidor.shutdown()
        self.servidor.server_close()

    def cortar(self, page: Page) -> None:
        self._apagar()
        page.context.unroute("https://api.github.com/**")
        page.context.route("https://api.github.com/**", lambda ruta: ruta.abort())

    def volver(self, page: Page) -> None:
        self.servidor, _ = servir(self.copia, self.servidor.server_port)
        page.context.unroute("https://api.github.com/**")
        page.context.route("https://api.github.com/**", self.github.atender)
        page.evaluate("window.dispatchEvent(new Event('online'))")


@pytest.fixture
def internet(copia: Path, github: GitHubSimulado) -> Iterator[Internet]:
    """La conexión de la prueba."""
    internet = Internet(copia, github)
    yield internet
    internet.servidor.shutdown()


@pytest.fixture
def sitio(internet: Internet) -> str:
    """La dirección de esa copia."""
    return internet.direccion


def publicar_otra_version(copia: Path, nombre: str) -> None:
    """La misma página, con otro número de versión."""
    encontrada = VERSION.search((copia / "index.html").read_text("utf-8"))
    assert encontrada, "la página construida no dice su versión"
    for archivo in (copia / "sw.js", copia / "index.html"):
        archivo.write_text(archivo.read_text("utf-8").replace(encontrada[1], nombre), "utf-8")


def guardada_en_el_dispositivo(page: Page) -> None:
    """Espera a que la página quede guardada y la vuelve a abrir desde ahí."""
    page.evaluate("async () => { await navigator.serviceWorker.ready; }")
    page.reload()
    expect(page.locator(".producto").first).to_be_visible(timeout=10000)


def test_los_cambios_se_guardan_al_volver_la_conexion(
    abrir: Abrir, github: GitHubSimulado, internet: Internet
) -> None:
    page = abrir()
    banana = producto(page, "Banana")
    antes = banana.get_attribute("data-estado") or ""
    internet.cortar(page)
    banana.locator(".tilde").click()
    banda = page.locator("#banda")
    expect(banda).to_contain_text("Sin conexión", timeout=10000)
    expect(banda).to_be_in_viewport()  # Aunque se haya bajado en la lista.
    captura(page, "sin-conexion")
    assert github.producto("Banana")["estado"] == antes, "no se pudo haber guardado"
    internet.volver(page)
    hasta_que(page, lambda: github.producto("Banana")["estado"] != antes, "se guardó")
    expect(banda).to_be_hidden()


def test_sin_conexion_se_abre_y_se_puede_usar(abrir: Abrir, internet: Internet) -> None:
    page = abrir(service_workers="allow")
    guardada_en_el_dispositivo(page)
    internet.cortar(page)
    banana = producto(page, "Banana")
    antes = banana.get_attribute("data-estado") or ""
    banana.locator(".tilde").click()
    expect(page.locator("#banda")).to_contain_text("Sin conexión", timeout=10000)
    page.reload()
    expect(banana).to_be_visible(timeout=10000)
    expect(banana).not_to_have_attribute("data-estado", antes)


@pytest.mark.skipif(MOTOR == "webkit", reason="ahí no se puede simular que vuelve GitHub")
def test_abrir_sin_copia_y_sin_conexion(abrir: Abrir, internet: Internet) -> None:
    """Al volver Internet, la lista carga sola."""
    page = abrir(service_workers="allow")
    guardada_en_el_dispositivo(page)
    page.evaluate("""() => {
      const copias = Object.keys(localStorage).filter((k) => k.startsWith('changuito:copia:'));
      for (const clave of copias) localStorage.removeItem(clave);
    }""")
    internet.cortar(page)
    page.reload()
    expect(page.locator("#banda")).to_contain_text("No hay conexión", timeout=10000)
    expect(page.locator(".producto")).to_have_count(0)
    internet.volver(page)
    expect(page.locator(".producto")).to_have_count(140, timeout=10000)
    expect(page.locator("#banda")).to_be_hidden()
    expect(page.locator("#contenido")).not_to_have_attribute("inert", "")


def test_github_caido_con_copia(abrir: Abrir, github: GitHubSimulado) -> None:
    """La lista se muestra al instante con la copia de esta compu, y se puede usar."""
    page = abrir()
    github.listas_caidas = True
    page.reload()
    expect(page.locator(".producto")).to_have_count(140, timeout=10000)
    expect(page.locator("#banda")).to_be_visible()
    expect(page.locator("#contenido")).not_to_have_attribute("inert", "")
    github.listas_caidas = False
    page.click("#banda button")
    expect(page.locator("#banda")).to_be_hidden()


def test_version_nueva(abrir: Abrir, copia: Path) -> None:
    """Se baja sola y se ofrece; si no se acepta, se usa la próxima vez."""
    page = abrir(service_workers="allow")
    guardada_en_el_dispositivo(page)
    html = page.locator("html")
    for nombre in ("segunda-version", "tercera-version"):
        publicar_otra_version(copia, nombre)
        # Lo que hace el navegador cada tanto: mirar si cambió sw.js.
        page.evaluate("""async () => {
          const registro = await navigator.serviceWorker.getRegistration();
          await registro.update();
        }""")
        expect(aviso(page)).to_contain_text("Hay una versión nueva de Changuito.", timeout=10000)
        if nombre == "segunda-version":
            captura(page, "version-nueva")
            aviso(page).locator("button").click()
        else:
            page.reload()
        expect(html).to_have_attribute("data-version", re.compile(f"-{nombre}$"), timeout=10000)
        expect(page.locator(".producto").first).to_be_visible(timeout=10000)


ESPIAR = """
const pedir = window.fetch;
window.fetch = (url, opciones) => {
  if (opciones?.method === "PUT") {
    window.guardado = { keepalive: opciones.keepalive, ms: performance.now() - window.inicio };
  }
  return pedir(url, opciones);
};
"""


def test_al_cerrar_enseguida_se_guarda_igual(abrir: Abrir, github: GitHubSimulado) -> None:
    """No espera los 0,7 s de siempre: la página puede estar cerrándose."""
    page = abrir()
    page.add_init_script(ESPIAR)
    page.reload()
    expect(page.locator(".producto")).to_have_count(140, timeout=10000)
    page.evaluate(
        """() => {
          window.inicio = performance.now();
          document.querySelector(".producto .tilde").click();
          Object.defineProperty(document, "hidden", { value: true });
          document.dispatchEvent(new Event("visibilitychange"));
        }"""
    )
    hasta_que(page, lambda: github.guardados, "se guardó")
    guardado = page.evaluate("window.guardado")
    assert guardado["keepalive"], "el navegador tiene que terminar de mandarlo"
    assert guardado["ms"] < 500
