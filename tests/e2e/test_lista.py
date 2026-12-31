"""La lista: marcar, filtrar, buscar, arrastrar, ordenar, categorías y pestañas."""

import json
import re

from ayudas import (
    abrir_ajustes,
    abrir_producto,
    arrastrar,
    aviso,
    caja_de,
    captura,
    categoria,
    confirmar,
    deshacer,
    empezar_a_arrastrar,
    guardar_producto,
    hasta_que,
    menu,
    pestania,
    producto,
)
from conftest import Abrir
from playwright.sync_api import expect
from simulacion import LECHE_C, LECHE_D, LISTA_DE_EJEMPLO, GitHubSimulado

RESUMEN = re.compile(r"^((Falta 1|Faltan \d+)(\d+ urgentes?)?)?\d+ productos?$")
ABIERTAS = ".categoria details[open]"


# --- Marcar y filtrar ----------------------------------------------------------------------


def test_desmarcar_y_deshacer(abrir: Abrir) -> None:
    page = abrir()
    faltan, urgentes = (page.locator(f'[data-cuenta="{c}"]') for c in ("faltan", "urgentes"))
    menu(page, "desmarcar-todo")
    expect(page.locator("#confirmar-texto")).to_have_text(
        "¿Desmarcar 37 productos marcados en Carrefour?"
    )
    confirmar(page)
    expect(faltan).to_have_text("0")
    deshacer(page)
    expect(faltan).to_have_text("37")
    menu(page, "desmarcar-urgentes")
    expect(page.locator("#confirmar-texto")).to_have_text(
        "¿Desmarcar 6 productos urgentes en Carrefour?"
    )
    confirmar(page)
    expect(urgentes).to_have_text("0")
    expect(faltan).to_have_text("31")
    expect(menu(page).locator('[data-menu="desmarcar-urgentes"]')).to_be_hidden()
    page.keyboard.press("Escape")
    deshacer(page)
    expect(urgentes).to_have_text("6")


def test_resumen_de_cada_categoria_y_colapsar_todo(abrir: Abrir) -> None:
    page = abrir()
    textos = page.locator(".resumen").all_text_contents()
    assert textos
    assert all(RESUMEN.match(x) for x in textos), textos
    assert any("urgente" in x for x in textos), textos
    expect(page.locator(".resumen-total").first).to_be_hidden()
    expect(menu(page).locator('[data-menu="plegar"]')).to_have_text("Colapsar todo")
    page.click('[data-menu="plegar"]')
    expect(page.locator(ABIERTAS)).to_have_count(0)
    expect(page.locator(".resumen-total").first).to_be_visible()
    captura(page, "lista-colapsada")
    page.reload()  # Se recuerda en este dispositivo.
    expect(page.locator(".categoria").first).to_be_visible(timeout=10000)
    expect(page.locator(ABIERTAS)).to_have_count(0)
    # Una sola, tocando su título.
    page.locator(".titulo-categoria h2").first.click()
    expect(page.locator(ABIERTAS)).to_have_count(1)
    menu(page, "plegar")
    expect(page.locator(ABIERTAS)).to_have_count(0)
    expect(menu(page).locator('[data-menu="plegar"]')).to_have_text("Expandir todo")
    page.click('[data-menu="plegar"]')
    expect(page.locator(".categoria details:not([open])")).to_have_count(0)


# --- Buscar --------------------------------------------------------------------------------


def test_buscar_por_palabras_sueltas(abrir: Abrir) -> None:
    page = abrir()
    page.keyboard.press("/")
    for texto, nombre in (
        ("parboil oro", "Arroz parboil en bolsa"),
        ("DESCREMADA leche", "Leche descremada"),
        ("1 kg gallo", "Arroz parboil en bolsa"),
    ):
        page.fill("#buscar", texto)
        expect(page.locator(".producto:visible")).to_have_count(1)
        expect(producto(page, nombre)).to_be_visible()
    page.fill("#buscar", "leche entera de cabra")
    expect(page.locator(".producto:visible")).to_have_count(0)
    page.keyboard.press("Escape")
    expect(page.locator("#buscar")).to_have_value("")


def test_buscar_no_deja_abiertas_las_categorias_cerradas(abrir: Abrir) -> None:
    page = abrir()
    menu(page, "plegar")
    expect(page.locator(ABIERTAS)).to_have_count(0)
    page.fill("#buscar", "banana")
    expect(producto(page, "Banana")).to_be_visible()
    page.fill("#buscar", "")
    expect(page.locator(ABIERTAS)).to_have_count(0)


def test_buscar_lo_que_esta_en_otra_pestania(abrir: Abrir) -> None:
    page = abrir()
    page.fill("#buscar", "banana")
    pestania(page, "Farmacity").click()
    caja = page.locator("#sin-resultados")
    expect(caja).to_contain_text("No hay ningún producto que coincida con «banana» en Farmacity.")
    captura(page, "lista-buscar-en-otra")
    caja.locator("button", has_text="En Carrefour hay 1").click()
    expect(pestania(page, "Carrefour")).to_have_attribute("aria-selected", "true")
    expect(producto(page, "Banana")).to_be_visible()
    expect(page.locator("#buscar")).to_have_value("banana")


def test_agregar_lo_que_no_se_encontro(abrir: Abrir) -> None:
    page = abrir()
    page.fill("#buscar", "ibuprofeno")
    page.locator("#sin-resultados button", has_text="Agregar «ibuprofeno»").click()
    expect(page.locator("#producto-nombre")).to_have_value("ibuprofeno")
    page.click("#dialogo-producto [data-cerrar]")
    # Si lo que se agrega no coincide con la búsqueda, la búsqueda se borra para mostrarlo.
    page.fill("#buscar", "leche")
    page.click("#agregar-producto")
    page.fill("#producto-nombre", "Zapallo")
    page.select_option("#producto-categoria", label="Frutas y verduras")
    guardar_producto(page)
    expect(producto(page, "Zapallo")).to_be_visible()
    expect(page.locator("#buscar")).to_have_value("")


# --- Arrastrar -----------------------------------------------------------------------------


def test_arrastrar_a_otra_categoria(abrir: Abrir) -> None:
    page = abrir()
    bebidas = categoria(page, "Bebidas")
    bebidas.locator("h2").scroll_into_view_if_needed()
    arrastrar(page, producto(page, "Salsa para pizza").locator(".principal"), bebidas.locator("h2"))
    expect(bebidas.locator(".principal", has_text="Salsa para pizza")).to_have_count(1)
    expect(aviso(page)).to_contain_text("«Salsa para pizza» pasó a Bebidas.")
    deshacer(page)
    expect(bebidas.locator(".principal", has_text="Salsa para pizza")).to_have_count(0)


def test_arrastrar_a_otra_pestania_quita_los_links(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    leche = producto(page, "Leche descremada")
    leche.scroll_into_view_if_needed()
    arrastrar(page, leche.locator(".principal"), pestania(page, "Farmacity"))
    expect(aviso(page).locator("span")).to_have_text(
        "«Leche descremada» pasó a Farmacity (Lácteos y frescos), sin sus links."
    )
    expect(page.locator(".producto")).to_have_count(139)
    hasta_que(page, lambda: not github.producto("Leche descremada")["link"], "se quitó el link")
    assert github.producto("Leche descremada")["dia"] == ""
    deshacer(page)  # Vuelve con sus links, y sin la categoría que se había creado.
    expect(page.locator(".producto")).to_have_count(140)
    hasta_que(page, lambda: github.producto("Leche descremada")["link"] == LECHE_C, "volvió")
    assert github.producto("Leche descremada")["dia"] == LECHE_D
    assert not [c for c in github.lista()["categorias"] if c["pestania"] == "t-farmacity"]


def test_arrastrar_una_categoria_entera(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    almacen = categoria(page, "Almacén")
    cantidad = almacen.locator(".producto").count()
    originales = {p["id"]: p for p in github.lista()["productos"]}
    arrastrar(page, almacen.locator("h2"), pestania(page, "Farmacity"))
    expect(aviso(page).locator("span")).to_have_text(
        f"«Almacén» pasó a Farmacity ({cantidad} productos; 2 quedaron sin link)."
    )
    expect(almacen).to_have_count(0)

    def donde() -> str:
        return next(c["pestania"] for c in github.lista()["categorias"] if c["nombre"] == "Almacén")

    hasta_que(page, lambda: donde() == "t-farmacity", "se guardó en Farmacity")
    deshacer(page)
    expect(almacen.locator(".producto")).to_have_count(cantidad)
    hasta_que(page, lambda: donde() == "t-carrefour", "volvió a Carrefour")
    assert {p["id"]: p for p in github.lista()["productos"]} == originales


def test_si_llegan_precios_el_arrastre_no_se_corta(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    page.click("#actualizar-precios")
    empezar_a_arrastrar(page, producto(page, "Salsa para pizza").locator(".principal"))
    expect(page.locator(".arrastrando")).to_have_count(1)
    precios = github.precios()
    precios["links"][LECHE_C]["precio"] = 3333
    github.poner(github.ruta_de("Matías").split("/listas/")[0] + "/precios.json", precios)
    expect(page.locator("#actualizar-precios")).to_have_text("Actualizar precios", timeout=30000)
    expect(page.locator(".arrastrando")).to_have_count(1)
    destino = caja_de(categoria(page, "Bebidas").locator("h2"))
    page.mouse.move(destino["x"] + 20, destino["y"] + 8, steps=8)
    page.mouse.move(destino["x"] + 22, destino["y"] + 8, steps=2)
    page.mouse.up()
    expect(
        categoria(page, "Bebidas").locator(".principal", has_text="Salsa para pizza")
    ).to_have_count(1)
    expect(page.locator(".arrastrando, .destino")).to_have_count(0)


def test_orden_libre(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    abrir_ajustes(page)
    expect(page.locator("#orden-alfabetico")).to_be_checked()
    page.uncheck("#orden-alfabetico")
    expect(page.locator("#orden-ayuda")).to_contain_text("arrastrándolos")
    page.keyboard.press("Escape")
    almacen = categoria(page, "Almacén")
    nombres = almacen.locator(".principal").all_text_contents()
    # El tercer producto de Almacén, arriba del primero.
    tercero, primero = producto(page, nombres[2]), producto(page, nombres[0])
    arrastrar(page, tercero.locator(".principal"), primero, altura=0.2)
    acomodados = [nombres[2], nombres[0], nombres[1], *nombres[3:]]
    expect(almacen.locator(".principal")).to_have_text(acomodados)
    # Y ahora, debajo del último.
    ultimo = producto(page, nombres[-1])
    arrastrar(page, tercero.locator(".principal"), ultimo, altura=0.8)
    acomodados = [*acomodados[1:], nombres[2]]
    expect(almacen.locator(".principal")).to_have_text(acomodados)
    # La primera categoría de la segunda columna, antes de Almacén.
    otra = page.evaluate("""() => {
      const titulos = [...document.querySelectorAll('.categoria h2')];
      const x0 = titulos[0].getBoundingClientRect().x;
      return titulos.find((h) => h.getBoundingClientRect().x > x0 + 100).textContent;
    }""")
    arrastrar(page, categoria(page, otra).locator("h2"), almacen.locator("h2"), altura=0.1)
    titulos = page.locator(".categoria h2")
    expect(titulos.first).to_have_text(otra)
    captura(page, "lista-orden-libre")

    def guardado() -> list[str]:
        datos = github.lista()
        return [c["nombre"] for c in datos["categorias"] if c["pestania"] == "t-carrefour"][:2]

    hasta_que(page, lambda: guardado() == [otra, "Almacén"], "se guardó el orden")
    page.reload()
    expect(titulos.first).to_have_text(otra, timeout=10000)
    abrir_ajustes(page)
    page.check("#orden-alfabetico")
    page.keyboard.press("Escape")
    expect(titulos.first).to_have_text("Almacén")
    expect(almacen.locator(".principal")).to_have_text(nombres)


def test_filtros(abrir: Abrir) -> None:
    """Lo que se compra queda a la vista, tachado, hasta cambiar de filtro."""
    page = abrir()
    visibles = page.locator(".producto:not([hidden])")
    page.click("[data-filtro=urgentes]")
    expect(visibles).to_have_count(6)
    for fila in visibles.all():
        fila.locator(".tilde").click()
    expect(visibles).to_have_count(6)
    tachado = visibles.first.locator(".nombre")
    expect(tachado).to_have_css("text-decoration-line", "line-through")
    captura(page, "lista-comprados")
    page.click("[data-filtro=faltan]")
    expect(visibles).to_have_count(31)
    page.click("[data-filtro=urgentes]")
    nada = page.locator("#sin-resultados p")
    expect(nada).to_have_text("No hay nada urgente.")
    menu(page, "desmarcar-todo")
    confirmar(page)
    page.click("[data-filtro=faltan]")
    expect(nada).to_have_text("No falta nada. Marcá lo que se esté por terminar.")
    page.reload()  # El filtro se recuerda.
    expect(nada).to_have_text("No falta nada. Marcá lo que se esté por terminar.", timeout=10000)
    page.click("[data-filtro=todo]")
    expect(visibles).to_have_count(140)


# --- Categorías y pestañas -----------------------------------------------------------------


def test_categorias(abrir: Abrir) -> None:
    page = abrir()
    page.click("#abrir-acciones")
    opcion = page.locator('[data-menu="categorias"]')
    expect(opcion).to_have_text("Categorías de Carrefour")
    opcion.click()
    filas = page.locator("#lista-categorias li")
    cantidad = filas.count()
    page.fill("#nueva-categoria", "Perfumeria")
    page.click("#form-nueva-categoria button")
    expect(filas).to_have_count(cantidad + 1)
    # «Guardar» aparece al cambiar el nombre; el guardado de lo anterior no lo pisa.
    fila = filas.filter(has=page.locator('label:text-is("Nombre de la categoría Perfumeria")'))
    expect(fila.locator("button[type=submit]")).to_be_hidden()
    campo = fila.locator("input")
    campo.fill("Perfumería")
    page.wait_for_timeout(1200)
    expect(campo).to_have_value("Perfumería")
    captura(page, "categorias")
    campo.press("Enter")
    expect(page.locator(".categoria h2", has_text="Perfumería")).to_have_count(1)
    # Una repetida se rechaza; una vacía se puede eliminar.
    page.fill("#nueva-categoria", "perfumeria")
    page.click("#form-nueva-categoria button")
    expect(page.locator("#dialogo-categorias .error")).to_have_text(
        "Ya existe la categoría «Perfumería»."
    )
    filas.locator(".enlace-peligro:visible").click()
    expect(page.locator("#confirmar-texto")).to_have_text("¿Eliminar la categoría «Perfumería»?")
    confirmar(page)
    expect(filas).to_have_count(cantidad)


def test_pestanias(abrir: Abrir, github: GitHubSimulado) -> None:
    """Agregar una sin tienda, renombrarla y eliminarla."""
    page = abrir()
    page.click("#agregar-pestania")
    enviar = page.locator("#dialogo-pestania button[type=submit]")
    error = page.locator("#dialogo-pestania .error")
    page.fill("#pestania-nombre", "farmacity")
    enviar.click()
    expect(error).to_contain_text("Ya hay una pestaña «Farmacity»")
    page.fill("#pestania-nombre", "Verdulería")
    enviar.click()
    expect(pestania(page, "Verdulería")).to_have_attribute("aria-selected", "true")
    menu(page, "editar-pestania")
    expect(page.locator("#campo-pestania-tienda")).to_be_hidden()
    expect(page.locator("#pestania-tienda-fija")).to_have_text("No muestra precios.")
    page.fill("#pestania-nombre", "Verdulería de Juan")
    enviar.click()
    expect(pestania(page, "Verdulería de Juan")).to_have_count(1)
    page.click("#agregar-producto")
    expect(page.locator("#tiendas")).to_be_hidden()
    page.fill("#producto-nombre", "Tomate")
    page.fill("#producto-categoria-nueva", "Verduras")
    guardar_producto(page)
    expect(producto(page, "Tomate").locator(".precio:visible")).to_have_count(0)
    captura(page, "pestania-sin-tienda")
    menu(page, "editar-pestania")
    page.click("#eliminar-pestania")
    expect(error).to_contain_text("tiene 1 producto")
    page.keyboard.press("Escape")
    abrir_producto(page, "Tomate")
    page.click("#eliminar-producto")
    confirmar(page)
    expect(producto(page, "Tomate")).to_have_count(0)
    menu(page, "editar-pestania")
    page.click("#eliminar-pestania")
    confirmar(page)
    nombres = ["Carrefour", "Farmacity"]
    expect(page.locator("#pestanias .pestania > span:first-child")).to_have_text(nombres)
    hasta_que(
        page, lambda: [x["nombre"] for x in github.lista()["pestanias"]] == nombres, "se guardó"
    )
    # Quedó como al principio.
    ejemplo = json.loads(LISTA_DE_EJEMPLO.read_text(encoding="utf-8"))
    assert len(github.lista()["productos"]) == len(ejemplo["productos"])


def test_el_menu_y_las_pestanias_con_el_teclado(abrir: Abrir) -> None:
    page = abrir()
    page.locator("#abrir-acciones").focus()
    page.keyboard.press("ArrowUp")  # Se abre desde el final.
    expect(page.locator("[data-menu=editar-pestania]")).to_be_focused()
    page.keyboard.press("Escape")
    expect(page.locator("#abrir-acciones")).to_be_focused()
    for tecla, opcion in (
        ("ArrowDown", "desmarcar-todo"),
        ("ArrowDown", "desmarcar-urgentes"),
        ("End", "editar-pestania"),
        ("ArrowDown", "desmarcar-todo"),
        ("ArrowUp", "editar-pestania"),
        ("Home", "desmarcar-todo"),
    ):
        page.keyboard.press(tecla)
        expect(page.locator(f'[data-menu="{opcion}"]')).to_be_focused()
    page.keyboard.press("Tab")
    expect(page.locator("#menu-acciones")).to_be_hidden()
    pestania(page, "Carrefour").focus()
    for tecla, nombre in (("ArrowRight", "Farmacity"), ("Home", "Carrefour")):
        page.keyboard.press(tecla)
        expect(pestania(page, nombre)).to_be_focused()
        expect(pestania(page, nombre)).to_have_attribute("aria-selected", "true")
    page.reload()
    pestania(page, "Farmacity").click()
    page.reload()  # Se vuelve a la última que se estaba viendo.
    expect(pestania(page, "Farmacity")).to_have_attribute("aria-selected", "true", timeout=10000)
