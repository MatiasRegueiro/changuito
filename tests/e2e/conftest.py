"""Prepara cada prueba: la página publicada, GitHub simulado y personas que ya entraron.

Cada prueba tiene su propio GitHub y su propio navegador en blanco: no dependen una
de otra y se pueden correr de a una (``pytest -k carrito``) o varias a la vez
(``-n 4``).
"""

from __future__ import annotations

import os
import re
from collections.abc import Callable, Iterator
from typing import Any

import pytest
from ayudas import CLAVES, MOTOR, captura, entrar
from playwright.sync_api import (
    Browser,
    BrowserContext,
    Page,
    Playwright,
    expect,
    sync_playwright,
)
from simulacion import FIDEOS_C, PRECIOS, SITIO, TOKEN, GitHubSimulado, servir

# Errores esperados en la consola: archivos que todavía no existen, conflictos, GitHub
# caído, token vencido y pedidos sin conexión (todo simulado).
ESPERADOS = re.compile(r"status of (401|403|404|409|503)|ERR_(FAILED|CONNECTION_REFUSED)")
if MOTOR != "chromium":
    # Los otros dicen menos. En Safari, además, Playwright prueba un estilo al sacar una
    # captura, y el navegador anota si mide algo recién en el cuadro siguiente.
    ESPERADOS = re.compile(
        "Failed to (load resource|preconnect)|Cross-Origin Request Blocked"
        "|Refused to apply a stylesheet|ResizeObserver loop"
    )
CELULAR: dict[str, Any] = {
    "viewport": {"width": 390, "height": 844},
    "device_scale_factor": 2,
    "has_touch": True,
}
if MOTOR != "firefox":  # No sabe hacer de celular: solo la pantalla chica y el dedo.
    CELULAR["is_mobile"] = True

Abrir = Callable[..., Page]
FALLO = pytest.StashKey[bool]()


def lanzar(p: Playwright) -> Browser:
    """Abre el navegador elegido en ``$MOTOR`` (con ``$CHROME``, el Chrome de esta compu)."""
    chrome = os.environ.get("CHROME") if MOTOR == "chromium" else None
    return p[MOTOR].launch(executable_path=chrome)


@pytest.fixture(scope="session")
def navegador() -> Iterator[Browser]:
    """El navegador, uno para todas las pruebas."""
    with sync_playwright() as p:
        navegador = lanzar(p)
        yield navegador
        navegador.close()


@pytest.fixture(scope="session")
def publicado() -> Iterator[str]:
    """La dirección de la página construida (``sitio/``)."""
    servidor, direccion = servir(SITIO)
    yield direccion
    servidor.shutdown()


@pytest.fixture
def sitio(publicado: str) -> str:
    """La dirección que abren las pruebas (algunas usan otra: ver test_sin_conexion.py)."""
    return publicado


def contexto_nuevo(navegador: Browser, github: GitHubSimulado, **opciones: Any) -> BrowserContext:
    """Un navegador en blanco, conectado con el GitHub simulado."""
    opciones.setdefault("viewport", {"width": 1440, "height": 900})
    # Se prueba aparte, en test_sin_conexion.py.
    opciones.setdefault("service_workers", "block")
    if MOTOR == "webkit" and opciones["service_workers"] == "allow":
        # Con la página guardada en el dispositivo, Playwright no intercepta los pedidos
        # de Safari: que no salgan a Internet (para la página, no hay conexión con GitHub).
        opciones["proxy"] = {"server": "http://127.0.0.1:9", "bypass": "127.0.0.1"}
    contexto = navegador.new_context(
        locale="es-AR", timezone_id="America/Argentina/Buenos_Aires", **opciones
    )
    contexto.route("https://api.github.com/**", github.atender)
    contexto.route(re.compile(r".*/acceso\.json\?v=\d+$"), github.acceso_publicado)
    return contexto


def completar_configuracion(page: Page, direccion: str) -> None:
    """Completa la configuración inicial, con Matías (administra) y Sofi."""
    page.goto(direccion)
    page.fill("#conf-github", "matias")
    page.fill("#conf-token", TOKEN)
    for numero, (nombre, clave) in enumerate(CLAVES.items(), start=1):
        page.fill(f"#conf-nombre-{numero}", nombre)
        page.fill(f"#conf-clave-{numero}", clave)
        page.fill(f"#conf-repetir-{numero}", clave)


def configurar(page: Page, direccion: str) -> None:
    """Hace la configuración inicial y entra."""
    completar_configuracion(page, direccion)
    page.click("#form-configurar button[type=submit]")
    expect(page.locator("#pantalla-lista")).to_be_visible(timeout=20000)


@pytest.fixture(scope="session")
def configurado(navegador: Browser, publicado: str) -> dict[str, dict]:
    """Los archivos de GitHub después de la configuración inicial."""
    github = GitHubSimulado()
    contexto = contexto_nuevo(navegador, github)
    configurar(contexto.new_page(), publicado)
    contexto.close()
    return github.archivos


@pytest.fixture
def github(configurado: dict[str, dict]) -> GitHubSimulado:
    """GitHub con la lista de ejemplo de Matías y los precios de hoy."""
    github = GitHubSimulado(configurado)
    github.cargar_lista_de_ejemplo()
    github.correr()
    precios = github.precios()
    del precios["links"][FIDEOS_C]["equivalente_dia"]  # Todavía no se buscó en Día.
    github.poner(PRECIOS, precios)
    return github


@pytest.fixture
def errores() -> Iterator[list[str]]:
    """Lo que la página escribió como error en la consola: no tiene que haber nada raro."""
    anotados: list[str] = []
    yield anotados
    raros = [texto for texto in anotados if not ESPERADOS.search(texto)]
    assert not raros, f"errores en la consola: {raros}"


@pytest.fixture
def abrir(
    navegador: Browser,
    sitio: str,
    github: GitHubSimulado,
    errores: list[str],
    request: pytest.FixtureRequest,
) -> Iterator[Abrir]:
    """``abrir()`` da la página con Matías adentro; ``abrir("Sofi")``, con otra persona.

    ``abrir(None)`` la deja en la pantalla para entrar. Las demás opciones son las del
    navegador (por ejemplo ``**CELULAR``).
    """
    paginas: list[Page] = []

    def _abrir(nombre: str | None = "Matías", **opciones: Any) -> Page:
        page = contexto_nuevo(navegador, github, **opciones).new_page()
        page.add_init_script(
            "if (!localStorage.getItem('changuito:tema'))"
            " localStorage.setItem('changuito:tema', JSON.stringify('claro'))"
        )
        paginas.append(page)
        page.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: errores.append(str(e)))
        page.goto(sitio)
        if nombre:
            entrar(page, nombre)
            if github.lista(nombre)["productos"]:
                expect(page.locator(".producto").first).to_be_visible(timeout=10000)
        return page

    yield _abrir
    fallo = request.node.stash.get(FALLO, False)
    for numero, page in enumerate(paginas):
        if fallo and not page.is_closed():
            captura(page, f"fallo-{request.node.name}-{numero}")
        page.context.close()


@pytest.hookimpl(wrapper=True)
def pytest_runtest_makereport(item: pytest.Item, call: pytest.CallInfo) -> Any:
    """Anota si la prueba falló, para guardar lo que se veía."""
    informe = yield
    if informe.when == "call":
        item.stash[FALLO] = informe.failed
    return informe
