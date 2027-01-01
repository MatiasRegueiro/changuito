"""Los precios: actualizarlos, verlos, compararlos con Día y descontar promos."""

import re

from ayudas import (
    abrir_producto,
    aviso,
    caja_de,
    captura,
    deshacer,
    guardar_producto,
    hasta_que,
    menu,
    pestania,
    producto,
)
from conftest import Abrir
from playwright.sync_api import Page, expect
from simulacion import ARROZ_C, FIDEOS_C, FIDEOS_D, PARECIDOS, PRECIOS, GitHubSimulado


def boton_de_precios(page: Page) -> None:
    """Espera a que termine la actualización en curso."""
    expect(page.locator("#actualizar-precios")).to_have_text("Actualizar precios", timeout=30000)


def test_la_primera_vez_del_dia_se_actualizan_solos(abrir: Abrir, github: GitHubSimulado) -> None:
    del github.archivos[PRECIOS]
    page = abrir()
    boton = page.locator("#actualizar-precios")
    expect(boton).to_have_text("En cola…", timeout=10000)
    expect(boton).to_be_disabled()
    expect(boton).to_have_text("Consultando 4 precios…", timeout=10000)
    boton_de_precios(page)
    # De paso, se cargó el link de Día de los que tienen el mismo código de barras.
    expect(aviso(page)).to_contain_text("Se encontraron en Día 1 producto de Carrefour.")
    hasta_que(page, lambda: github.producto("Fideos tirabuzón")["dia"] == FIDEOS_D, "se cargó")
    deshacer(page)  # Se quita solo ese link, y no vuelve a cargarse solo.
    hasta_que(page, lambda: "noDia" in github.producto("Fideos tirabuzón"), "se descartó")
    fideos = github.producto("Fideos tirabuzón")
    assert (fideos["dia"], fideos["link"], fideos["noDia"]) == ("", FIDEOS_C, [FIDEOS_D])
    # Una sola vez por día, aunque se vuelva a abrir.
    page.reload()
    expect(page.locator(".producto")).to_have_count(140, timeout=10000)
    page.wait_for_timeout(1000)
    expect(boton).to_be_enabled()
    assert len(github.corridas) == 1
    # A mano se puede pedir cuando se quiera.
    menu(page, "buscar-dia")
    expect(boton).to_be_disabled()
    boton_de_precios(page)
    assert len(github.corridas) == 2
    assert github.producto("Fideos tirabuzón")["dia"] == ""


def test_si_la_actualizacion_del_dia_falla_se_avisa_y_se_reintenta(
    abrir: Abrir, github: GitHubSimulado
) -> None:
    github.poner(PRECIOS, github.precios() | {"actualizado": "2026-12-01T12:00:00Z"})
    github.lector_caido = True
    page = abrir()
    expect(aviso(page)).to_contain_text("No se pudieron actualizar los precios", timeout=10000)
    expect(page.locator("#estado-precios")).to_contain_text("Precios del 1/12/2026")
    github.lector_caido = False
    page.evaluate("""() => {
      const antes = Date.now() - 11 * 60000;
      localStorage.setItem('changuito:intentoDePrecios', JSON.stringify(antes));
    }""")  # Pasaron más de diez minutos.
    page.reload()
    expect(page.locator("#actualizar-precios")).to_be_disabled(timeout=10000)
    boton_de_precios(page)
    assert len(github.corridas) == 1


def test_revisar_parecidos_en_dia(abrir: Abrir, github: GitHubSimulado) -> None:
    """Lo parecido se ofrece, y no se carga sin confirmar."""
    github.cambiar_producto("Fideos tirabuzón", dia=FIDEOS_D)
    page = abrir()
    page.click("#actualizar-precios")
    boton_de_precios(page)
    expect(aviso(page)).to_contain_text("Hay 1 producto parecido en Día para revisar.")
    assert github.producto("Arroz parboil en bolsa")["dia"] == ""
    aviso(page).locator("button").click()
    parecidos = page.locator("#dialogo-parecidos")
    expect(parecidos.locator(".parecido-tuyo")).to_have_text(
        "Arroz parboil en bolsa Gallo Oro 1 kg"
    )
    expect(parecidos.locator("li a")).to_have_text("Arroz Parboil Gallo Oro 1 Kg.")
    page.wait_for_timeout(200)  # Que termine de aparecer.
    captura(page, "precios-parecidos")
    parecidos.locator('[data-respuesta="descartar"]').click()
    expect(parecidos.locator("li a")).to_have_text("Arroz Integral Gallo Oro 1 Kg.")
    parecidos.locator('[data-respuesta="aceptar"]').click()
    expect(parecidos.locator("#parecidos-listo")).to_be_visible()
    primero, segundo = (p["link"] for p in PARECIDOS[ARROZ_C])
    hasta_que(page, lambda: github.producto("Arroz parboil en bolsa")["dia"] == segundo, "guardó")
    assert github.producto("Arroz parboil en bolsa")["noDia"] == [primero]


def test_los_que_no_se_pudieron_actualizar(abrir: Abrir) -> None:
    page = abrir()
    expect(page.locator("#estado-precios")).to_have_text("1 sin actualizar")
    expect(page.locator("#actualizar-precios")).to_have_attribute(
        "title", re.compile(r"^Precios de hoy a las \d\d:\d\d$")
    )
    # Debajo de «Actualizar precios».
    boton, estado = (
        caja_de(page.locator("#actualizar-precios")),
        caja_de(page.locator("#estado-precios")),
    )
    assert estado["y"] >= boton["y"] + boton["height"] - 1
    page.locator(".ver-fallidos").hover()
    detalle = page.locator("#detalle-fallidos")
    expect(detalle.locator(".fallido strong")).to_have_text(
        "Arroz parboil en bolsa Gallo Oro 1 kg (Carrefour)"
    )
    expect(detalle.locator(".fallido span")).to_contain_text("no respondió")
    captura(page, "precios-fallidos")
    detalle.locator(".fallido").click()
    expect(producto(page, "Arroz parboil en bolsa")).to_have_class(re.compile("recien-movido"))
    page.mouse.move(5, 500)
    expect(detalle).to_be_hidden()


def test_detalle_de_un_precio(abrir: Abrir) -> None:
    page = abrir()
    leche = producto(page, "Leche descremada")
    celda = leche.locator('.precio[data-columna="principal"]')
    expect(celda.locator(".monto")).to_have_text(re.compile(r"\$\s2\.980"))
    assert celda.locator(".monto").get_attribute("rel") == "noopener noreferrer"
    expect(leche.locator('.precio[data-columna="dia"]')).to_be_hidden()
    detalle = page.locator("#detalle-precio")
    expect(detalle).to_be_hidden()
    celda.locator(".monto").hover()
    # Solo la mejor promo: el 15% con tarjeta no conviene más que el 3x2.
    expect(detalle.locator("span")).to_have_text(
        [re.compile(r"^3x2: llevando 3, \$\s1\.987 c/u \(máximo 24\)$")]
    )
    page.mouse.move(5, 5)
    expect(detalle).to_be_hidden()
    arroz = producto(page, "Arroz parboil en bolsa")
    expect(arroz.locator(".precio-viejo")).to_have_count(1)
    expect(arroz.locator(".nota-precio")).to_have_text("del 28/11/2026")
    arroz.locator(".ver-precio").click()
    expect(detalle).to_have_text(
        re.compile(r"antes \$\s2\.100No se pudo actualizar: es el precio del 28/11/2026$")
    )
    page.keyboard.press("Escape")
    expect(detalle).to_be_hidden()
    captura(page, "precios-carrefour")


def test_comparar_con_dia_y_descuentos(abrir: Abrir) -> None:
    page = abrir()
    leche = producto(page, "Leche descremada")
    celda = leche.locator('.precio[data-columna="principal"]')
    dia = leche.locator('.precio[data-columna="dia"]')
    page.click("#comparar-dia")
    expect(dia.locator(".monto")).to_have_text(re.compile(r"\$\s2\.235"))
    expect(dia).to_have_class(re.compile("mas-barato"))
    expect(page.locator(".columnas").first).to_contain_text("Carrefour")
    page.click("#con-descuento")
    expect(celda.locator(".monto")).to_have_text(re.compile(r"\$\s1\.987$"))
    expect(celda.locator(".nota-precio")).to_have_text("3x2")
    # Día, con su 2do al 50%, sale 1.676 por unidad: sigue siendo más barato.
    expect(dia.locator(".monto")).to_have_text(re.compile(r"\$\s1\.676$"))
    expect(dia.locator(".nota-precio")).to_have_text("2do al 50%")
    expect(dia).to_have_class(re.compile("mas-barato"))
    expect(celda).not_to_have_class(re.compile("mas-barato"))
    leche.scroll_into_view_if_needed()
    captura(page, "precios-comparar-con-descuento")
    page.reload()  # Se recuerda en este dispositivo.
    expect(page.locator("#comparar-dia")).to_have_attribute("aria-pressed", "true", timeout=10000)
    # Solo en Carrefour.
    pestania(page, "Farmacity").click()
    expect(page.locator("#comparar-dia")).to_be_hidden()
    expect(menu(page).locator('[data-menu="buscar-dia"]')).to_be_hidden()
    page.keyboard.press("Escape")
    expect(page.locator("#estado-precios")).to_have_text("")
    captura(page, "precios-farmacity-vacia")


def test_un_link_de_dia_puesto_a_mano_deja_de_estar_descartado(
    abrir: Abrir, github: GitHubSimulado
) -> None:
    github.cambiar_producto("Fideos tirabuzón", noDia=[FIDEOS_D])
    page = abrir()
    abrir_producto(page, "Fideos tirabuzón")
    page.fill("#producto-dia", FIDEOS_D)
    guardar_producto(page)
    hasta_que(page, lambda: github.producto("Fideos tirabuzón")["dia"] == FIDEOS_D, "se guardó")
    assert "noDia" not in github.producto("Fideos tirabuzón")


def test_recargar_o_perder_un_momento_la_conexion_no_corta_la_actualizacion(
    abrir: Abrir, github: GitHubSimulado
) -> None:
    page = abrir()
    boton = page.locator("#actualizar-precios")
    boton.click()
    hasta_que(page, lambda: github.corridas, "se pidió")
    github.cortes = 3
    page.reload()
    expect(boton).to_be_disabled(timeout=10000)
    boton_de_precios(page)
    assert not github.cortes
    assert len(github.corridas) == 1
    expect(page.locator("#banda")).to_be_hidden()


def test_si_la_tienda_mueve_un_producto_se_corrige_el_link(
    abrir: Abrir, github: GitHubSimulado
) -> None:
    nuevo = FIDEOS_C.replace("matarazzo", "matarazzo-nuevo")
    precios = github.precios()
    precios["links"][nuevo] = precios["links"][FIDEOS_C] | {"precio": 1777}
    precios["links"][FIDEOS_C]["reemplazo"] = nuevo
    github.poner(PRECIOS, precios)
    page = abrir()
    expect(aviso(page)).to_contain_text("Se corrigió el link de 1 producto")
    monto = producto(page, "Fideos tirabuzón").locator("[data-columna=principal] .monto")
    expect(monto).to_have_text("$ 1.777")
    expect(monto).to_have_attribute("href", nuevo)
    hasta_que(page, lambda: github.producto("Fideos tirabuzón")["link"] == nuevo, "se guardó")


def test_sin_stock(abrir: Abrir, github: GitHubSimulado) -> None:
    """Se dice en la lista, y en el carrito no suma."""
    precios = github.precios()
    precios["links"][FIDEOS_C]["disponible"] = False
    github.poner(PRECIOS, precios)
    github.cambiar_producto("Fideos tirabuzón", estado="falta")
    page = abrir()
    monto = producto(page, "Fideos tirabuzón").locator("[data-columna=principal] .monto")
    expect(monto).to_have_text("sin stock")
    page.click("#abrir-carrito")
    expect(page.locator("#lista-carrito")).not_to_contain_text("Fideos tirabuzón")
    expect(page.locator("#dialogo-carrito")).to_contain_text("sin precio.")
