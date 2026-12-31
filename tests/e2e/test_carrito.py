"""El carrito: cantidades, promos y totales."""

import re

from ayudas import abrir_ajustes, captura, hasta_que, pestania, producto
from conftest import Abrir
from playwright.sync_api import Locator, Page, expect
from simulacion import BANANA_C, IBU_F, GitHubSimulado


def fila(page: Page, nombre: str) -> Locator:
    """El renglón de un producto en el carrito."""
    nombre_exacto = page.locator(".principal", has_text=re.compile(f"^{nombre}$"))
    return page.locator(".item-carrito", has=nombre_exacto)


def test_cantidades_y_promos(abrir: Abrir) -> None:
    page = abrir()
    boton, total = page.locator("#abrir-carrito"), page.locator("#total-carrito")
    total_antes = total.text_content() or ""
    boton.click()
    expect(page.locator("#titulo-carrito")).to_have_text("Carrito de Carrefour")
    leche = fila(page, "Leche descremada")
    cantidad, subtotal = leche.locator("input"), leche.locator(".item-subtotal")
    expect(cantidad).to_have_value("1")
    expect(subtotal).to_have_text(re.compile(r"\$\s2\.980$"))
    expect(leche.locator(".item-promo")).to_have_text("Llevando 2 más: 3x2")
    leche.locator(".mas").click()
    leche.locator(".mas").click()
    expect(cantidad).to_have_value("3")
    expect(subtotal).to_have_text(re.compile(r"\$\s5\.960$"))
    expect(leche.locator(".item-promo")).to_have_text(re.compile(r"^3x2: ahorrás \$\s2\.980$"))
    expect(leche.locator(".mas")).to_be_focused()
    page.wait_for_timeout(300)
    captura(page, "carrito")
    page.keyboard.press("Escape")
    expect(total).not_to_have_text(total_antes)
    # La cantidad se recuerda al recargar, y se olvida al desmarcar.
    page.reload()
    expect(page.locator(".producto")).to_have_count(140, timeout=10000)
    boton.click()
    expect(cantidad).to_have_value("3")
    page.keyboard.press("Escape")
    tilde = producto(page, "Leche descremada").locator(".tilde")
    tilde.click()
    tilde.click()
    boton.click()
    expect(cantidad).to_have_value("1")


def test_solo_urgentes(abrir: Abrir) -> None:
    page = abrir()
    page.click("#abrir-carrito")
    total = page.locator("#carrito-total")
    todos = total.text_content() or ""
    page.click('[data-cuales="urgentes"]')
    expect(page.locator('[data-cuales="urgentes"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator('[data-cuenta-carrito="urgentes"]')).to_have_text("6")
    expect(page.locator("#carrito-sin-precio li")).to_have_count(6)
    expect(total).not_to_have_text(todos)
    expect(page.locator("#abrir-carrito")).to_have_attribute(
        "title", "Carrito de Carrefour (solo urgentes)"
    )
    page.click('[data-cuales="todos"]')
    expect(total).to_have_text(todos)


def test_el_total_siempre_a_la_vista(abrir: Abrir) -> None:
    page = abrir()
    page.click("#abrir-carrito")
    # Los que no tienen precio, al final y plegados.
    expect(page.locator("#carrito-sin-precio summary")).to_have_text(
        re.compile(r"^\d+ productos sin precio \(no se suman\)$")
    )
    expect(page.locator("#carrito-sin-precio li").first).to_be_hidden()
    dialogo = page.locator("#dialogo-carrito")
    # Una sola barra: el diálogo no se desplaza más allá de su contenido.
    sobra = dialogo.evaluate("d => d.scrollHeight - d.querySelector('.formulario').offsetHeight")
    assert sobra <= 2, f"el carrito se desplaza {sobra} px de más"
    dialogo.evaluate("d => d.scrollTo(0, 0)")
    expect(page.locator("#carrito-total")).to_be_in_viewport()


def test_promos_con_programa_en_farmacity(abrir: Abrir, github: GitHubSimulado) -> None:
    datos = github.lista()
    datos["categorias"].append({"id": "c-rem", "nombre": "Remedios", "pestania": "t-farmacity"})
    vacio = {"marca": "", "cantidad": 20, "unidad": "u", "dia": "", "estado": "falta"}
    datos["productos"].append(
        {"id": "p-ibu", "nombre": "Ibuprofeno", "categoria": "c-rem", "link": IBU_F, **vacio}
    )
    github.poner(github.ruta_de("Matías"), datos)
    github.correr()
    page = abrir()
    pestania(page, "Farmacity").click()
    page.click("#abrir-carrito")
    expect(page.locator("#titulo-carrito")).to_have_text("Carrito de Farmacity")
    expect(page.locator(".item-carrito")).to_have_count(1)
    total = page.locator("#carrito-total")
    page.check("#carrito-condicion")
    expect(total).to_have_text(re.compile(r"\$\s4\.404$"))
    page.uncheck("#carrito-condicion")
    expect(total).to_have_text(re.compile(r"\$\s7\.340$"))


def test_solo_cuentan_mis_tarjetas(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    page.click("#abrir-carrito")
    casilla, total = page.locator("#carrito-condicion"), page.locator("#carrito-total")
    expect(casilla).not_to_be_checked()  # Todavía no dijo cuáles tiene.
    expect(page.locator("#carrito-cuales")).to_have_text(
        "Tarjeta Carrefour y Mi Carrefour. Se eligen en Ajustes."
    )
    sin_tarjeta = total.text_content() or ""
    page.keyboard.press("Escape")
    abrir_ajustes(page, "Mis tarjetas y programas")
    captura(page, "ajustes-tarjetas")
    page.get_by_label("ClubDía").uncheck()
    page.get_by_label("Mi Carrefour").uncheck()
    elegidos = ["Tarjeta Carrefour", "Tu Farmacity"]
    hasta_que(page, lambda: github.lista()["ajustes"].get("programas") == elegidos, "se guardó")
    page.keyboard.press("Escape")
    page.click("#abrir-carrito")
    expect(casilla).to_be_checked()  # Como ya los eligió, se cuentan solas.
    expect(page.locator("#carrito-cuales")).to_have_text("Tarjeta Carrefour. Se eligen en Ajustes.")
    promo = fila(page, "Leche descremada").locator(".item-promo")
    expect(promo).to_have_text(re.compile(r"^15% Tarjeta Carrefour: ahorrás \$\s447$"))
    expect(total).not_to_have_text(sin_tarjeta)
    page.keyboard.press("Escape")
    abrir_ajustes(page, "Mis tarjetas y programas")
    page.get_by_label("Tarjeta Carrefour").uncheck()
    page.keyboard.press("Escape")
    page.click("#abrir-carrito")
    expect(page.locator("#carrito-programas")).to_be_hidden()
    expect(total).to_have_text(sin_tarjeta)


def test_lo_que_se_vende_por_kilo(abrir: Abrir, github: GitHubSimulado) -> None:
    github.cambiar_producto("Banana", link=BANANA_C, estado="falta")
    github.correr()
    page = abrir()
    page.click("#abrir-carrito")
    banana = fila(page, "Banana")
    cantidad, subtotal = banana.locator("input"), banana.locator(".item-subtotal")
    expect(cantidad).to_have_value("1")
    expect(banana.locator(".en-kilos")).to_be_visible()
    expect(banana.locator(".unitario")).to_have_text(re.compile(r"\$\s1\.999 por kg$"))
    banana.locator(".mas").click()  # De a medio kilo, como lo vende la tienda.
    expect(cantidad).to_have_value("1,5")
    expect(subtotal).to_have_text(re.compile(r"\$\s2\.998,50$"))
    cantidad.fill("0,7")
    github.cambiar_producto("Harina 0000", marca="Otra")  # Llega un cambio de otro dispositivo.
    page.evaluate("window.dispatchEvent(new Event('online'))")
    expect(producto(page, "Harina 0000").locator(".detalle")).to_contain_text("Otra")
    expect(cantidad).to_have_value("0,7")  # Lo que se está escribiendo no se toca.
    cantidad.press("Tab")
    expect(cantidad).to_have_value("0,5")
    expect(banana.locator(".menos")).to_be_disabled()
    captura(page, "carrito-por-kilo")
    page.reload()
    expect(page.locator(".producto")).to_have_count(140, timeout=10000)
    page.click("#abrir-carrito")
    expect(cantidad).to_have_value("0,5")
