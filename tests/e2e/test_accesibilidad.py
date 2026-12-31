"""Accesibilidad: axe-core revisa cada pantalla (contraste, nombres, títulos, regiones)."""

from pathlib import Path
from typing import Any

import pytest
from ayudas import abrir_ajustes, entrar, menu
from conftest import CELULAR, Abrir
from playwright.sync_api import Page, expect

AXE = Path(__file__).parents[2] / "node_modules/axe-core/axe.min.js"
PROBLEMAS = """async () => {
  const { violations } = await axe.run(document, { resultTypes: ["violations"] });
  return violations.map(({ help, nodes }) => `${help}: ${nodes.map((n) => n.target).join("; ")}`);
}"""


def revisar(page: Page, donde: str) -> None:
    """No tiene que haber ningún problema."""
    page.wait_for_timeout(300)  # Que termine de aparecer: a medias, el contraste es otro.
    problemas = page.evaluate(PROBLEMAS)
    assert not problemas, f"{donde}: {problemas}"


@pytest.mark.parametrize(("tema", "pantalla"), [("Claro", {}), ("Oscuro", CELULAR)])
def test_cada_pantalla(abrir: Abrir, tema: str, pantalla: dict[str, Any]) -> None:
    page = abrir(None, bypass_csp=True, **pantalla)  # Si no, la página no deja cargar axe.
    page.evaluate(AXE.read_text("utf-8"))
    revisar(page, "entrar")
    entrar(page)
    expect(page.locator(".producto").first).to_be_visible(timeout=10000)
    ajustes = abrir_ajustes(page)
    page.select_option("#tema", label=tema)
    for seccion in ajustes.locator("summary:visible").all():
        seccion.click()
    revisar(page, "ajustes")
    page.keyboard.press("Escape")
    menu(page)
    revisar(page, "lista y menú")
    page.keyboard.press("Escape")
    for boton in ("#abrir-carrito", "#agregar-producto"):
        page.click(boton)
        revisar(page, boton)
        page.keyboard.press("Escape")
    menu(page, "categorias")
    revisar(page, "categorías")
