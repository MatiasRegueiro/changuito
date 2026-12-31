"""Que todo entre y nada salte, en cualquier ancho."""

from typing import Any

import pytest
from ayudas import abrir_ajustes, aviso, caja_de, captura, menu, pestania, producto
from conftest import CELULAR, Abrir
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
    medir = """filas => filas.map((fila) => {
      const nombre = fila.querySelector(".principal").getBoundingClientRect();
      const precio = fila.querySelector(".precio .monto").getBoundingClientRect();
      const lugar = Math.round(fila.getBoundingClientRect().right - precio.right);
      return { lugar, desnivel: precio.bottom - nombre.bottom };
    })"""
    filas = page.locator(".producto.con-precio").evaluate_all(medir)
    assert len(filas) == 3
    assert len({fila["lugar"] for fila in filas}) == 1, filas
    assert all(abs(fila["desnivel"]) <= 1 for fila in filas), filas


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


@pytest.mark.parametrize("pantalla", [{}, CELULAR])
def test_al_abrir_una_seccion_de_ajustes_nada_se_mueve(
    abrir: Abrir, pantalla: dict[str, Any]
) -> None:
    """Ni la ventana ni lo que se tocó: solo baja lo que está más abajo."""
    page = abrir(**pantalla)
    dialogo = abrir_ajustes(page)
    page.wait_for_timeout(400)  # Que termine de aparecer y de cargar las personas.
    ventana = caja_de(dialogo)
    for nombre in ("Mis tarjetas y programas", "Cambiar mi contraseña", "Diagnóstico"):
        seccion = dialogo.locator("summary", has_text=nombre)
        seccion.scroll_into_view_if_needed()
        antes = caja_de(seccion)
        seccion.click()
        assert caja_de(dialogo) == ventana, f"«{nombre}» cambió la ventana"
        assert caja_de(seccion) == antes, f"«{nombre}» se corrió"
        seccion.click()


def test_en_el_carrito_el_titulo_no_se_mueve(abrir: Abrir) -> None:
    page = abrir()
    page.click("#abrir-carrito")
    page.wait_for_timeout(300)
    titulo = page.locator("#titulo-carrito")
    antes = caja_de(titulo)
    page.click("#carrito-sin-precio summary")
    assert caja_de(titulo) == antes


def test_una_seccion_que_se_abre_al_pie_se_acerca(abrir: Abrir) -> None:
    page = abrir(viewport={"width": 1366, "height": 600})
    dialogo = abrir_ajustes(page)
    page.wait_for_timeout(400)
    dialogo.locator("summary", has_text="Diagnóstico").click()
    expect(page.locator("#informe")).to_be_in_viewport(ratio=0.9)


def test_sin_animaciones_si_el_dispositivo_lo_pide(abrir: Abrir) -> None:
    page = abrir(reduced_motion="reduce")
    en_marcha = "document.getAnimations().filter((a) => a.playState === 'running').length"
    pestania(page, "Farmacity").click()
    assert page.evaluate(en_marcha) == 0
    pestania(page, "Carrefour").click()
    menu(page, "plegar")
    assert page.evaluate(en_marcha) == 0
    expect(producto(page, "Banana")).to_be_hidden()
