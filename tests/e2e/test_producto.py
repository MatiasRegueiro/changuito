"""Agregar y editar productos, con y sin los datos de la tienda."""

import re

from ayudas import (
    abrir_producto,
    aviso,
    caja_de,
    captura,
    confirmar,
    guardar_producto,
    hasta_que,
    pestania,
    producto,
)
from conftest import Abrir
from playwright.sync_api import expect
from simulacion import FIDEOS_D, IBU_F, LECHE_C, NUEVO_C, NUEVO_D, GitHubSimulado


def test_traer_datos_en_farmacity_con_categoria_nueva(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    pestania(page, "Farmacity").click()
    page.click("#agregar-producto")
    expect(page.locator("#producto-pestania")).to_have_value("t-farmacity")
    expect(page.locator("#campo-categoria-nueva")).to_be_visible()  # Todavía no hay ninguna.
    expect(page.locator("#etiqueta-link")).to_have_text("Link de Farmacity")
    expect(page.locator("#campo-dia")).to_be_hidden()
    page.fill("#producto-link", IBU_F.replace("www.", "") + "?skuId=9")
    page.click("#traer-datos")
    expect(page.locator("#ayuda-tiendas")).to_contain_text("Precio en Farmacity", timeout=30000)
    for campo, valor in {
        "nombre": "Ibuprofeno 400 mg",
        "marca": "Actron",
        "cantidad": "20",
        "unidad": "u",
        "link": IBU_F,
    }.items():
        expect(page.locator(f"#producto-{campo}")).to_have_value(valor)
    page.fill("#producto-categoria-nueva", "Remedios")
    captura(page, "producto-farmacity")
    guardar_producto(page)
    ibu = producto(page, "Ibuprofeno 400 mg")
    expect(ibu.locator(".detalle")).to_have_text("Actron · 20 u")
    expect(ibu.locator(".ver-precio")).to_have_attribute(
        "aria-label", re.compile(r"^Farmacity\. 40% con Tu Farmacity: \$\s4\.404\.$")
    )
    expect(pestania(page, "Farmacity").locator(".faltan-pestania")).to_have_text("1")
    hasta_que(page, lambda: len(github.lista()["productos"]) == 141, "se guardó")
    remedios = next(c for c in github.lista()["categorias"] if c["nombre"] == "Remedios")
    guardado = github.producto("Ibuprofeno 400 mg")
    assert remedios["pestania"] == "t-farmacity"
    assert (guardado["link"], guardado["dia"], guardado["categoria"]) == (IBU_F, "", remedios["id"])


def test_al_pegar_el_link_se_completa_todo(abrir: Abrir) -> None:
    """También el link de Día y la categoría: la de los otros productos de ese rubro."""
    page = abrir()
    page.fill("#buscar", NUEVO_C + "?skuId=1")
    page.keyboard.press("ControlOrMeta+A")
    page.keyboard.press("ControlOrMeta+X")
    page.click("#agregar-producto")
    expect(page.locator("#producto-link")).to_be_focused()
    expect(page.locator("#producto-categoria")).to_have_value("")  # «Elegí una…»
    page.keyboard.press("ControlOrMeta+V")
    ayuda = page.locator("#ayuda-tiendas")
    expect(ayuda).to_contain_text("Arrancando la consulta…")
    expect(page.locator("#producto-link")).to_have_value(NUEVO_C)
    expect(ayuda).to_contain_text("Precio en Carrefour", timeout=30000)
    expect(ayuda).to_contain_text("el link de Día")
    expect(page.locator("#producto-nombre")).to_have_value("Yerba mate suave")
    expect(page.locator("#producto-dia")).to_have_value(NUEVO_D)
    expect(page.locator("#producto-categoria option:checked")).to_have_text("Almacén")
    captura(page, "producto-carrefour")
    guardar_producto(page)
    expect(producto(page, "Yerba mate suave").locator(".detalle")).to_have_text("Playadito · 1 kg")


def test_buscar_en_dia_desde_el_producto(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    abrir_producto(page, "Fideos tirabuzón")
    expect(page.locator("#producto-dia")).to_have_value("")
    page.click("#buscar-dia")
    expect(page.locator("#producto-dia")).to_have_value(FIDEOS_D, timeout=30000)
    page.click("#dialogo-producto [data-cerrar]")
    page.wait_for_timeout(900)
    assert github.producto("Fideos tirabuzón")["dia"] == ""  # Sin guardar, no cambia.


def test_un_tamanio_de_mil_o_mas_no_se_arruina(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    for escrito in ("1500", "1.500"):
        abrir_producto(page, "Banana")
        page.fill("#producto-cantidad", escrito)
        page.select_option("#producto-unidad", "g")
        guardar_producto(page)
        expect(producto(page, "Banana").locator(".detalle")).to_have_text("1.500 g")
    # Abrir y guardar sin tocar nada no cambia nada.
    abrir_producto(page, "Banana")
    expect(page.locator("#producto-cantidad")).to_have_value("1500")
    guardar_producto(page)
    expect(producto(page, "Banana").locator(".detalle")).to_have_text("1.500 g")
    hasta_que(page, lambda: github.producto("Banana")["cantidad"] == 1500, "se guardó")


def test_un_producto_repetido_se_rechaza(abrir: Abrir) -> None:
    page = abrir()
    page.click("#agregar-producto")
    page.fill("#producto-nombre", "arroz parboil en bolsa")
    page.fill("#producto-marca", "gallo oro")
    page.fill("#producto-cantidad", "1")
    page.select_option("#producto-unidad", "kg")
    page.select_option("#producto-categoria", label="Bebidas")
    guardar_producto(page)
    expect(page.locator("#dialogo-producto .error")).to_contain_text("Ya está en la lista")


def test_un_link_de_otra_tienda(abrir: Abrir) -> None:
    page = abrir()
    pestania(page, "Farmacity").click()
    page.click("#agregar-producto")
    page.fill("#producto-link", LECHE_C)
    page.locator("#producto-link").dispatch_event("change")
    expect(page.locator("#dialogo-producto .error")).to_contain_text(
        "Ese link es de Carrefour, no de Farmacity."
    )
    # Al elegir su pestaña sirve; al volver, se quita.
    page.select_option("#producto-pestania", "t-carrefour")
    expect(page.locator("#etiqueta-link")).to_have_text("Link de Carrefour")
    expect(page.locator("#campo-dia")).to_be_visible()
    expect(page.locator("#producto-link")).to_have_value(LECHE_C)
    page.select_option("#producto-pestania", "t-farmacity")
    expect(page.locator("#producto-link")).to_have_value("")
    expect(page.locator("#ayuda-tiendas")).to_contain_text(
        "Se quitó un link que no corresponde a Farmacity."
    )


def test_no_se_pierde_lo_escrito_sin_preguntar(abrir: Abrir) -> None:
    page = abrir()
    dialogo = page.locator("#dialogo-producto")
    pregunta = page.locator("#confirmar-texto")
    # Sin escribir nada, Escape cierra.
    page.click("#agregar-producto")
    page.keyboard.press("Escape")
    expect(dialogo).to_be_hidden()
    page.click("#agregar-producto")
    page.fill("#producto-nombre", "Queso crema")
    # Seleccionar un texto y soltar el mouse afuera no cuenta como un clic afuera.
    caja = caja_de(page.locator("#producto-nombre"))
    page.mouse.move(caja["x"] + 20, caja["y"] + caja["height"] / 2)
    page.mouse.down()
    page.mouse.move(20, caja["y"], steps=4)
    page.mouse.up()
    expect(pregunta).to_be_hidden()
    for cerrar in (lambda: page.keyboard.press("Escape"), lambda: page.mouse.click(20, 400)):
        cerrar()
        expect(pregunta).to_have_text("¿Cerrar sin guardar lo que escribiste?")
        page.click('#dialogo-confirmar [data-valor="no"]')
        expect(pregunta).to_be_hidden()
        expect(page.locator("#producto-nombre")).to_have_value("Queso crema")
    page.keyboard.press("Escape")
    confirmar(page)
    expect(dialogo).to_be_hidden()
    expect(producto(page, "Queso crema")).to_have_count(0)


def test_los_avisos_se_ven_sobre_un_dialogo(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    page.click("#actualizar-precios")
    page.click("#agregar-producto")
    expect(aviso(page)).to_contain_text("Se encontraron en Día", timeout=30000)
    aviso(page).locator("button").click()  # Falla si algo lo tapa.
    hasta_que(page, lambda: "noDia" in github.producto("Fideos tirabuzón"), "se deshizo")
    expect(aviso(page)).to_be_hidden()
    # Y si ya estaba a la vista cuando se abre el diálogo.
    page.click("#dialogo-producto [data-cerrar]")
    abrir_producto(page, "Banana")
    page.click("#eliminar-producto")
    confirmar(page)
    expect(aviso(page)).to_contain_text("Se eliminó «Banana».")
    page.click("#abrir-cuenta")
    captura(page, "avisos-sobre-un-dialogo")
    aviso(page).locator("button").click()
    page.keyboard.press("Escape")
    expect(producto(page, "Banana")).to_have_count(1)


def test_sin_categoria_sugerida_hay_que_elegir(abrir: Abrir) -> None:
    page = abrir()
    page.click("#agregar-producto")
    page.fill("#producto-nombre", "Velas")
    guardar_producto(page)
    expect(page.locator("#dialogo-producto .error")).to_have_text("Elegí la categoría.")
    expect(page.locator("#producto-categoria")).to_be_focused()
    page.select_option("#producto-categoria", label="Bebidas")
    # Al cambiar de pestaña, sigue en la categoría del mismo nombre, si hay.
    page.select_option("#producto-pestania", label="Farmacity")
    expect(page.locator("#campo-categoria-nueva")).to_be_visible()
    page.select_option("#producto-pestania", label="Carrefour")
    expect(page.locator("#producto-categoria")).to_have_value("")


def test_con_enter_en_el_link_se_traen_los_datos(abrir: Abrir) -> None:
    page = abrir()
    page.click("#agregar-producto")
    page.fill("#producto-link", NUEVO_C)
    page.press("#producto-link", "Enter")
    expect(page.locator("#producto-nombre")).to_have_value("Yerba mate suave", timeout=30000)
    expect(page.locator("#dialogo-producto")).to_be_visible()


def test_con_el_link_que_sugiere_el_teclado_del_celular_se_traen_los_datos(abrir: Abrir) -> None:
    """El teclado escribe de una lo que se copió, sin avisarle a la página que se pegó."""
    page = abrir()
    page.click("#agregar-producto")
    page.keyboard.insert_text(NUEVO_C)
    expect(page.locator("#producto-nombre")).to_have_value("Yerba mate suave", timeout=30000)
