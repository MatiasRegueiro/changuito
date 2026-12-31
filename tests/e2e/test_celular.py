"""En un celular: todo entra a lo ancho y se maneja con el dedo."""

import re
from itertools import pairwise

import pytest
from ayudas import (
    Dedo,
    abrir_ajustes,
    aviso,
    caja_de,
    captura,
    categoria,
    deshacer,
    guardar_producto,
    hasta_que,
    menu,
    pestania,
    producto,
    quieta,
)
from conftest import CELULAR, Abrir
from playwright.sync_api import Locator, Page, expect
from simulacion import GitHubSimulado


@pytest.fixture
def cel(abrir: Abrir) -> Page:
    """Matías en un celular."""
    page = abrir(**CELULAR)
    assert page.evaluate("matchMedia('(hover: none) and (pointer: coarse)').matches")
    return page


def test_todo_entra_en_la_pantalla(cel: Page) -> None:
    for ancho in (320, 360, 390):
        cel.set_viewport_size({"width": ancho, "height": 844})
        desborde = cel.evaluate("""() => {
          const { scrollWidth, clientWidth } = document.documentElement;
          return scrollWidth - clientWidth;
        }""")
        assert desborde <= 0, f"a {ancho} px la página se desborda {desborde} px"
    captura(cel, "celular-lista")
    # Lo que se toca mide al menos 44 px de alto (2,75rem).
    chicos = cel.evaluate("""() => [...document.querySelectorAll(
        '#pantalla-lista :is(button:not([hidden]), input, select)')]
      .filter((e) => e.offsetParent && !e.closest('[hidden], dialog, .menu'))
      .map((e) => [e.id || e.className, e.getBoundingClientRect().height])
      .filter(([, alto]) => alto < 43.5)""")
    assert not chicos, f"botones chicos para el dedo: {chicos[:8]}"
    # Ningún producto ocupa más de una fila por los botones (el precio sí va abajo).
    partidas = cel.evaluate("""() => [...document.querySelectorAll('.producto:not(.con-precio)')]
      .filter((f) => !f.hidden && f.querySelector('.editar').getBoundingClientRect().top
                     > f.querySelector('.tilde').getBoundingClientRect().top + 10)
      .map((f) => f.querySelector('.principal').textContent)""")
    assert not partidas, f"filas partidas: {partidas[:5]}"


def test_los_precios_no_tapan_el_carrito(cel: Page, github: GitHubSimulado) -> None:
    """Ni mientras se actualizan ni con el aviso al lado, aunque los textos sean largos."""
    carrito, boton = cel.locator("#total-carrito"), cel.locator("#actualizar-precios")
    estado = cel.locator("#estado-precios")
    escribir = "(e, texto) => { e.textContent = texto; }"

    def revisar(donde: str, *partes: Locator, aviso_de_precios: str = "") -> None:
        for ancho in (320, 360, 390, 412):
            cel.set_viewport_size({"width": ancho, "height": 844})
            carrito.evaluate(escribir, "$ 1.142.458")
            estado.evaluate(escribir, aviso_de_precios)
            cajas = [caja_de(parte) for parte in (*partes, cel.locator("#abrir-carrito"))]
            captura(cel, f"celular-{donde}-{ancho}")
            for una, otra in pairwise(cajas):
                assert una["x"] + una["width"] <= otra["x"], f"{donde}, a {ancho} px: {cajas}"
            assert cajas[-1]["x"] + cajas[-1]["width"] <= ancho, f"{donde}, a {ancho} px"

    boton.click()
    expect(boton).to_contain_text("Consultando", timeout=10000)
    github.cortes = 15  # Mientras no se sepa más, sigue diciendo lo mismo.
    revisar("consultando", boton)
    cel.set_viewport_size({"width": 360, "height": 844})
    cortado = boton.locator("> span").evaluate("e => e.scrollWidth > e.clientWidth")
    assert not cortado, "desde 360 px el texto entra completo"
    github.cortes = 0
    expect(boton).to_have_text("Actualizar precios", timeout=30000)
    expect(estado).to_have_text("1 sin actualizar")
    hasta_que(cel, lambda: github.guardados, "se guardó el link que se encontró en Día")
    cel.wait_for_timeout(300)  # Después no se vuelve a dibujar.
    largo = "Precios del 28/12 · 2 sin actualizar"
    revisar(
        "aviso-de-precios",
        boton,
        estado,
        cel.locator(".ver-fallidos .icono"),
        aviso_de_precios=largo,
    )


def test_barra_fija_y_boton_flotante(cel: Page) -> None:
    agregar = cel.locator("#agregar-producto")
    caja = caja_de(agregar)
    assert caja["y"] + caja["height"] > 844 - 40
    assert caja["x"] + caja["width"] > 390 - 40
    cel.evaluate("scrollTo(0, 1500)")
    expect(agregar).to_be_in_viewport()
    expect(cel.locator(".encabezado-lista")).to_be_in_viewport()
    captura(cel, "celular-deslizada")
    cel.evaluate("scrollTo(0, 0)")
    # Los diálogos entran en la pantalla.
    for abrir, dialogo in (
        ("#agregar-producto", "#dialogo-producto"),
        ("#abrir-carrito", "#dialogo-carrito"),
        ("#abrir-cuenta", "#dialogo-cuenta"),
    ):
        cel.click(abrir)
        caja = caja_de(cel.locator(dialogo))
        assert caja["x"] >= 0, dialogo
        assert caja["x"] + caja["width"] <= 390, dialogo
        cel.wait_for_timeout(300)  # Que termine de aparecer.
        captura(cel, f"celular{dialogo.removeprefix('#dialogo')}")
        cel.keyboard.press("Escape")
        expect(cel.locator(dialogo)).to_be_hidden()


def test_los_interruptores_estan_en_el_menu(cel: Page) -> None:
    expect(cel.locator("#comparar-dia")).to_be_hidden()
    for opcion in ("descuentos", "comparar"):
        boton = menu(cel).locator(f'[data-menu="{opcion}"]')
        expect(boton).to_have_attribute("aria-checked", "false")
        boton.click()
        expect(menu(cel).locator(f'[data-menu="{opcion}"]')).to_have_attribute(
            "aria-checked", "true"
        )
        if opcion == "descuentos":
            captura(cel, "celular-menu")
        cel.keyboard.press("Escape")
    expect(cel.locator(".hoja")).to_have_attribute("data-comparar", "")
    captura(cel, "celular-comparar")


def test_tocar_marca_y_desplazar_no_arrastra(cel: Page, github: GitHubSimulado) -> None:
    banana = producto(cel, "Banana")
    banana.scroll_into_view_if_needed()
    estado = banana.get_attribute("data-estado") or ""
    banana.locator(".tilde").tap()
    expect(banana).not_to_have_attribute("data-estado", estado)
    cel.wait_for_timeout(900)
    jugo = producto(cel, "Jugo de naranja")
    cel.evaluate("(y) => scrollBy(0, y)", caja_de(jugo)["y"] - 300)
    caja = caja_de(jugo.locator(".tilde"))
    dedo, x, y = Dedo(cel), caja["x"] + 20, caja["y"] + caja["height"] / 2
    dedo.apoyar(x, y, espera=0)
    dedo.mover(x, y - 60)
    cel.wait_for_timeout(600)
    expect(cel.locator(".arrastrando, .fantasma-arrastre")).to_have_count(0)
    dedo.levantar()
    # Mantener apretado y soltar en el mismo lugar: no cambia nada.
    guardados = len(github.guardados)
    dedo.arrastrar(jugo.locator(".principal"), jugo.locator(".principal"))
    cel.wait_for_timeout(900)
    expect(cel.locator(".fantasma-arrastre, .arrastrando, .destino")).to_have_count(0)
    assert jugo.get_attribute("data-estado") == "no_falta"
    assert len(github.guardados) == guardados


def test_arrastrar_con_el_dedo(cel: Page) -> None:
    jugo = producto(cel, "Jugo de naranja")
    botiquin = categoria(cel, "Botiquín")
    dedo = Dedo(cel)
    cel.evaluate("(y) => scrollBy(0, y)", caja_de(jugo)["y"] - 300)
    dedo.arrastrar(jugo.locator(".principal"), botiquin.locator("h2"))
    expect(aviso(cel)).to_contain_text("«Jugo de naranja» pasó a Botiquín.")
    expect(botiquin.locator(".principal", has_text="Jugo de naranja")).to_have_count(1)
    expect(cel.locator(".fantasma-arrastre, .arrastrando")).to_have_count(0)
    assert jugo.get_attribute("data-estado") == "no_falta"  # Soltar no cuenta como tocar.
    captura(cel, "celular-arrastre")
    deshacer(cel)
    expect(botiquin.locator(".principal", has_text="Jugo de naranja")).to_have_count(0)
    # A la pestaña Farmacity (las pestañas quedan arriba, fijas).
    jugo.scroll_into_view_if_needed()
    dedo.arrastrar(jugo.locator(".principal"), pestania(cel, "Farmacity"))
    expect(aviso(cel)).to_contain_text("«Jugo de naranja» pasó a Farmacity (Bebidas)")
    deshacer(cel)
    expect(jugo).to_have_count(1)


def test_el_nombre_de_lo_que_se_arrastra_queda_centrado_sobre_el_dedo(cel: Page) -> None:
    jugo = producto(cel, "Jugo de naranja")
    cel.evaluate("(y) => scrollBy(0, y)", caja_de(jugo)["y"] - 300)
    caja = caja_de(jugo.locator(".principal"))
    dedo, x, y = Dedo(cel), caja["x"] + caja["width"] / 2, caja["y"] + caja["height"] / 2
    dedo.apoyar(x, y)
    cartel = cel.locator(".fantasma-arrastre")
    for dedo_x, dedo_y in ((x, y), (200, y + 90), (10, y), (380, y)):
        dedo.mover(dedo_x, dedo_y)
        caja = caja_de(cartel)
        derecha = caja["x"] + caja["width"]
        assert abs(caja["y"] + caja["height"] - dedo_y) <= 1, "el dedo va en el borde de abajo"
        if 100 < dedo_x < 290:
            assert abs((caja["x"] + derecha) / 2 - dedo_x) <= 1, "y en el medio"
        assert caja["x"] >= 0, "sin salirse de la pantalla"
        assert derecha <= 390, "sin salirse de la pantalla"
    dedo.mover(200, y + 90)
    captura(cel, "celular-cartel")
    dedo.mover(x, y)
    dedo.levantar()


def test_con_el_dedo_en_el_borde_la_lista_se_desliza_sola(cel: Page) -> None:
    jugo = producto(cel, "Jugo de naranja")
    cel.evaluate("(y) => scrollBy(0, y)", caja_de(jugo)["y"] - 300)
    caja = caja_de(jugo.locator(".principal"))
    dedo, x = Dedo(cel), caja["x"] + 30
    dedo.apoyar(x, caja["y"] + caja["height"] / 2)
    antes = cel.evaluate("scrollY")
    dedo.mover(x, 820)
    hasta_que(cel, lambda: cel.evaluate("scrollY") > antes + 300, "se deslizó")
    dedo.mover(x, 420)
    cel.wait_for_timeout(100)
    # Justo ahí puede haber quedado el espacio entre dos categorías.
    y, debajo = cel.evaluate(
        """(x) => [420, 470, 520]
          .map((y) => [y, document.elementFromPoint(x, y).closest(".categoria")])
          .filter(([, categoria]) => categoria)
          .map(([y, categoria]) => [y, categoria.querySelector("h2").textContent])[0]""",
        x,
    )
    dedo.mover(x, y)
    dedo.levantar()
    expect(aviso(cel)).to_contain_text(f"«Jugo de naranja» pasó a {debajo}.")


def test_lo_que_se_senala_queda_a_la_vista(cel: Page) -> None:
    """Aunque esté lejos, y sin que lo tapen el encabezado ni el aviso."""
    for nombre, lugar in (("Vinagre de prueba", -1), ("Aceite de prueba", 0)):
        cel.click("#agregar-producto")
        cel.fill("#producto-nombre", nombre)
        opciones = cel.locator("#producto-categoria option:not([hidden])").all_text_contents()[:-1]
        cel.select_option("#producto-categoria", label=opciones[lugar])
        guardar_producto(cel)
        nuevo = producto(cel, nombre)
        expect(nuevo).to_have_class(re.compile("recien-movido"))
        quieta(cel)
        captura(cel, f"celular-senalado{lugar}")
        fila, encabezado = caja_de(nuevo), caja_de(cel.locator(".encabezado-lista"))
        assert encabezado["y"] + encabezado["height"] < fila["y"]
        assert fila["y"] + fila["height"] < caja_de(aviso(cel))["y"]


def test_modo_oscuro(cel: Page) -> None:
    abrir_ajustes(cel)
    cel.select_option("#tema", label="Oscuro")
    cel.keyboard.press("Escape")
    expect(cel.locator("html")).to_have_attribute("data-tema", "oscuro")
    captura(cel, "celular-oscuro")
    cel.reload()
    expect(cel.locator("html")).to_have_attribute("data-tema", "oscuro")
    abrir_ajustes(cel)
    cel.select_option("#tema", label="Como el dispositivo")
    for del_dispositivo, tema in (("light", "claro"), ("dark", "oscuro")):
        cel.emulate_media(color_scheme=del_dispositivo)
        expect(cel.locator("html")).to_have_attribute("data-tema", tema)


def test_en_el_menu_todas_las_opciones_empiezan_en_el_mismo_lugar(cel: Page) -> None:
    """También las que se prenden y apagan, estén como estén."""
    comienzos = """opciones => opciones.map((opcion) => {
      const texto = document.createRange();
      texto.selectNodeContents(opcion);
      return Math.round(texto.getBoundingClientRect().left);
    })"""
    for _ in range(2):  # Apagadas y prendidas.
        cel.click("#abrir-acciones")
        opciones = cel.locator("#menu-acciones [role^=menuitem]:visible")
        expect(opciones.filter(has_text="Comparar con Día")).to_be_visible()
        assert len(set(opciones.evaluate_all(comienzos))) == 1
        captura(cel, "celular-menu-tildes")
        cel.click("[data-menu=comparar]")


def test_el_simbolo_de_urgente_es_un_circulo(cel: Page) -> None:
    """Entero cuando es urgente; si no, no se dibuja nada."""
    urgente = producto(cel, "Leche descremada").locator(".urgente")
    circulo = """e => {
      const { width, height, borderTopLeftRadius, maskImage, opacity, scale } =
        getComputedStyle(e, "::before");
      return { redondo: width === height && borderTopLeftRadius === "50%",
               sinRecortes: maskImage === "none", opacity, scale };
    }"""
    entero = {"redondo": True, "sinRecortes": True, "opacity": "1", "scale": "1"}
    assert urgente.evaluate(circulo)["opacity"] == "0"
    urgente.tap()
    expect(urgente).to_have_attribute("aria-pressed", "true")
    hasta_que(cel, lambda: urgente.evaluate(circulo) == entero, "se dibujó el círculo")
    captura(cel, "celular-urgente")
