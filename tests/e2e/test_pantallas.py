"""Que todo entre y nada salte, en cualquier ancho."""

import pytest
from ayudas import aviso, captura, menu, producto
from conftest import Abrir
from playwright.sync_api import Page, expect
from simulacion import PRECIOS, GitHubSimulado

SOBRA = "document.documentElement.scrollWidth - document.documentElement.clientWidth"


def alto(page: Page) -> float:
    """El alto de todo lo que queda fijo arriba."""
    return page.locator(".barra-lista").evaluate("e => e.getBoundingClientRect().bottom")


@pytest.mark.parametrize("ancho", [820, 1024, 1200, 1366, 1920])
def test_el_encabezado_no_salta(abrir: Abrir, github: GitHubSimulado, ancho: int) -> None:
    """Ni mientras se actualizan los precios ni cuando aparece un aviso debajo del botón."""
    github.poner(PRECIOS, github.precios() | {"actualizado": "2026-12-01T12:00:00Z"})
    page = abrir(viewport={"width": ancho, "height": 900})
    boton = page.locator("#actualizar-precios")
    altos = {alto(page)}
    expect(boton).to_be_disabled(timeout=10000)
    altos.add(alto(page))
    expect(page.locator("#estado-precios")).to_have_text("1 sin actualizar", timeout=30000)
    altos.add(alto(page))
    assert len(altos) == 1, f"cambió de alto: {altos}"
    assert page.evaluate(SOBRA) == 0, "algo se sale de la pantalla"
    captura(page, f"ancho-{ancho}")


def test_en_una_tableta_los_interruptores_estan_en_el_menu(abrir: Abrir) -> None:
    page = abrir(viewport={"width": 1024, "height": 768})
    expect(page.locator("#comparar-dia")).to_be_hidden()
    menu(page, "comparar")
    expect(page.locator("#hoja")).to_have_attribute("data-comparar", "")


def test_los_precios_quedan_alineados(abrir: Abrir) -> None:
    """Entre sí, tengan o no el ícono al lado, y con el nombre del producto."""
    page = abrir()
    derecha = "e => Math.round(e.getBoundingClientRect().right)"
    base = "e => Math.round(e.getBoundingClientRect().bottom)"
    precios = [
        producto(page, nombre).locator('[data-columna="principal"] .monto')
        for nombre in ("Arroz parboil en bolsa", "Fideos tirabuzón")
    ]
    assert len({precio.evaluate(derecha) for precio in precios}) == 1
    nombre = producto(page, "Fideos tirabuzón").locator(".principal")
    assert abs(nombre.evaluate(base) - precios[1].evaluate(base)) <= 1


def test_lo_que_se_elimina_se_funde(abrir: Abrir) -> None:
    page = abrir()
    page.evaluate(
        """() => {
          window.fundidos = [];
          new MutationObserver((cambios) => {
            for (const { addedNodes } of cambios) {
              const imagenes = [...addedNodes].filter((n) => n.classList?.contains("yendose"));
              fundidos.push(...imagenes.map((n) => n.textContent));
            }
          }).observe(document.querySelector("#hoja"), { childList: true });
        }"""
    )
    fila = producto(page, "Fideos tirabuzón")
    fila.hover()
    fila.locator(".editar").click()
    page.click("#eliminar-producto")
    page.click('#dialogo-confirmar [data-valor="si"]')
    expect(aviso(page)).to_contain_text("Se eliminó «Fideos tirabuzón».")
    expect(page.locator(".yendose")).to_have_count(0)
    assert any("Fideos" in texto for texto in page.evaluate("fundidos"))
