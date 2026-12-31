"""La configuración inicial, entrar, la contraseña propia y el token."""

import copy
import json
import re

from ayudas import (
    abrir_ajustes,
    aviso,
    captura,
    deshacer,
    entrar,
    hasta_que,
    pestania,
    producto,
    salir,
)
from conftest import Abrir, completar_configuracion, contexto_nuevo
from playwright.sync_api import Browser, expect
from simulacion import ACCESO, TOKEN, TOKEN_NUEVO, GitHubSimulado


def test_configuracion_inicial(navegador: Browser, sitio: str) -> None:
    """Cada persona recibe su lista, vacía, con Carrefour y Farmacity."""
    github = GitHubSimulado()
    page = contexto_nuevo(navegador, github).new_page()
    page.goto(sitio)
    expect(page.locator("#pantalla-configurar")).to_be_visible()
    datos = {
        "#conf-github": "matias",
        "#conf-token": TOKEN,
        "#conf-nombre-1": "Matías",
        "#conf-clave-1": "mate con tostadas",
        "#conf-repetir-1": "mate con tostadas",
        "#conf-nombre-2": "Sofi",
        "#conf-clave-2": "corta",
        "#conf-repetir-2": "corta",
    }
    for campo, valor in datos.items():
        page.fill(campo, valor)
    guardar = page.locator("#form-configurar button[type=submit]")
    error = page.locator("#form-configurar .error")
    guardar.click()
    expect(error).to_contain_text("al menos 10")
    page.fill("#conf-clave-2", "otra frase larga")
    page.fill("#conf-repetir-2", "otra frase larga")
    page.fill("#conf-token", TOKEN_NUEVO)  # Todavía no vale.
    guardar.click()
    expect(error).to_contain_text("el token no tiene acceso a él")
    page.fill("#conf-token", TOKEN)
    guardar.click()
    expect(page.locator("#pantalla-lista")).to_be_visible(timeout=20000)
    expect(page.locator("#pestanias .pestania")).to_have_text(["Carrefour", "Farmacity"])
    expect(page.locator("#sin-categorias p")).to_contain_text(
        "Carrefour todavía no tiene categorías"
    )
    acceso = github.archivos[ACCESO]["contenido"]
    matias, sofi = acceso["usuarios"]
    assert (matias["nombre"], sofi["nombre"]) == ("Matías", "Sofi")
    assert matias.get("admin") is True
    assert "admin" not in sofi
    assert TOKEN not in json.dumps(acceso)
    assert matias["argon2"]
    assert matias["lista"] != sofi["lista"]
    assert all(re.fullmatch(r"l-[a-z0-9]{10}", u["lista"]) for u in (matias, sofi))
    captura(page, "entrar-lista-nueva")
    page.context.close()


def test_la_configuracion_dice_que_quedo_mal(navegador: Browser, sitio: str) -> None:
    """Cada paso de la instalación que falte se explica, y nada se guarda hasta el final."""
    github = GitHubSimulado()
    page = contexto_nuevo(navegador, github).new_page()
    completar_configuracion(page, sitio)
    guardar = page.locator("#form-configurar button[type=submit]")
    error = page.locator("#form-configurar .error")
    for falla, mensaje in (
        ("datos_publicos", "matias/changuito-datos tiene que ser privado"),
        ("sin_lector", "Falta el lector de precios en matias/changuito-datos"),
        ("solo_lectura", "necesita el permiso «Contents: Read and write»"),
    ):
        setattr(github, falla, True)
        guardar.click()
        expect(error).to_contain_text(mensaje, timeout=20000)
        setattr(github, falla, False)
    page.locator("summary", has_text="Nombres de los repositorios").click()
    for campo, valor, mensaje in (
        ("#conf-repo-datos", "changuito", "en repositorios distintos"),
        ("#conf-repo-sitio", "con espacios", "no es válido"),
        ("#conf-github", "matías!", "Revisá tu usuario de GitHub"),
        ("#conf-token", "cualquier cosa", "no parece un token de GitHub"),
    ):
        antes = page.input_value(campo)
        page.fill(campo, valor)
        guardar.click()
        expect(error).to_contain_text(mensaje)
        page.fill(campo, antes)
    assert not github.guardados
    guardar.click()
    expect(page.locator("#pantalla-lista")).to_be_visible(timeout=20000)
    page.context.close()


def test_cambiar_la_contrasenia_propia(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir(None)
    page.fill("#acceso-usuario", "Sofi")
    page.fill("#acceso-contrasenia", "la contraseña de otra")
    page.click("#form-acceso button[type=submit]")
    expect(page.locator("#form-acceso .error")).to_have_text("Nombre o contraseña incorrectos.")
    captura(page, "entrar-contrasenia-incorrecta")
    clave = page.locator("#acceso-contrasenia")
    page.click("#ver-contrasenia")
    expect(clave).to_have_attribute("type", "text")
    expect(clave).to_be_focused()
    expect(page.locator("#ver-contrasenia")).to_have_text("Ocultar")
    entrar(page, "Sofi")
    expect(clave).to_have_attribute("type", "password")  # Al entrar se vuelve a ocultar.
    ajustes = abrir_ajustes(page, "Cambiar mi contraseña")
    for actual, mensaje in (
        ("la contraseña de otra", "Nombre o contraseña incorrectos."),
        ("otra frase larga", "Listo: la próxima vez entrá con la contraseña nueva."),
    ):
        page.fill("#cuenta-actual", actual)
        page.fill("#cuenta-nueva", "café con medialunas")
        page.fill("#cuenta-repetir", "café con medialunas")
        page.click("#form-contrasenia button[type=submit]")
        expect(ajustes.locator(":is(.error, .aviso-ok):not([hidden])")).to_have_text(
            mensaje, timeout=15000
        )
    expect(page.locator("#cuenta-nueva")).to_have_value("")
    # En el repositorio público no queda escrito quién hizo qué.
    assert {g["mensaje"] for g in github.guardados if g["archivo"] == ACCESO} == {
        "Acceso actualizado"
    }
    page.keyboard.press("Escape")
    salir(page)
    entrar(page, "Sofi", "café con medialunas")


def test_si_no_se_puede_comprobar_la_contrasenia_no_dice_que_esta_mal(abrir: Abrir) -> None:
    page = abrir(None)
    page.context.route("**/argon2.js", lambda ruta: ruta.abort())
    page.fill("#acceso-usuario", "Sofi")
    page.fill("#acceso-contrasenia", "otra frase larga")
    page.click("#form-acceso button[type=submit]")
    expect(page.locator("#form-acceso .error")).to_contain_text("Este navegador no pudo")


def test_la_sesion_queda_cifrada_y_al_salir_no_queda_nada(abrir: Abrir) -> None:
    page = abrir()
    guardada = json.loads(page.evaluate("localStorage.getItem('changuito:sesion')"))
    assert set(guardada) == {"iv", "datos"}
    claves = "Object.keys(localStorage)"
    assert any(k.startswith("changuito:copia:") for k in page.evaluate(claves))
    salir(page)
    de_la_persona = ("changuito:copia:", "changuito:sesion", "changuito:carrito")
    assert not [k for k in page.evaluate(claves) if k.startswith(de_la_persona)]
    # Una sesión dañada pide volver a entrar.
    entrar(page)
    page.evaluate("localStorage.setItem('changuito:sesion', '{\"iv\":\"x\"}')")
    page.reload()
    expect(page.locator("#pantalla-acceso")).to_be_visible(timeout=15000)


def test_el_token_vencio(abrir: Abrir, github: GitHubSimulado) -> None:
    """Se carga uno nuevo sin salir, y le sirve a todas las personas."""
    page, de_sofi = abrir(), abrir("Sofi")
    github.token = TOKEN_NUEVO
    page.reload()
    banda = page.locator("#banda")
    expect(banda).to_contain_text("venció", timeout=10000)
    captura(page, "entrar-token-vencido")
    banda.locator("button").click()
    page.fill("#token-nuevo", TOKEN_NUEVO)
    page.fill("#token-mia", "mate con tostadas")
    page.locator("#form-token button[type=submit]").click()
    expect(page.locator("#dialogo-cuenta .aviso-ok")).to_have_text(
        "Listo: se guardó el token nuevo.", timeout=15000
    )
    page.keyboard.press("Escape")
    expect(banda).to_be_hidden()
    assert TOKEN_NUEVO not in json.dumps(github.archivos[ACCESO]["contenido"])
    # Sofi había entrado con el anterior: sale, entra de nuevo y listo.
    de_sofi.reload()
    banda = de_sofi.locator("#banda")
    expect(banda).to_contain_text("Salí y volvé a entrar", timeout=10000)
    banda.locator("button").click()
    expect(de_sofi.locator("#pantalla-acceso")).to_be_visible(timeout=10000)
    entrar(de_sofi, "Sofi")
    expect(banda).to_be_hidden()


def test_sumar_a_una_persona_con_una_copia(abrir: Abrir, github: GitHubSimulado) -> None:
    de_la_abuela = abrir(None)  # Ya tiene la página abierta.
    page = abrir()
    ajustes = abrir_ajustes(page, "Personas", "Sumar a una persona")
    page.fill("#persona-nombre", "Abuela")
    page.fill("#persona-clave", "la contraseña de la abuela")
    page.check("#persona-copia")
    page.fill("#persona-mia", "mate con tostadas")
    captura(page, "personas-sumar")
    page.locator("#form-persona button[type=submit]").click()
    expect(ajustes.locator(".aviso-ok")).to_contain_text("ya puede entrar", timeout=15000)
    expect(page.locator("#lista-personas li")).to_have_count(3)
    copia = github.lista("Abuela")["productos"]
    assert len(copia) == 140
    assert {p["estado"] for p in copia} == {"no_falta"}
    entrar(de_la_abuela, "abuela", "la contraseña de la abuela")  # Sin recargar.
    expect(de_la_abuela.locator(".producto")).to_have_count(140, timeout=10000)
    page.keyboard.press("Escape")
    expect(page.locator("#ver-lista option")).to_have_text(["Matías (vos)", "Sofi", "Abuela"])


def test_alguien_se_olvido_la_contrasenia(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    lista = github.usuarios()[1]["lista"]
    ajustes = abrir_ajustes(page, "Personas", "Alguien se olvidó la contraseña")
    page.select_option("#ajena-persona", label="Sofi")
    page.fill("#ajena-clave", "una frase nueva de sofi")
    page.fill("#ajena-mia", "mate con tostadas")
    page.locator("#form-clave-ajena button[type=submit]").click()
    expect(ajustes.locator(".aviso-ok")).to_contain_text("Sofi ya puede entrar", timeout=15000)
    assert github.usuarios()[1]["lista"] == lista, "su lista no cambia"
    captura(page, "personas")
    entrar(abrir(None), "Sofi", "una frase nueva de sofi")


def test_eliminar_a_una_persona_pide_la_contrasenia(abrir: Abrir, github: GitHubSimulado) -> None:
    de_sofi, page = abrir("Sofi"), abrir()
    ruta = github.ruta_de("Sofi")
    ajustes = abrir_ajustes(page, "Personas")
    page.locator("#lista-personas li", has_text="Sofi").locator("button").click()
    formulario = page.locator("#form-eliminar")
    expect(formulario).to_contain_text("¿Eliminar a Sofi? Se elimina también su lista.")
    expect(page.locator("#eliminar-mia")).to_be_focused()
    captura(page, "personas-eliminar")
    page.fill("#eliminar-mia", "no es esta contraseña")
    formulario.locator("button[type=submit]").click()
    expect(ajustes.locator(".error")).to_have_text(
        "Nombre o contraseña incorrectos.", timeout=15000
    )
    assert [u["nombre"] for u in github.usuarios()] == ["Matías", "Sofi"]
    page.fill("#eliminar-mia", "mate con tostadas")
    formulario.locator("button[type=submit]").click()
    expect(ajustes.locator(".aviso-ok")).to_contain_text("Listo: se eliminó a Sofi.", timeout=15000)
    expect(formulario).to_be_hidden()
    assert [u["nombre"] for u in github.usuarios()] == ["Matías"]
    assert ruta not in github.archivos
    page.keyboard.press("Escape")
    expect(page.locator("#ver-lista-caja")).to_be_hidden()  # Queda una sola persona.
    # A ella se le cierra la sesión.
    de_sofi.reload()
    expect(de_sofi.locator("#pantalla-acceso")).to_be_visible(timeout=15000)
    expect(de_sofi.locator("#form-acceso .error")).to_contain_text("Sofi ya no está en Changuito")


def test_quien_no_administra_ve_solo_lo_suyo(abrir: Abrir) -> None:
    page = abrir("Sofi")
    expect(page.locator(".producto")).to_have_count(0)
    expect(page.locator("#ver-lista-caja")).to_be_hidden()
    abrir_ajustes(page)
    page.wait_for_timeout(500)
    for seccion in page.locator("#dialogo-cuenta details[data-solo-admin]").all():
        expect(seccion).to_be_hidden()


# --- La lista de otra persona -------------------------------------------------------------


def test_ver_y_editar_la_lista_de_otra_persona(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    page.select_option("#ver-lista", label="Sofi")
    expect(page.locator("#ver-lista-caja")).to_have_class(re.compile("ajena"))
    expect(page.locator("#sin-categorias")).to_be_visible()
    expect(page.locator(".producto")).to_have_count(0)
    page.click("#agregar-producto")
    page.fill("#producto-nombre", "Protector solar")
    page.fill("#producto-categoria-nueva", "Higiene")
    page.locator("#dialogo-producto button[type=submit]").click()
    expect(producto(page, "Protector solar")).to_have_count(1)
    captura(page, "personas-lista-ajena")
    hasta_que(page, lambda: github.lista("Sofi")["productos"], "se guardó en la lista de Sofi")
    assert not [p for p in github.lista()["productos"] if p["nombre"] == "Protector solar"]
    page.select_option("#ver-lista", label="Matías (vos)")
    expect(page.locator(".producto")).to_have_count(140)
    expect(page.locator("#ver-lista-caja")).not_to_have_class(re.compile("ajena"))


def test_deshacer_vale_para_la_lista_donde_se_hizo(abrir: Abrir, github: GitHubSimulado) -> None:
    """Las listas copiadas comparten los productos: no se puede tocar la equivocada."""
    copia = copy.deepcopy(github.lista())
    for p in copia["productos"]:
        p["estado"] = "no_falta"
    github.poner(github.ruta_de("Sofi"), copia)
    page = abrir()
    producto(page, "Banana").locator(".tilde").click()
    page.click("#abrir-acciones")
    page.click('[data-menu="desmarcar-todo"]')
    page.click('#dialogo-confirmar [data-valor="si"]')
    expect(aviso(page)).to_contain_text("Se desmarcaron")
    page.select_option("#ver-lista", label="Sofi")
    expect(page.locator("#ver-lista-caja")).to_have_class(re.compile("ajena"))
    expect(aviso(page)).to_be_hidden()
    page.wait_for_timeout(900)  # Si algo se hubiera cambiado, ya se habría guardado.
    assert not [p for p in github.lista("Sofi")["productos"] if p["estado"] != "no_falta"]


def test_si_la_otra_lista_no_carga_no_queda_la_anterior(
    abrir: Abrir, github: GitHubSimulado
) -> None:
    page = abrir()
    page.wait_for_timeout(300)
    github.listas_caidas = True
    page.select_option("#ver-lista", label="Sofi")
    expect(page.locator("#banda")).to_be_visible()
    expect(page.locator(".producto")).to_have_count(0)  # Eran los de Matías.
    # De vuelta en la propia, que tiene copia en el dispositivo, se puede seguir usando.
    page.select_option("#ver-lista", label="Matías (vos)")
    expect(page.locator(".producto")).to_have_count(140)
    for zona in ("#contenido", ".fila-pestanias", ".barra-lista"):
        expect(page.locator(zona)).not_to_have_attribute("inert", "")
    banana = producto(page, "Banana")
    estado = banana.get_attribute("data-estado") or ""
    banana.locator(".tilde").click()
    expect(banana).not_to_have_attribute("data-estado", estado)
    expect(pestania(page, "Carrefour")).to_be_enabled()


def test_un_cambio_sobre_algo_que_ya_no_existe_se_avisa(
    abrir: Abrir, github: GitHubSimulado
) -> None:
    page = abrir()
    datos = copy.deepcopy(github.lista())
    datos["productos"] = [p for p in datos["productos"] if p["nombre"] != "Banana"]
    github.poner(github.ruta_de("Matías"), datos)
    producto(page, "Banana").locator(".tilde").click()
    expect(aviso(page)).to_contain_text("Un cambio no se pudo guardar: El producto ya no existe")
    expect(producto(page, "Banana")).to_have_count(0)


def test_al_volver_se_ven_los_cambios_de_otro_dispositivo(
    abrir: Abrir, github: GitHubSimulado
) -> None:
    page = abrir()
    banana = producto(page, "Banana")
    expect(banana).not_to_have_attribute("data-estado", "urgente")
    github.cambiar_producto("Banana", estado="urgente", marca="Cavendish")
    page.evaluate("window.dispatchEvent(new Event('online'))")
    expect(aviso(page)).to_contain_text("La lista se actualizó con cambios de otro dispositivo.")
    expect(banana).to_have_attribute("data-estado", "urgente")
    expect(banana.locator(".detalle")).to_contain_text("Cavendish")
    assert not github.guardados


def test_cambios_desde_otra_compu_se_combinan(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    antes = github.producto("Banana")["estado"]
    github.cambiar_producto("Pionono", estado="urgente")
    producto(page, "Banana").locator(".tilde").click()
    hasta_que(page, lambda: github.producto("Banana")["estado"] != antes, "se guardó")
    assert github.producto("Pionono")["estado"] == "urgente", "no se pisó el otro cambio"
    expect(producto(page, "Pionono")).to_have_attribute("data-estado", "urgente")
    page.click("#abrir-acciones")
    page.click('[data-menu="desmarcar-todo"]')
    page.click('#dialogo-confirmar [data-valor="si"]')
    deshacer(page)
    expect(producto(page, "Pionono")).to_have_attribute("data-estado", "urgente")


# --- Diagnóstico ---------------------------------------------------------------------------


def test_el_informe_no_dice_nada_privado(abrir: Abrir, github: GitHubSimulado) -> None:
    page = abrir()
    producto(page, "Leche descremada").locator(".tilde").click()
    hasta_que(page, lambda: github.guardados, "se guardó")
    page.evaluate("""() => {
      const error = new Error("una falla inesperada");
      window.dispatchEvent(new ErrorEvent("error", { error }));
    }""")
    ajustes = abrir_ajustes(page, "Diagnóstico")
    expect(page.locator("#informe")).to_have_value(re.compile("una falla inesperada"))
    captura(page, "ajustes-diagnostico")
    page.click("#copiar-informe")
    expect(ajustes.locator(".aviso-ok")).to_have_text("Informe copiado.")
    informe = page.input_value("#informe")
    for esperado in (
        "Changuito ",
        "140 productos",
        "Cambio (estado)",
        "Cambios guardados: 1",
        " ms",
    ):
        assert esperado in informe, f"falta «{esperado}» en:\n{informe}"
    for privado in (TOKEN, "Leche", "Matías", "carrefour.com.ar", "mate con tostadas"):
        assert privado not in informe


def test_el_modo_detallado_se_ve_y_se_apaga(abrir: Abrir) -> None:
    page = abrir()
    marca = page.locator("#marca-consola")
    expect(marca).to_be_hidden()
    abrir_ajustes(page, "Diagnóstico")
    page.check("#en-consola")
    page.keyboard.press("Escape")
    expect(marca).to_be_visible()
    page.reload()  # Queda prendido en este dispositivo.
    expect(marca).to_be_visible(timeout=10000)
    marca.locator("button").click()
    expect(marca).to_be_hidden()
