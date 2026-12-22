"""Prueba de punta a punta de Changuito en Chrome, con GitHub simulado.

Uso (uv instala Playwright; hace falta tener Chrome)::

    npm run construir
    CHROME=/usr/bin/google-chrome uv run tests/e2e/prueba_completa.py

Sirve ``sitio/`` en 127.0.0.1, simula la API de GitHub y el lector de precios,
y recorre la app como una persona: en la compu y en un celular (con el dedo).
Las capturas quedan en ``$CAPTURAS`` (por omisión, una carpeta temporal).
Sin ``CHROME``, usa el navegador de ``uv run playwright install chromium``.
"""

from __future__ import annotations

import base64
import copy
import functools
import http.server
import json
import os
import re
import shutil
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

from playwright.sync_api import (
    Browser,
    FloatRect,
    Locator,
    Page,
    Route,
    expect,
    sync_playwright,
)

SITIO = Path(__file__).resolve().parents[2] / "sitio"
# De antes de Argon2id: Matías («mate con tostadas») y Sofi («otra frase larga»).
ACCESO_CON_PBKDF2 = Path(__file__).resolve().parents[1] / "acceso-pbkdf2.json"
# Lista inventada (140 productos, 37 marcados y 6 urgentes), como la de una persona real.
LISTA_DE_EJEMPLO = Path(__file__).with_name("lista-de-ejemplo.json")
CAPTURAS = Path(os.environ.get("CAPTURAS") or Path(tempfile.gettempdir()) / "changuito-capturas")
CAPTURAS.mkdir(parents=True, exist_ok=True)
# Una copia: la prueba publica «otra versión» para ver cómo se actualiza.
TEMPORAL = tempfile.TemporaryDirectory(prefix="changuito-")  # Se borra solo al terminar.
PUBLICADO = Path(TEMPORAL.name) / "sitio"
PUERTO = 8123
TOKEN = "github_pat_" + "A1b2C3d4E5" * 8  # Inventados.
TOKEN_NUEVO = "github_pat_" + "Z9y8X7w6V5" * 8
DATOS = "matias/changuito-datos"
ACCESO = "matias/changuito/docs/acceso.json"
LECHE_C = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p"
LECHE_D = (
    "https://diaonline.supermercadosdia.com.ar/leche-descremada-las-3-ninas-larga-vida-1-lt-58462/p"
)
ARROZ_C = "https://www.carrefour.com.ar/arroz-largo-fino-gallo-oro-1-kg/p"
NUEVO_C = "https://www.carrefour.com.ar/yerba-mate-playadito-suave-1-kg/p"
NUEVO_D = "https://diaonline.supermercadosdia.com.ar/yerba-mate-suave-playadito-1-kg-12345/p"
FIDEOS_C = "https://www.carrefour.com.ar/fideos-tirabuzon-matarazzo-500-g/p"
FIDEOS_D = "https://diaonline.supermercadosdia.com.ar/fideos-tirabuzon-matarazzo-500-gr-67890/p"
# Lo que encuentra el lector al buscar en Día el código de barras de un producto de Carrefour.
EQUIVALENTES = {LECHE_C: LECHE_D, NUEVO_C: NUEVO_D, FIDEOS_C: FIDEOS_D, ARROZ_C: ""}
# Un producto que Día tiene con otro código de barras: hay que confirmarlo.
PARECIDOS = {
    ARROZ_C: [
        {
            "link": "https://diaonline.supermercadosdia.com.ar/arroz-parboil-gallo-oro-1-kg-111/p",
            "nombre": "Arroz Parboil Gallo Oro 1 Kg.",
            "marca": "Gallo Oro",
            "cantidad": 1,
            "unidad": "kg",
            "precio": 1750,
        },
        {
            "link": "https://diaonline.supermercadosdia.com.ar/arroz-integral-gallo-oro-1-kg-222/p",
            "nombre": "Arroz Integral Gallo Oro 1 Kg.",
            "marca": "Gallo Oro",
            "cantidad": 1,
            "unidad": "kg",
            "precio": 1990,
        },
    ]
}
IBU_F = "https://www.farmacity.com/actron-ibuprofeno-400-mg-x-20-caps/p"
CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, OPTIONS",
    "Access-Control-Expose-Headers": "ETag",
}

FICHAS: dict[str, dict[str, Any]] = {
    LECHE_C: {
        "tienda": "carrefour",
        "link": LECHE_C,
        "nombre": "Leche descremada larga vida Las tres niñas 1 l.",
        "marca": "Las Tres Niñas",
        "cantidad": 1,
        "unidad": "L",
        "precio": 2980,
        "precio_lista": 2980,
        "disponible": True,
        "error": None,
        "promos": [
            {
                "etiqueta": "15% off",
                "detalle": "Tarjeta Carrefour 15%",
                "minimo": 1,
                "factor": 0.85,
                "condicion": "pagando con tarjeta",
                "maximo": None,
                "aplicada": False,
            },
            {
                "etiqueta": "3x2",
                "detalle": "PROMO-3x2 Max 24 unidades",
                "minimo": 3,
                "factor": 2 / 3,
                "condicion": "",
                "maximo": 24,
                "aplicada": False,
            },
        ],
    },
    LECHE_D: {
        "tienda": "dia",
        "link": LECHE_D,
        "nombre": "Leche Descremada Las 3 Niñas Larga Vida 1 Lt.",
        "marca": "LAS TRES NIÑAS",
        "cantidad": 1,
        "unidad": "L",
        "precio": 2235,
        "precio_lista": 2979,
        "disponible": True,
        "error": None,
        "promos": [
            {
                "etiqueta": "2do al 50%",
                "detalle": "2do al 50%",
                "minimo": 2,
                "factor": 0.75,
                "condicion": "",
                "maximo": None,
                "aplicada": False,
            }
        ],
    },
    ARROZ_C: {
        "tienda": "carrefour",
        "link": ARROZ_C,
        "nombre": "Arroz largo fino Gallo Oro 1 kg.",
        "marca": "Gallo",
        "cantidad": 1,
        "unidad": "kg",
        "precio": 1890,
        "precio_lista": 2100,
        "disponible": True,
        "error": "La tienda no respondió (timeout).",
        "promos": [],
    },
    NUEVO_C: {
        "tienda": "carrefour",
        "link": NUEVO_C,
        "nombre": "Yerba mate suave Playadito 1 kg.",
        "marca": "Playadito",
        "cantidad": 1,
        "unidad": "kg",
        "precio": 5400,
        "precio_lista": 5400,
        "disponible": True,
        "error": None,
        "promos": [
            {
                "etiqueta": "2do al 70%",
                "detalle": "70% 2da unidad",
                "minimo": 2,
                "factor": 0.65,
                "condicion": "",
                "maximo": None,
                "aplicada": False,
            }
        ],
    },
    NUEVO_D: {
        "tienda": "dia",
        "link": NUEVO_D,
        "nombre": "Yerba Mate Suave Playadito 1 Kg.",
        "marca": "Playadito",
        "cantidad": 1,
        "unidad": "kg",
        "precio": 5150,
        "precio_lista": 5150,
        "disponible": True,
        "error": None,
        "promos": [],
    },
    FIDEOS_C: {
        "tienda": "carrefour",
        "link": FIDEOS_C,
        "nombre": "Fideos tirabuzón Matarazzo 500 g.",
        "marca": "Matarazzo",
        "cantidad": 500,
        "unidad": "g",
        "precio": 1650,
        "precio_lista": 1650,
        "disponible": True,
        "error": None,
        "promos": [],
    },
    FIDEOS_D: {
        "tienda": "dia",
        "link": FIDEOS_D,
        "nombre": "Fideos Tirabuzón Matarazzo 500 Gr.",
        "marca": "Matarazzo",
        "cantidad": 500,
        "unidad": "g",
        "precio": 1590,
        "precio_lista": 1590,
        "disponible": True,
        "error": None,
        "promos": [],
    },
    IBU_F: {
        "tienda": "farmacity",
        "link": IBU_F,
        "nombre": "Actron Ibuprofeno 400 mg x 20 Cáps",
        "marca": "Actron",
        "cantidad": 20,
        "unidad": "u",
        "precio": 7340,
        "precio_lista": 7340,
        "disponible": True,
        "error": None,
        "promos": [
            {
                "etiqueta": "40% off",
                "detalle": "-40% Tu Farmacity",
                "minimo": 1,
                "factor": 0.6,
                "condicion": "con Tu Farmacity",
                "maximo": None,
                "aplicada": False,
            }
        ],
    },
}


def ahora() -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


class GitHubSimulado:
    """Repositorios en memoria con la misma API que usa la app."""

    def __init__(self) -> None:
        self.archivos: dict[str, dict] = {}
        self.token = TOKEN  # El único que vale: con otro, responde 401.
        self.contador = 0
        self.poner(ACCESO, {"usuarios": []})
        self.corridas: dict[int, dict] = {}
        self.listas_caidas = False  # Simula que GitHub no responde al leer las listas.
        self.pedidos: list[str] = []
        self.guardados: list[dict] = []

    def poner(self, ruta: str, contenido: object) -> str:
        self.contador += 1
        sha = f"sha{self.contador}"
        self.archivos[ruta] = {"contenido": copy.deepcopy(contenido), "sha": sha}
        return sha

    def usuarios(self) -> list[dict]:
        return self.archivos[ACCESO]["contenido"]["usuarios"]

    def ruta_de(self, nombre: str) -> str:
        usuario = next(u for u in self.usuarios() if u["nombre"] == nombre)
        return f"{DATOS}/listas/{usuario['lista']}.json"

    def lista(self, nombre: str) -> dict:
        return self.archivos[self.ruta_de(nombre)]["contenido"]

    def cargar_lista_de_ejemplo(self, nombre: str) -> None:
        """La lista de ejemplo pasa a ser la de esta persona (con algunos links)."""
        datos = json.loads(LISTA_DE_EJEMPLO.read_text(encoding="utf-8"))
        links = {
            "Leche descremada": (LECHE_C, LECHE_D),
            "Arroz parboil en bolsa": (ARROZ_C, ""),
            "Fideos tirabuzón": (FIDEOS_C, ""),
        }
        for producto in datos["productos"]:
            producto["link"], producto["dia"] = links.get(producto["nombre"], ("", ""))
        self.poner(self.ruta_de(nombre), datos)

    def correr(self, link: str) -> None:
        """Lo que hace el lector: precios y, para Carrefour sin Día, el de Día."""
        ruta_precios = f"{DATOS}/precios.json"
        precios: dict[str, Any] = copy.deepcopy(
            self.archivos.get(ruta_precios, {}).get("contenido") or {"version": 1, "links": {}}
        )
        listas = [
            a["contenido"] for r, a in self.archivos.items() if r.startswith(f"{DATOS}/listas/")
        ]
        productos = [p for d in listas for p in d["productos"]]
        enlaces = (
            [link] if link else sorted({p[c] for p in productos for c in ("link", "dia") if p[c]})
        )
        sin_dia = {link} if link else {p["link"] for p in productos if p["link"] and not p["dia"]}
        for enlace in sorted(sin_dia & EQUIVALENTES.keys()):
            if EQUIVALENTES[enlace]:
                enlaces.append(EQUIVALENTES[enlace])
        for enlace in enlaces:
            if enlace in FICHAS:
                ficha = copy.deepcopy(FICHAS[enlace])
                ficha["consultado"] = ahora()
                ficha["ultimo_ok"] = (
                    "2026-11-28T12:00:00Z" if ficha["error"] else ficha["consultado"]
                )
                if enlace in EQUIVALENTES:
                    ficha["ean"] = "7790000000000"
                    if enlace in sin_dia:
                        ficha["equivalente_dia"] = EQUIVALENTES[enlace]
                        ficha["parecidos_dia"] = PARECIDOS.get(enlace, [])
                precios["links"][enlace] = ficha
        if not link:
            precios["actualizado"] = ahora()
        self.poner(ruta_precios, precios)

    def atender(self, route: Route) -> None:
        pedido = route.request
        if pedido.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        ruta = urlsplit(pedido.url).path
        consulta = urlsplit(pedido.url).query
        self.pedidos.append(f"{pedido.method} {ruta}")
        if pedido.headers.get("authorization") != f"Bearer {self.token}":
            return self.responder(route, 401, {"message": "Bad credentials"})
        if m := re.fullmatch(r"/repos/(\w+/[\w.-]+)/contents/(.+)", ruta):
            clave = f"{m[1]}/{unquote(m[2])}"
            archivo = self.archivos.get(clave)
            if pedido.method == "GET" and self.listas_caidas and "/listas/" in clave:
                return self.responder(route, 503, {"message": "Service Unavailable"})
            if pedido.method == "GET":
                if not archivo:
                    return self.responder(route, 404, {"message": "Not Found"})
                if pedido.headers.get("if-none-match") == f'"{archivo["sha"]}"':
                    return route.fulfill(status=304, headers=CORS)
                texto = json.dumps(archivo["contenido"], ensure_ascii=False)
                contenido = base64.encodebytes(texto.encode()).decode()
                return self.responder(
                    route,
                    200,
                    {"encoding": "base64", "content": contenido, "sha": archivo["sha"]},
                    {"ETag": f'"{archivo["sha"]}"'},
                )
            cuerpo = json.loads(pedido.post_data or "{}")
            if (archivo["sha"] if archivo else None) != cuerpo.get("sha"):
                return self.responder(
                    route, 409 if archivo else 422, {"message": "sha does not match"}
                )
            self.guardados.append(
                {"archivo": clave, "mensaje": cuerpo["message"], "metodo": pedido.method}
            )
            if pedido.method == "DELETE":
                del self.archivos[clave]
                return self.responder(route, 200, {"commit": {}})
            contenido = json.loads(base64.b64decode(cuerpo["content"]).decode())
            sha = self.poner(clave, contenido)
            return self.responder(route, 200, {"content": {"sha": sha}})
        if re.fullmatch(r"/repos/(\w+/[\w.-]+)/actions/workflows/precios.yml", ruta):
            return self.responder(
                route, 200, {"id": 1, "path": ".github/workflows/precios.yml", "state": "active"}
            )
        if m := re.fullmatch(
            r"/repos/(\w+/[\w.-]+)/actions/workflows/precios.yml/dispatches", ruta
        ):
            cuerpo = json.loads(pedido.post_data or "{}")
            numero = 1000 + len(self.corridas)
            self.corridas[numero] = {"link": cuerpo["inputs"].get("link", ""), "consultas": 0}
            return self.responder(
                route, 200, {"workflow_run_id": numero, "run_url": "x", "html_url": "x"}
            )
        if m := re.fullmatch(r"/repos/(\w+/[\w.-]+)/actions/runs/(\d+)", ruta):
            corrida = self.corridas[int(m[2])]
            corrida["consultas"] += 1
            if corrida["consultas"] < 3:
                estado = ["queued", "in_progress"][corrida["consultas"] - 1]
                return self.responder(route, 200, {"status": estado, "conclusion": None})
            if corrida["consultas"] == 3:
                self.correr(corrida["link"])
            return self.responder(route, 200, {"status": "completed", "conclusion": "success"})
        if m := re.fullmatch(r"/repos/(\w+)/([\w.-]+)", ruta):
            return self.responder(
                route, 200, {"default_branch": "main", "private": m[2].endswith("datos")}
            )
        raise AssertionError(f"Pedido no simulado: {pedido.method} {ruta}?{consulta}")

    @staticmethod
    def responder(route: Route, estado: int, cuerpo: object, extra: dict | None = None) -> None:
        route.fulfill(
            status=estado,
            body=json.dumps(cuerpo),
            headers={**CORS, "Content-Type": "application/json", **(extra or {})},
        )

    def acceso_publicado(self, route: Route) -> None:
        contenido = self.archivos[ACCESO]["contenido"]
        route.fulfill(
            status=200, body=json.dumps(contenido), headers={"Content-Type": "application/json"}
        )


class Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def servir() -> None:
    """Publica una copia de ``sitio/`` en ``PUERTO``."""
    if not (SITIO / "index.html").exists():
        sys.exit("Falta construir la página: npm run construir")
    shutil.copytree(SITIO, PUBLICADO)
    manejador = functools.partial(Silencioso, directory=str(PUBLICADO))
    servidor = http.server.ThreadingHTTPServer(("127.0.0.1", PUERTO), manejador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()


def captura(page: Page, nombre: str) -> None:
    page.screenshot(path=str(CAPTURAS / f"{nombre}.png"))


def producto(page: Page, nombre: str) -> Locator:
    return page.locator(".producto").filter(
        has=page.locator(".principal", has_text=re.compile(f"^{re.escape(nombre)}$"))
    )


def arrastrar(page: Page, origen, destino, altura: float = 0.5) -> None:
    """Arrastra con el mouse, paso a paso, como una persona.

    `altura` es dónde se suelta dentro del destino (0 arriba, 1 abajo).
    """
    a, b = caja_de(origen), caja_de(destino)
    page.mouse.move(a["x"] + 5, a["y"] + a["height"] / 2)
    page.mouse.down()
    page.mouse.move(a["x"] + 15, a["y"] + a["height"] / 2, steps=3)
    page.mouse.move(b["x"] + b["width"] / 2, b["y"] + b["height"] * altura, steps=8)
    page.mouse.move(b["x"] + b["width"] / 2 + 2, b["y"] + b["height"] * altura, steps=2)
    page.mouse.up()


def caja_de(elemento: Locator) -> FloatRect:
    """Dónde está un elemento, cuando termina de deslizarse hasta su lugar."""
    elemento.element_handle().wait_for_element_state("stable")
    caja = elemento.bounding_box()
    assert caja is not None, f"no está a la vista: {elemento}"
    return caja


def arrastrar_con_el_dedo(
    page: Page, origen: Locator, destino: Locator, *, espera: int = 550, altura: float = 0.5
) -> None:
    """Mantiene apretado `origen` y lo lleva con el dedo hasta `destino`."""
    cdp = page.context.new_cdp_session(page)

    def tocar(tipo: str, x: float = 0, y: float = 0) -> None:
        puntos = [] if tipo == "touchEnd" else [{"x": x, "y": y}]
        cdp.send("Input.dispatchTouchEvent", {"type": tipo, "touchPoints": puntos})

    a = caja_de(origen)
    x0, y0 = a["x"] + a["width"] / 2, a["y"] + a["height"] / 2
    tocar("touchStart", x0, y0)
    page.wait_for_timeout(espera)
    b = caja_de(destino)
    x1, y1 = b["x"] + b["width"] / 2, b["y"] + b["height"] * altura
    for paso in range(1, 11):
        tocar("touchMove", x0 + (x1 - x0) * paso / 10, y0 + (y1 - y0) * paso / 10)
        page.wait_for_timeout(16)
    b = caja_de(destino)  # Por si la página se deslizó.
    tocar("touchMove", b["x"] + b["width"] / 2, b["y"] + b["height"] * altura)
    page.wait_for_timeout(60)
    tocar("touchEnd")
    cdp.detach()


RESUMEN = re.compile(r"^((Falta 1|Faltan \d+)(\d+ urgentes?)?)?\d+ productos?$")


def pestania(page: Page, nombre: str) -> Locator:
    return page.locator("#pestanias .pestania", has_text=nombre)


def menu(page: Page, opcion: str | None = None) -> Locator:
    """Abre «Más acciones»; si se da `opcion`, la elige."""
    page.click("#abrir-acciones")
    expect(page.locator("#menu-acciones")).to_be_visible()
    elegida = (
        page.locator(f'#menu-acciones [data-menu="{opcion}"]')
        if opcion
        else page.locator("#menu-acciones")
    )
    if opcion:
        elegida.click()
        expect(page.locator("#menu-acciones")).to_be_hidden()
    return elegida


def elegir_tema(page: Page, tema: str) -> None:
    page.click("#abrir-cuenta")
    page.select_option("#tema", label=tema)
    page.keyboard.press("Escape")
    expect(page.locator("#dialogo-cuenta")).to_be_hidden()


def lista_guardada(github: GitHubSimulado, page: Page, nombre: str = "Matías") -> dict:
    """La lista de `nombre` en GitHub, una vez guardados los cambios pendientes."""
    page.wait_for_timeout(1200)
    return github.lista(nombre)


def producto_guardado(github: GitHubSimulado, page: Page, nombre: str) -> dict:
    return next(p for p in lista_guardada(github, page)["productos"] if p["nombre"] == nombre)


def entrar(page: Page, usuario: str, contrasenia: str) -> None:
    page.fill("#acceso-usuario", usuario)
    page.fill("#acceso-contrasenia", contrasenia)
    page.click("#form-acceso button[type=submit]")
    expect(page.locator("#pantalla-lista")).to_be_visible(timeout=15000)


def contexto_nuevo(navegador, github: GitHubSimulado, errores: list[str], **opciones):
    opciones.setdefault("viewport", {"width": 1440, "height": 900})
    opciones.setdefault("service_workers", "block")  # Se prueba aparte (en `sin_conexion`).
    contexto = navegador.new_context(
        locale="es-AR", timezone_id="America/Argentina/Buenos_Aires", **opciones
    )
    contexto.route("https://api.github.com/**", github.atender)
    contexto.route(re.compile(r".*/acceso\.json\?v=\d+$"), github.acceso_publicado)
    contexto.add_init_script(
        "if (!localStorage.getItem('changuito:tema'))"
        " localStorage.setItem('changuito:tema', JSON.stringify('claro'))"
    )
    page = contexto.new_page()
    page.on("console", lambda m: errores.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: errores.append(str(e)))
    return contexto, page


def publicar_otra_version(nombre: str) -> None:
    """La misma página, con otro número de versión."""
    version = re.search(r'data-version="([\w-]+)"', (PUBLICADO / "index.html").read_text("utf-8"))
    assert version, "la página construida no dice su versión"
    for archivo in (PUBLICADO / "sw.js", PUBLICADO / "index.html"):
        archivo.write_text(archivo.read_text("utf-8").replace(version[1], nombre), "utf-8")


def bajar_version_nueva(page: Page) -> None:
    """Lo que hace el navegador cada tanto: mirar si cambió sw.js."""
    page.evaluate("""async () => {
      const registro = await navigator.serviceWorker.getRegistration();
      await registro.update();
    }""")


def sin_conexion(navegador: Browser, github: GitHubSimulado, errores: list[str]) -> None:
    """Abre y usa la lista sin Internet, y pasa a una versión nueva de la página."""
    contexto, page = contexto_nuevo(navegador, github, errores, service_workers="allow")
    page.goto(f"http://127.0.0.1:{PUERTO}/")
    page.evaluate("async () => { await navigator.serviceWorker.ready; }")
    page.reload()  # Desde ahora la página (y argon2.js) salen del dispositivo.
    entrar(page, "matías", "mate con tostadas")
    pestania(page, "Carrefour").click()
    banana = producto(page, "Banana")
    expect(banana).to_be_visible(timeout=10000)
    antes = banana.get_attribute("data-estado")
    page.wait_for_timeout(1000)

    contexto.set_offline(True)
    contexto.unroute("https://api.github.com/**")
    contexto.route("https://api.github.com/**", lambda ruta: ruta.abort())
    banana.locator(".tilde").click()
    expect(page.locator("#banda")).to_contain_text("Sin conexión", timeout=10000)
    expect(page.locator("#banda")).to_be_in_viewport()  # Aunque se haya bajado en la lista.
    captura(page, "12-sin-conexion")
    page.reload()
    expect(banana).to_be_visible(timeout=10000)
    expect(banana).not_to_have_attribute("data-estado", antes or "")
    guardada = next(p for p in github.lista("Matías")["productos"] if p["nombre"] == "Banana")
    assert guardada["estado"] == antes, "sin conexión no se pudo haber guardado"

    contexto.unroute("https://api.github.com/**")
    contexto.route("https://api.github.com/**", github.atender)
    contexto.set_offline(False)
    page.evaluate("() => { window.dispatchEvent(new Event('online')); }")
    assert producto_guardado(github, page, "Banana")["estado"] != antes
    expect(page.locator("#banda")).to_be_hidden()

    # Se publica otra versión mientras se usa la página: se baja sola y se ofrece.
    html = page.locator("html")
    aviso = page.locator("#notificacion")
    publicar_otra_version("segunda-version")
    bajar_version_nueva(page)
    expect(aviso).to_contain_text("Hay una versión nueva de Changuito.", timeout=10000)
    captura(page, "12-version-nueva")
    aviso.locator("button").click()
    expect(html).to_have_attribute("data-version", "segunda-version", timeout=10000)
    expect(banana).to_be_visible(timeout=10000)
    # Si no se toca «Actualizar», se usa sola la próxima vez que se abre la página.
    publicar_otra_version("tercera-version")
    bajar_version_nueva(page)
    expect(aviso).to_contain_text("Hay una versión nueva de Changuito.", timeout=10000)
    page.reload()
    expect(html).to_have_attribute("data-version", "tercera-version", timeout=10000)
    expect(banana).to_be_visible(timeout=10000)
    contexto.close()


def acceso_de_antes(navegador: Browser, errores: list[str]) -> None:
    """Una contraseña guardada con PBKDF2 sirve igual y, al entrar, pasa a Argon2id."""
    github = GitHubSimulado()
    github.poner(ACCESO, json.loads(ACCESO_CON_PBKDF2.read_text(encoding="utf-8")))
    contexto, page = contexto_nuevo(navegador, github, errores)
    page.goto(f"http://127.0.0.1:{PUERTO}/")
    page.fill("#acceso-usuario", "Matías")
    page.fill("#acceso-contrasenia", "mate sin tostadas")
    page.click("#form-acceso button[type=submit]")
    expect(page.locator("#form-acceso .error")).to_have_text("Nombre o contraseña incorrectos.")
    captura(page, "13-contrasenia-incorrecta")
    clave = page.locator("#acceso-contrasenia")
    page.click("#ver-contrasenia")
    expect(clave).to_have_attribute("type", "text")
    expect(clave).to_be_focused()
    expect(page.locator("#ver-contrasenia")).to_have_text("Ocultar")
    entrar(page, "Matías", "mate con tostadas")
    limite = time.monotonic() + 15
    while "argon2" not in github.usuarios()[0]:
        assert time.monotonic() < limite, "el acceso no pasó a Argon2id"
        page.wait_for_timeout(200)
    expect(clave).to_have_attribute("type", "password")  # Al entrar se vuelve a ocultar.
    matias, sofi = github.usuarios()
    assert matias["argon2"] == {"memoria": 65536, "vueltas": 3}, matias
    assert "iteraciones" not in matias and "argon2" not in sofi
    page.click("#abrir-cuenta")
    page.click("#salir")
    expect(page.locator("#pantalla-acceso")).to_be_visible(timeout=10000)
    entrar(page, "Matías", "mate con tostadas")
    assert len(github.guardados) == 1, github.guardados  # Una sola vez.
    # Cambiar la contraseña propia.
    page.click("#abrir-cuenta")
    page.locator("#dialogo-cuenta summary", has_text="Cambiar mi contraseña").click()
    for actual, mensaje in (
        ("mate sin tostadas", "Nombre o contraseña incorrectos."),
        ("mate con tostadas", "Listo: la próxima vez entrá con la contraseña nueva."),
    ):
        page.fill("#cuenta-actual", actual)
        page.fill("#cuenta-nueva", "café con medialunas")
        page.fill("#cuenta-repetir", "café con medialunas")
        page.click("#form-contrasenia button[type=submit]")
        expect(page.locator("#dialogo-cuenta :is(.error, .aviso-ok):not([hidden])")).to_have_text(
            mensaje, timeout=15000
        )
    expect(page.locator("#cuenta-nueva")).to_have_value("")
    page.click("#salir")
    expect(page.locator("#pantalla-acceso")).to_be_visible(timeout=10000)
    entrar(page, "Matías", "café con medialunas")
    # Si argon2.js no se puede usar, no dice que la contraseña está mal.
    page.click("#abrir-cuenta")
    page.click("#salir")
    expect(page.locator("#pantalla-acceso")).to_be_visible(timeout=10000)
    contexto.route("**/argon2.js", lambda ruta: ruta.abort())
    page.fill("#acceso-usuario", "Matías")
    page.fill("#acceso-contrasenia", "café con medialunas")
    page.click("#form-acceso button[type=submit]")
    expect(page.locator("#form-acceso .error")).to_contain_text("Este navegador no pudo")
    contexto.close()


def main() -> int:
    servir()
    github = GitHubSimulado()
    errores: list[str] = []
    with sync_playwright() as p:
        navegador = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        _, page = contexto_nuevo(navegador, github, errores)

        # 1. Configuración inicial: cada persona recibe su lista (vacía, con Carrefour y Farmacity).
        page.goto(f"http://127.0.0.1:{PUERTO}/")
        expect(page.locator("#pantalla-configurar")).to_be_visible()
        page.fill("#conf-github", "matias")
        page.fill("#conf-token", TOKEN)
        page.fill("#conf-nombre-1", "Matías")
        page.fill("#conf-clave-1", "mate con tostadas")
        page.fill("#conf-repetir-1", "mate con tostadas")
        page.fill("#conf-nombre-2", "Sofi")
        page.fill("#conf-clave-2", "corta")
        page.fill("#conf-repetir-2", "corta")
        page.click("#form-configurar button[type=submit]")
        expect(page.locator("#form-configurar .error")).to_contain_text("al menos 10")
        page.fill("#conf-clave-2", "otra frase larga")
        page.fill("#conf-repetir-2", "otra frase larga")
        page.fill("#conf-token", TOKEN_NUEVO)  # Todavía no vale.
        page.click("#form-configurar button[type=submit]")
        expect(page.locator("#form-configurar .error")).to_contain_text(
            "el token no tiene acceso a él"
        )
        page.fill("#conf-token", TOKEN)
        page.click("#form-configurar button[type=submit]")
        expect(page.locator("#pantalla-lista")).to_be_visible(timeout=20000)
        expect(page.locator("#pestanias .pestania")).to_have_text(["Carrefour", "Farmacity"])
        expect(page.locator("#sin-categorias")).to_be_visible()
        expect(page.locator("#sin-categorias p")).to_contain_text(
            "Carrefour todavía no tiene categorías"
        )
        acceso = github.archivos[ACCESO]["contenido"]
        assert [u["nombre"] for u in acceso["usuarios"]] == ["Matías", "Sofi"], acceso
        assert TOKEN not in json.dumps(acceso)
        assert all(u["argon2"] for u in acceso["usuarios"]), acceso
        listas = [u["lista"] for u in acceso["usuarios"]]
        assert len(set(listas)) == 2 and all(re.fullmatch(r"l-[a-z0-9]{10}", x) for x in listas), (
            listas
        )
        assert acceso["usuarios"][0].get("admin") is True and "admin" not in acceso["usuarios"][1]
        captura(page, "01-lista-nueva")

        # 2. La lista de ejemplo pasa a ser la de Matías.
        github.cargar_lista_de_ejemplo("Matías")
        page.reload()
        expect(page.locator(".producto")).to_have_count(140, timeout=10000)
        expect(pestania(page, "Carrefour")).to_have_attribute("aria-selected", "true")
        expect(pestania(page, "Carrefour").locator(".faltan-pestania")).to_have_text("37")
        expect(
            page.locator("#ver-lista-caja")
        ).to_be_visible()  # Matías administra y hay dos personas.
        expect(page.locator("#ver-lista option")).to_have_text(["Matías (vos)", "Sofi"])

        # 3. La primera vez en el día, los precios se actualizan solos (y se busca en Día).
        boton_precios = page.locator("#actualizar-precios")
        expect(boton_precios).to_have_text("En cola…", timeout=10000)
        expect(boton_precios).to_be_disabled()
        expect(boton_precios).to_have_text("Consultando 4 precios…", timeout=10000)
        expect(boton_precios).to_have_text("Actualizar precios", timeout=10000)
        expect(page.locator("#notificacion")).to_contain_text(
            "Se encontraron en Día 1 producto de Carrefour."
        )
        assert producto_guardado(github, page, "Fideos tirabuzón")["dia"] == FIDEOS_D
        page.click("#notificacion button")  # Deshacer: se quita solo ese link (y no vuelve).
        fideos = producto_guardado(github, page, "Fideos tirabuzón")
        assert fideos["dia"] == "" and fideos["link"] == FIDEOS_C, fideos
        assert fideos["noDia"] == [FIDEOS_D], fideos
        # Una sola vez por día, aunque se vuelva a abrir.
        page.reload()
        expect(page.locator(".producto")).to_have_count(140, timeout=10000)
        page.wait_for_timeout(1000)
        expect(boton_precios).to_be_enabled()
        assert len(github.corridas) == 1, github.corridas
        # Al actualizar a mano: lo parecido de Día se ofrece, y no se carga sin confirmar.
        boton_precios.click()
        expect(boton_precios).to_be_disabled()
        expect(boton_precios).to_be_enabled(timeout=30000)
        expect(page.locator("#notificacion")).to_contain_text(
            "Hay 1 producto parecido en Día para revisar."
        )
        assert producto_guardado(github, page, "Arroz parboil en bolsa")["dia"] == ""
        page.click("#notificacion button")
        parecidos = page.locator("#dialogo-parecidos")
        expect(parecidos.locator(".parecido-tuyo")).to_have_text(
            "Arroz parboil en bolsa Gallo Oro 1 kg"
        )
        expect(parecidos.locator("li a")).to_have_text("Arroz Parboil Gallo Oro 1 Kg.")
        page.wait_for_timeout(200)  # Que termine de aparecer.
        captura(page, "02a-parecidos")
        parecidos.locator('[data-respuesta="descartar"]').click()
        expect(parecidos.locator("li a")).to_have_text("Arroz Integral Gallo Oro 1 Kg.")
        parecidos.locator('[data-respuesta="aceptar"]').click()
        expect(parecidos.locator("#parecidos-listo")).to_be_visible()
        page.keyboard.press("Escape")
        arroz_guardado = producto_guardado(github, page, "Arroz parboil en bolsa")
        assert arroz_guardado["dia"] == PARECIDOS[ARROZ_C][1]["link"], arroz_guardado
        assert arroz_guardado["noDia"] == [PARECIDOS[ARROZ_C][0]["link"]], arroz_guardado
        expect(page.locator("#estado-precios")).to_have_text("1 sin actualizar")
        expect(boton_precios).to_have_attribute(
            "title", re.compile(r"^Precios de hoy a las \d\d:\d\d$")
        )
        # Debajo de "Actualizar precios" (no en la barra de la lista).
        caja_boton = caja_de(page.locator("#actualizar-precios"))
        caja_estado = caja_de(page.locator("#estado-precios"))
        assert caja_estado["y"] >= caja_boton["y"] + caja_boton["height"] - 1, (
            caja_boton,
            caja_estado,
        )
        # Ícono con los que no se pudieron actualizar.
        expect(page.locator("#fallidos")).to_be_visible()
        page.locator(".ver-fallidos").hover()
        expect(page.locator("#detalle-fallidos")).to_be_visible()
        expect(page.locator("#detalle-fallidos .fallido")).to_have_count(1)
        expect(page.locator("#detalle-fallidos .fallido strong")).to_have_text(
            "Arroz parboil en bolsa Gallo Oro 1 kg (Carrefour)"
        )
        expect(page.locator("#detalle-fallidos .fallido span")).to_contain_text("no respondió")
        page.locator(".encabezado").screenshot(path=str(CAPTURAS / "02b-fallidos.png"))
        page.locator("#detalle-fallidos .fallido").click()
        expect(producto(page, "Arroz parboil en bolsa")).to_have_class(re.compile("recien-movido"))
        page.mouse.move(5, 500)
        expect(page.locator("#detalle-fallidos")).to_be_hidden()
        leche = producto(page, "Leche descremada")
        celda = leche.locator('.precio[data-columna="principal"]')
        expect(celda.locator(".monto")).to_have_text(re.compile(r"\$\s2\.980"))
        detalle_precio = page.locator("#detalle-precio")
        expect(detalle_precio).to_be_hidden()
        celda.locator(".monto").hover()
        expect(detalle_precio).to_be_visible()
        # Solo la mejor promo: el 15% con tarjeta no conviene más que el 3x2.
        expect(detalle_precio.locator("span")).to_have_text(
            [re.compile(r"^3x2: llevando 3, \$\s1\.987 c/u \(máximo 24\)$")]
        )
        page.mouse.move(5, 5)
        expect(detalle_precio).to_be_hidden()
        expect(leche.locator('.precio[data-columna="dia"]')).to_be_hidden()
        arroz = producto(page, "Arroz parboil en bolsa")
        expect(arroz.locator(".precio-viejo")).to_have_count(1)
        arroz.locator(".ver-precio").click()
        expect(detalle_precio).to_have_text(
            re.compile(r"antes \$\s2\.100No se pudo actualizar: es el precio del 28/11$")
        )
        expect(arroz.locator(".nota-precio")).to_have_text("del 28/11")
        page.keyboard.press("Escape")
        expect(detalle_precio).to_be_hidden()
        assert arroz.locator(".monto").get_attribute("rel") == "noopener noreferrer"
        captura(page, "02-carrefour-con-precios")

        # 3b. «Buscar en Día» en el producto, y para toda la pestaña desde «Más acciones».
        producto(page, "Fideos tirabuzón").hover()
        producto(page, "Fideos tirabuzón").locator(".editar").click()
        expect(page.locator("#producto-dia")).to_have_value("")
        page.click("#buscar-dia")
        expect(page.locator("#producto-dia")).to_have_value(FIDEOS_D, timeout=30000)
        expect(page.locator("#ayuda-tiendas")).to_contain_text("Día")
        page.keyboard.press("Escape")
        assert (
            producto_guardado(github, page, "Fideos tirabuzón")["dia"] == ""
        )  # Sin guardar, no cambia.
        expect(menu(page).locator('[data-menu="buscar-dia"]')).to_be_visible()
        captura(page, "02c-menu")
        page.keyboard.press("Escape")
        expect(page.locator("#abrir-acciones")).to_be_focused()
        # El menú y las pestañas, con el teclado.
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
        # El link que se deshizo no se vuelve a cargar solo; a mano, sí.
        menu(page, "buscar-dia")
        expect(boton_precios).to_be_disabled()
        expect(page.locator("#notificacion")).to_contain_text(
            "Precios actualizados.", timeout=30000
        )
        assert producto_guardado(github, page, "Fideos tirabuzón")["dia"] == ""
        producto(page, "Fideos tirabuzón").hover()
        producto(page, "Fideos tirabuzón").locator(".editar").click()
        page.fill("#producto-dia", FIDEOS_D)
        page.locator("#dialogo-producto button[type=submit]").click()
        fideos = producto_guardado(github, page, "Fideos tirabuzón")
        assert fideos["dia"] == FIDEOS_D and "noDia" not in fideos, fideos

        # 4. Comparar con Día (solo en Carrefour).
        page.click("#comparar-dia")
        expect(leche.locator('.precio[data-columna="dia"] .monto')).to_have_text(
            re.compile(r"\$\s2\.235")
        )
        expect(leche.locator('.precio[data-columna="dia"]')).to_have_class(re.compile("mas-barato"))
        expect(page.locator(".columnas").first).to_contain_text("Carrefour")
        pestania(page, "Farmacity").click()
        expect(page.locator("#comparar-dia")).to_be_hidden()
        expect(menu(page).locator('[data-menu="buscar-dia"]')).to_be_hidden()
        page.keyboard.press("Escape")
        expect(page.locator(".producto")).to_have_count(0)
        expect(page.locator("#buscar")).to_have_attribute("placeholder", "Buscar en Farmacity")
        expect(page.locator("#estado-precios")).to_have_text("")
        captura(page, "03-farmacity-vacia")

        # 5. Agregar un producto en Farmacity, con categoría nueva y "Traer datos".
        page.click("#agregar-producto")
        dialogo = page.locator("#dialogo-producto")
        expect(page.locator("#producto-pestania")).to_have_value("t-farmacity")
        expect(page.locator("#producto-categoria")).to_have_value("__nueva__")
        expect(page.locator("#campo-categoria-nueva")).to_be_visible()
        expect(page.locator("#etiqueta-link")).to_have_text("Link de Farmacity")
        expect(page.locator("#campo-dia")).to_be_hidden()
        page.fill(
            "#producto-link", "https://farmacity.com/actron-ibuprofeno-400-mg-x-20-caps/p?skuId=9"
        )
        page.click("#traer-datos")
        expect(page.locator("#ayuda-tiendas")).to_contain_text("Precio en Farmacity", timeout=30000)
        expect(page.locator("#producto-nombre")).to_have_value("Ibuprofeno 400 mg")
        expect(page.locator("#producto-marca")).to_have_value("Actron")
        expect(page.locator("#producto-cantidad")).to_have_value("20")
        expect(page.locator("#producto-unidad")).to_have_value("u")
        expect(page.locator("#producto-link")).to_have_value(IBU_F)
        page.fill("#producto-categoria-nueva", "Remedios")
        captura(page, "04-producto-farmacity")
        dialogo.locator("button[type=submit]").click()
        expect(dialogo).to_be_hidden()
        ibu = producto(page, "Ibuprofeno 400 mg")
        expect(ibu.locator(".detalle")).to_have_text("Actron · 20 u")
        expect(page.locator(".categoria h2", has_text="Remedios")).to_have_count(1)
        expect(ibu.locator(".ver-precio")).to_have_attribute(
            "aria-label", re.compile(r"^Farmacity\. 40% con Tu Farmacity: \$\s4\.404\.$")
        )
        expect(pestania(page, "Farmacity").locator(".faltan-pestania")).to_have_text("1")
        guardado = producto_guardado(github, page, "Ibuprofeno 400 mg")
        assert guardado["link"] == IBU_F and guardado["dia"] == "", guardado
        remedios = next(
            c for c in github.lista("Matías")["categorias"] if c["nombre"] == "Remedios"
        )
        assert remedios["pestania"] == "t-farmacity"

        # 6. Un link de otra tienda se rechaza; cambiar de pestaña en el diálogo quita el link.
        page.click("#agregar-producto")
        page.fill("#producto-nombre", "Algo")
        page.fill("#producto-link", LECHE_C)
        page.locator("#producto-link").dispatch_event("change")
        expect(dialogo.locator(".error")).to_contain_text(
            "Ese link es de Carrefour, no de Farmacity."
        )
        page.select_option("#producto-pestania", "t-carrefour")
        expect(page.locator("#etiqueta-link")).to_have_text("Link de Carrefour")
        expect(page.locator("#campo-dia")).to_be_visible()
        expect(page.locator("#producto-link")).to_have_value(LECHE_C, timeout=2000)
        page.select_option("#producto-pestania", "t-farmacity")
        expect(page.locator("#producto-link")).to_have_value("")
        expect(page.locator("#ayuda-tiendas")).to_contain_text(
            "Se quitó un link que no corresponde a Farmacity."
        )
        # Seleccionar un texto y soltar el mouse afuera no cierra el diálogo; un clic afuera, sí.
        caja = caja_de(page.locator("#producto-nombre"))
        page.mouse.move(caja["x"] + 20, caja["y"] + caja["height"] / 2)
        page.mouse.down()
        page.mouse.move(20, caja["y"], steps=4)
        page.mouse.up()
        expect(page.locator("#producto-nombre")).to_have_value("Algo")
        expect(dialogo).to_be_visible()
        page.mouse.click(20, 400)
        expect(dialogo).to_be_hidden()

        # 7. Arrastrar un producto de Carrefour a la pestaña Farmacity.
        pestania(page, "Carrefour").click()
        expect(page.locator(".producto")).to_have_count(140)
        leche.scroll_into_view_if_needed()
        arrastrar(page, leche.locator(".principal"), pestania(page, "Farmacity"))
        expect(page.locator("#notificacion")).to_contain_text(
            "pasó a Farmacity (Lácteos y frescos)"
        )
        expect(page.locator(".producto")).to_have_count(139)
        page.wait_for_timeout(1200)
        movida = next(
            p for p in github.lista("Matías")["productos"] if p["nombre"] == "Leche descremada"
        )
        assert movida["link"] == "" and movida["dia"] == "", movida
        page.click("#notificacion button")  # Deshacer: vuelve con sus links.
        expect(page.locator(".producto")).to_have_count(140)
        page.wait_for_timeout(1200)
        movida = next(
            p for p in github.lista("Matías")["productos"] if p["nombre"] == "Leche descremada"
        )
        assert movida["link"] == LECHE_C and movida["dia"] == LECHE_D, movida
        assert not any(
            c["nombre"] == "Lácteos y frescos" and c["pestania"] == "t-farmacity"
            for c in github.lista("Matías")["categorias"]
        )

        # 8. Arrastrar entre categorías, marcar, filtros y desmarcar todo (por pestaña).
        destino = page.locator('.categoria:has(h2:text-is("Bebidas"))')
        salsa = producto(page, "Salsa para pizza")
        destino.locator("h2").scroll_into_view_if_needed()
        arrastrar(page, salsa.locator(".principal"), destino.locator("h2"))
        expect(destino.locator(".principal", has_text="Salsa para pizza")).to_have_count(1)
        expect(page.locator("#notificacion")).to_contain_text("«Salsa para pizza» pasó a Bebidas.")
        page.click("#notificacion button")
        expect(destino.locator(".principal", has_text="Salsa para pizza")).to_have_count(0)
        menu(page, "desmarcar-todo")
        expect(page.locator("#confirmar-texto")).to_have_text(
            "¿Desmarcar 37 productos marcados en Carrefour?"
        )
        page.click('#dialogo-confirmar [data-valor="si"]')
        expect(page.locator('[data-cuenta="faltan"]')).to_have_text("0")
        expect(pestania(page, "Farmacity").locator(".faltan-pestania")).to_have_text("1")
        page.click("#notificacion button")
        expect(page.locator('[data-cuenta="faltan"]')).to_have_text("37")
        # Desmarcar urgentes (del todo) y deshacer.
        menu(page, "desmarcar-urgentes")
        expect(page.locator("#confirmar-texto")).to_have_text(
            "¿Desmarcar 6 productos urgentes en Carrefour?"
        )
        page.click('#dialogo-confirmar [data-valor="si"]')
        expect(page.locator('[data-cuenta="urgentes"]')).to_have_text("0")
        expect(page.locator('[data-cuenta="faltan"]')).to_have_text("31")
        expect(menu(page).locator('[data-menu="desmarcar-urgentes"]')).to_be_hidden()
        page.keyboard.press("Escape")
        page.click("#notificacion button")
        expect(page.locator('[data-cuenta="urgentes"]')).to_have_text("6")

        # 8b. Resumen de cada categoría, colapsar/expandir todo.
        textos = page.locator(".resumen").all_text_contents()
        assert textos and all(RESUMEN.match(x) for x in textos), textos
        assert any("urgente" in x for x in textos), textos
        expect(page.locator(".resumen-total").first).to_be_hidden()
        expect(menu(page).locator('[data-menu="plegar"]')).to_have_text("Colapsar todo")
        page.click('#menu-acciones [data-menu="plegar"]')
        expect(page.locator(".categoria details[open]")).to_have_count(0)
        expect(page.locator(".resumen-total").first).to_be_visible()
        expect(menu(page).locator('[data-menu="plegar"]')).to_have_text("Expandir todo")
        page.keyboard.press("Escape")
        captura(page, "05b-colapsado")
        menu(page, "plegar")
        expect(page.locator(".categoria details:not([open])")).to_have_count(0)

        # 8c. Pasar la categoría Botiquín entera a Farmacity (y deshacer).
        botiquin = page.locator('.categoria:has(h2:text-is("Botiquín"))')
        cantidad_botiquin = botiquin.locator(".producto").count()
        page.evaluate("scrollTo(0, 0)")
        botiquin.locator("h2").scroll_into_view_if_needed()
        arrastrar(page, botiquin.locator("h2"), pestania(page, "Farmacity"))
        expect(page.locator("#notificacion")).to_contain_text(
            f"«Botiquín» pasó a Farmacity ({cantidad_botiquin} productos)."
        )
        expect(botiquin).to_have_count(0)
        page.wait_for_timeout(1200)
        datos = github.lista("Matías")
        id_botiquin = next(c["id"] for c in datos["categorias"] if c["nombre"] == "Botiquín")
        assert (
            next(c for c in datos["categorias"] if c["id"] == id_botiquin)["pestania"]
            == "t-farmacity"
        )
        assert all(
            not x["link"] and not x["dia"]
            for x in datos["productos"]
            if x["categoria"] == id_botiquin
        )
        page.click("#notificacion button")  # Deshacer
        expect(botiquin.locator(".producto")).to_have_count(cantidad_botiquin)
        page.wait_for_timeout(1200)
        restaurada = github.lista("Matías")
        assert (
            next(c for c in restaurada["categorias"] if c["id"] == id_botiquin)["pestania"]
            == "t-carrefour"
        )
        originales = json.loads(LISTA_DE_EJEMPLO.read_text(encoding="utf-8"))["productos"]
        links = {
            x["id"]: (x["link"], x["dia"]) for x in originales if x["categoria"] == id_botiquin
        }
        assert {
            x["id"]: (x["link"], x["dia"])
            for x in restaurada["productos"]
            if x["categoria"] == id_botiquin
        } == links

        # 8d. Orden libre (en Ajustes): acomodar arrastrando, y volver al alfabético.
        page.click("#abrir-cuenta")
        expect(page.locator("#titulo-cuenta")).to_have_text("Ajustes")
        expect(page.locator("#orden-alfabetico")).to_be_checked()
        page.uncheck("#orden-alfabetico")
        expect(page.locator("#orden-ayuda")).to_contain_text("arrastrándolos")
        captura(page, "05c-ajustes-orden")
        page.keyboard.press("Escape")
        page.wait_for_timeout(1200)
        assert github.lista("Matías")["ajustes"] == {"orden": "libre"}
        almacen = page.locator('.categoria:has(h2:text-is("Almacén"))')
        nombres = almacen.locator(".principal").all_text_contents()
        almacen.locator("h2").scroll_into_view_if_needed()
        # El tercer producto de Almacén, arriba del primero.
        tercero, primero = producto(page, nombres[2]), producto(page, nombres[0])
        arrastrar(page, tercero.locator(".principal"), primero, altura=0.2)
        expect(almacen.locator(".principal")).to_have_text(
            [nombres[2], nombres[0], nombres[1], *nombres[3:]]
        )
        # La primera categoría de la segunda columna, antes de Almacén.
        page.evaluate("scrollTo(0, 0)")
        otra = page.evaluate("""() => {
          const titulos = [...document.querySelectorAll('.categoria h2')];
          const x0 = titulos[0].getBoundingClientRect().x;
          return titulos.find((h) => h.getBoundingClientRect().x > x0 + 100).textContent;
        }""")
        arrastrar(
            page,
            page.locator(f'.categoria h2:text-is("{otra}")'),
            almacen.locator("h2"),
            altura=0.1,
        )
        expect(page.locator(".categoria h2").first).to_have_text(otra)
        captura(page, "05d-orden-libre")
        page.wait_for_timeout(1200)
        guardada = github.lista("Matías")
        orden_cats = [c["nombre"] for c in guardada["categorias"] if c["pestania"] == "t-carrefour"]
        assert orden_cats[:2] == [otra, "Almacén"], orden_cats
        id_almacen = next(c["id"] for c in guardada["categorias"] if c["nombre"] == "Almacén")
        primero_almacen = next(
            x["nombre"] for x in guardada["productos"] if x["categoria"] == id_almacen
        )
        assert primero_almacen == nombres[2]
        page.reload()
        expect(page.locator(".categoria h2").first).to_have_text(otra, timeout=10000)
        page.click("#abrir-cuenta")
        page.check("#orden-alfabetico")
        page.keyboard.press("Escape")
        expect(page.locator(".categoria h2").first).to_have_text("Almacén")
        expect(almacen.locator(".principal").first).to_have_text(nombres[0])

        # 8e. Precios con descuento (y la comparación con Día con descuento).
        expect(page.locator("#con-descuento")).to_have_attribute("aria-pressed", "false")
        page.click("#con-descuento")
        celda = leche.locator('.precio[data-columna="principal"]')
        expect(celda.locator(".monto")).to_have_text(re.compile(r"\$\s1\.987$"))
        expect(celda.locator(".nota-precio")).to_have_text("3x2")
        # Día, con su 2do al 50%, sale 1.676 por unidad: sigue siendo más barato.
        dia = leche.locator('.precio[data-columna="dia"]')
        expect(dia.locator(".monto")).to_have_text(re.compile(r"\$\s1\.676$"))
        expect(dia.locator(".nota-precio")).to_have_text("2do al 50%")
        expect(dia).to_have_class(re.compile("mas-barato"))
        expect(celda).not_to_have_class(re.compile("mas-barato"))
        leche.scroll_into_view_if_needed()
        captura(page, "05e-con-descuento")
        page.click("#con-descuento")
        expect(celda.locator(".monto")).to_have_text(re.compile(r"\$\s2\.980"))
        expect(celda.locator(".nota-precio")).to_have_count(0)

        # 9. Cambios desde otra compu (conflicto al guardar).
        page.wait_for_timeout(1200)
        datos = copy.deepcopy(github.lista("Matías"))
        next(p for p in datos["productos"] if p["nombre"] == "Pionono")["estado"] = "urgente"
        github.poner(github.ruta_de("Matías"), datos)
        producto(page, "Banana").locator(".tilde").click()
        page.wait_for_timeout(1500)
        estados = {p["nombre"]: p["estado"] for p in github.lista("Matías")["productos"]}
        assert estados["Pionono"] == "urgente", estados
        expect(producto(page, "Pionono")).to_have_attribute("data-estado", "urgente")

        # 10. Agregar en Carrefour con "Traer datos"; producto repetido.
        page.click("#agregar-producto")
        expect(page.locator("#producto-pestania")).to_have_value("t-carrefour")
        page.fill("#producto-link", NUEVO_C + "?skuId=1")
        page.click("#traer-datos")
        expect(page.locator("#ayuda-tiendas")).to_contain_text("Precio en Carrefour", timeout=30000)
        expect(page.locator("#producto-nombre")).to_have_value("Yerba mate suave")
        expect(page.locator("#producto-dia")).to_have_value(
            NUEVO_D
        )  # El lector lo encontró en Día.
        expect(page.locator("#ayuda-tiendas")).to_contain_text("el link de Día")
        page.select_option("#producto-categoria", label="Almacén")
        dialogo.locator("button[type=submit]").click()
        yerba = producto(page, "Yerba mate suave")
        expect(yerba.locator(".detalle")).to_have_text("Playadito · 1 kg")
        page.click("#agregar-producto")
        page.fill("#producto-nombre", "arroz parboil en bolsa")
        page.fill("#producto-marca", "gallo oro")
        page.fill("#producto-cantidad", "1")
        page.select_option("#producto-unidad", "kg")
        dialogo.locator("button[type=submit]").click()
        expect(dialogo.locator(".error")).to_contain_text("Ya está en la lista")
        page.keyboard.press("Escape")

        # 10b. Carrito de la pestaña: cantidades, promos por cantidad y con condición.
        boton_carrito = page.locator("#abrir-carrito")
        expect(boton_carrito).to_be_visible()
        total_antes = page.locator("#total-carrito").text_content()
        boton_carrito.click()
        expect(page.locator("#titulo-carrito")).to_have_text("Carrito de Carrefour")
        fila_leche = page.locator(
            ".item-carrito",
            has=page.locator(".principal", has_text=re.compile("^Leche descremada$")),
        )
        expect(fila_leche.locator("input")).to_have_value("1")
        expect(fila_leche.locator(".item-subtotal")).to_have_text(re.compile(r"\$\s2\.980$"))
        expect(fila_leche.locator(".item-promo")).to_have_text("Llevando 2 más: 3x2")
        fila_leche.locator(".mas").click()
        fila_leche.locator(".mas").click()
        expect(fila_leche.locator("input")).to_have_value("3")
        expect(fila_leche.locator(".item-subtotal")).to_have_text(re.compile(r"\$\s5\.960$"))
        expect(fila_leche.locator(".item-promo")).to_have_text(
            re.compile(r"^3x2: ahorrás \$\s2\.980$")
        )
        expect(fila_leche.locator(".mas")).to_be_focused()
        expect(page.locator("#carrito-ahorro")).to_contain_text("2.980")
        fila_yerba = page.locator(
            ".item-carrito", has=page.locator(".principal", has_text="Yerba mate suave")
        )
        fila_yerba.locator("input").fill("2")
        fila_yerba.locator("input").press("Enter")
        expect(fila_yerba.locator(".item-subtotal")).to_have_text(re.compile(r"\$\s7\.020$"))
        # Los que no tienen precio, al final y plegados.
        expect(page.locator("#carrito-sin-precio summary")).to_have_text(
            re.compile(r"^\d+ productos sin precio \(no se suman\)$")
        )
        expect(page.locator("#carrito-sin-precio li").first).to_be_hidden()
        expect(page.locator("#carrito-fecha")).to_contain_text("Precios de hoy a las")
        # Una sola barra: el diálogo no se desplaza más allá de su contenido,
        # y los totales se ven siempre.
        dialogo_carrito = page.locator("#dialogo-carrito")
        sobra = dialogo_carrito.evaluate(
            "d => d.scrollHeight - d.querySelector('.formulario').offsetHeight"
        )
        assert sobra <= 2, f"el carrito se desplaza {sobra}px de más"
        assert (
            page.locator(".lista-carrito").evaluate("l => getComputedStyle(l).overflowY")
            == "visible"
        )
        dialogo_carrito.evaluate("d => d.scrollTo(0, 0)")
        expect(page.locator("#carrito-total")).to_be_in_viewport()
        captura(page, "05f-carrito")
        # Solo urgentes (y vuelta a todos).
        total_todos = page.locator("#carrito-total").text_content()
        page.click('[data-cuales="urgentes"]')
        expect(page.locator('[data-cuales="urgentes"]')).to_have_attribute("aria-pressed", "true")
        # Los 6 urgentes de la lista y el Pionono (que se marcó urgente desde otra compu).
        expect(page.locator('[data-cuenta-carrito="urgentes"]')).to_have_text("7")
        expect(page.locator("#carrito-sin-precio li")).to_have_count(7)
        expect(page.locator("#carrito-total")).not_to_have_text(total_todos)
        expect(page.locator("#abrir-carrito")).to_have_attribute(
            "title", "Carrito de Carrefour (solo urgentes)"
        )
        captura(page, "05g-carrito-urgentes")
        page.click('[data-cuales="todos"]')
        expect(page.locator("#carrito-total")).to_have_text(total_todos)
        # Con las promos con condición, a una unidad de leche le gana el 15% con tarjeta.
        fila_leche.locator("input").fill("1")
        fila_leche.locator("input").press("Enter")
        page.check("#carrito-condicion")
        expect(fila_leche.locator(".item-subtotal")).to_have_text(re.compile(r"\$\s2\.533$"))
        expect(fila_leche.locator(".item-promo")).to_have_text(
            re.compile(r"^15% con tarjeta: ahorrás")
        )
        page.uncheck("#carrito-condicion")
        fila_leche.locator("input").fill("3")
        fila_leche.locator("input").press("Enter")
        page.keyboard.press("Escape")
        expect(page.locator("#total-carrito")).not_to_have_text(total_antes)
        # La cantidad se recuerda al recargar, y se olvida al desmarcar.
        page.reload()
        expect(page.locator(".producto")).to_have_count(141, timeout=10000)
        boton_carrito.click()
        expect(fila_leche.locator("input")).to_have_value("3")
        page.keyboard.press("Escape")
        producto(page, "Leche descremada").locator(".tilde").click()
        producto(page, "Leche descremada").locator(".tilde").click()
        boton_carrito.click()
        expect(fila_leche.locator("input")).to_have_value("1")
        page.keyboard.press("Escape")
        # En Farmacity, su propio carrito.
        pestania(page, "Farmacity").click()
        boton_carrito.click()
        expect(page.locator("#titulo-carrito")).to_have_text("Carrito de Farmacity")
        expect(page.locator(".item-carrito")).to_have_count(1)
        page.check("#carrito-condicion")
        expect(page.locator("#carrito-total")).to_have_text(re.compile(r"\$\s4\.404$"))
        page.uncheck("#carrito-condicion")
        expect(page.locator("#carrito-total")).to_have_text(re.compile(r"\$\s7\.340$"))
        page.keyboard.press("Escape")
        pestania(page, "Carrefour").click()

        # 10c. Al abrir, la lista se muestra al instante con la copia de esta compu
        # (aunque GitHub tarde o falle).
        assert page.evaluate(
            "Object.keys(localStorage).some((k) => k.startsWith('changuito:copia:'))"
        )
        github.listas_caidas = True
        page.reload()
        expect(page.locator(".producto")).to_have_count(141, timeout=10000)
        expect(page.locator("#banda")).to_be_visible()
        expect(page.locator("#contenido")).not_to_have_attribute("inert", "")
        github.listas_caidas = False
        page.click("#banda button")
        expect(page.locator("#banda")).to_be_hidden()

        # 11. Pestañas: agregar una sin tienda, renombrarla y eliminarla.
        page.click("#agregar-pestania")
        expect(page.locator("#titulo-pestania")).to_have_text("Agregar pestaña")
        page.fill("#pestania-nombre", "farmacity")
        page.locator("#dialogo-pestania button[type=submit]").click()
        expect(page.locator("#dialogo-pestania .error")).to_contain_text(
            "Ya hay una pestaña «Farmacity»"
        )
        page.fill("#pestania-nombre", "Verdulería")
        page.locator("#dialogo-pestania button[type=submit]").click()
        expect(pestania(page, "Verdulería")).to_have_attribute("aria-selected", "true")
        expect(page.locator("#estado-precios")).to_have_text("")
        menu(page, "editar-pestania")
        expect(page.locator("#campo-pestania-tienda")).to_be_hidden()
        expect(page.locator("#pestania-tienda-fija")).to_have_text("No muestra precios.")
        page.fill("#pestania-nombre", "Verdulería de Juan")
        page.locator("#dialogo-pestania button[type=submit]").click()
        expect(pestania(page, "Verdulería de Juan")).to_have_count(1)
        page.click("#agregar-producto")
        expect(page.locator("#tiendas")).to_be_hidden()
        page.fill("#producto-nombre", "Tomate")
        page.fill("#producto-categoria-nueva", "Verduras")
        dialogo.locator("button[type=submit]").click()
        expect(producto(page, "Tomate")).to_have_count(1)
        expect(producto(page, "Tomate").locator(".precio:visible")).to_have_count(0)
        captura(page, "05-pestania-sin-tienda")
        menu(page, "editar-pestania")
        page.click("#eliminar-pestania")
        expect(page.locator("#dialogo-pestania .error")).to_contain_text("tiene 1 producto")
        page.keyboard.press("Escape")
        producto(page, "Tomate").hover()
        producto(page, "Tomate").locator(".editar").click()
        page.click("#eliminar-producto")
        page.click('#dialogo-confirmar [data-valor="si"]')
        menu(page, "editar-pestania")
        page.click("#eliminar-pestania")
        page.click('#dialogo-confirmar [data-valor="si"]')
        expect(page.locator("#pestanias .pestania > span:first-child")).to_have_text(
            ["Carrefour", "Farmacity"]
        )
        page.wait_for_timeout(1200)
        assert [x["nombre"] for x in github.lista("Matías")["pestanias"]] == [
            "Carrefour",
            "Farmacity",
        ]

        # 12. Categorías de la pestaña actual.
        pestania(page, "Farmacity").click()
        expect(menu(page).locator('[data-menu="categorias"]')).to_have_text(
            "Categorías de Farmacity"
        )
        page.click('#menu-acciones [data-menu="categorias"]')
        expect(page.locator("#titulo-categorias")).to_have_text("Categorías de Farmacity")
        expect(page.locator("#lista-categorias li")).to_have_count(1)
        page.fill("#nueva-categoria", "Perfumeria")
        page.click("#form-nueva-categoria button")
        expect(page.locator("#lista-categorias li")).to_have_count(2)
        # «Guardar» aparece al cambiar el nombre; el guardado de lo anterior no lo pisa.
        fila = page.locator("#lista-categorias li").first
        expect(fila.locator("button[type=submit]")).to_be_hidden()
        fila.locator("input").fill("Perfumería")
        page.wait_for_timeout(1500)
        expect(fila.locator("input")).to_have_value("Perfumería")
        captura(page, "12b-categorias")
        fila.locator("button[type=submit]").click()
        expect(page.locator(".categoria h2", has_text="Perfumería")).to_have_count(1)
        expect(fila.locator("button[type=submit]")).to_be_hidden()
        # Una repetida se rechaza; una vacía se puede eliminar.
        page.fill("#nueva-categoria", "remedios")
        page.click("#form-nueva-categoria button")
        expect(page.locator("#dialogo-categorias .error")).to_have_text(
            "Ya existe la categoría «Remedios»."
        )
        page.fill("#nueva-categoria", "Otra")
        page.click("#form-nueva-categoria button")
        expect(page.locator("#dialogo-categorias .error")).to_be_hidden()
        page.locator("#lista-categorias li").first.locator(".enlace-peligro").click()
        expect(page.locator("#confirmar-texto")).to_have_text("¿Eliminar la categoría «Otra»?")
        page.click('#dialogo-confirmar [data-valor="si"]')
        expect(page.locator("#lista-categorias li")).to_have_count(2)
        page.keyboard.press("Escape")
        pestania(page, "Carrefour").click()

        # 13. Búsqueda (solo en la pestaña actual).
        page.keyboard.press("/")
        page.keyboard.type("lavandin")
        expect(page.locator(".producto:visible")).to_have_count(1)
        page.keyboard.press("Escape")
        page.fill("#buscar", "ibuprofeno")
        expect(page.locator("#sin-resultados button")).to_have_text(
            re.compile("^\\s*Agregar «ibuprofeno»\\s*$")
        )
        page.click("#sin-resultados button")
        expect(page.locator("#producto-nombre")).to_have_value("ibuprofeno")
        page.click("#traer-datos")
        expect(dialogo.locator(".error")).to_have_text(
            "Pegá primero el link del producto en Carrefour."
        )
        page.keyboard.press("Escape")
        page.fill("#buscar", "")

        # 13b. Si lo que se agrega no coincide con la búsqueda, la búsqueda se borra para mostrarlo.
        page.fill("#buscar", "yerba")
        page.click("#agregar-producto")
        page.fill("#producto-nombre", "Zapallo")
        dialogo.locator("button[type=submit]").click()
        expect(producto(page, "Zapallo")).to_be_visible()
        expect(page.locator("#buscar")).to_have_value("")
        producto(page, "Zapallo").hover()
        producto(page, "Zapallo").locator(".editar").click()
        page.click("#eliminar-producto")
        page.click('#dialogo-confirmar [data-valor="si"]')
        expect(producto(page, "Zapallo")).to_have_count(0)

        # 14. Matías suma a la abuela con una copia de su lista (ella ya tiene la página abierta).
        abuela_ctx, pagina = contexto_nuevo(navegador, github, errores)
        pagina.goto(f"http://127.0.0.1:{PUERTO}/")
        expect(pagina.locator("#pantalla-acceso")).to_be_visible(timeout=15000)
        page.click("#abrir-cuenta")
        page.locator("#dialogo-cuenta summary", has_text="Personas").click()
        page.locator("#dialogo-cuenta summary", has_text="Sumar a una persona").click()
        page.fill("#persona-nombre", "Abuela")
        page.fill("#persona-clave", "la contraseña de la abuela")
        page.check("#persona-copia")
        page.fill("#persona-mia", "mate con tostadas")
        captura(page, "06-sumar-persona")
        page.locator("#form-persona button[type=submit]").click()
        expect(page.locator("#dialogo-cuenta .aviso-ok")).to_contain_text(
            "ya puede entrar", timeout=15000
        )
        expect(page.locator("#lista-personas li")).to_have_count(3)
        abuela = github.lista("Abuela")
        assert len(abuela["productos"]) == 142 and all(
            x["estado"] == "no_falta" for x in abuela["productos"]
        )
        entrar(pagina, "abuela", "la contraseña de la abuela")  # Sin recargar.
        expect(pagina.locator(".producto")).to_have_count(141, timeout=10000)
        abuela_ctx.close()
        # Sofi se olvidó la contraseña: Matías le pone una nueva (su lista no cambia).
        page.locator("#seccion-clave-ajena summary").click()
        page.select_option("#ajena-persona", label="Sofi")
        page.fill("#ajena-clave", "una frase nueva de sofi")
        page.fill("#ajena-mia", "mate con tostadas")
        page.locator("#form-clave-ajena button[type=submit]").click()
        expect(page.locator("#dialogo-cuenta .aviso-ok")).to_contain_text(
            "Sofi ya puede entrar", timeout=15000
        )
        assert next(u for u in github.usuarios() if u["nombre"] == "Sofi")["lista"] == listas[1]
        captura(page, "06b-personas")
        page.keyboard.press("Escape")
        expect(page.locator("#ver-lista option")).to_have_text(["Matías (vos)", "Sofi", "Abuela"])

        # 15. Matías ve y edita la lista de Sofi (vacía; se crea al guardar).
        page.select_option("#ver-lista", label="Sofi")
        expect(page.locator("#ver-lista-caja")).to_have_class(re.compile("ajena"))
        expect(page.locator("#sin-categorias")).to_be_visible()
        expect(page.locator(".producto")).to_have_count(0)
        page.click("#agregar-producto")
        page.fill("#producto-nombre", "Protector solar")
        page.fill("#producto-categoria-nueva", "Higiene")
        dialogo.locator("button[type=submit]").click()
        expect(producto(page, "Protector solar")).to_have_count(1)
        captura(page, "07-lista-de-sofi")
        page.wait_for_timeout(1200)
        assert [x["nombre"] for x in github.lista("Sofi")["productos"]] == ["Protector solar"]
        assert not any(
            x["nombre"] == "Protector solar" for x in github.lista("Matías")["productos"]
        )
        page.select_option("#ver-lista", label="Matías (vos)")
        expect(page.locator(".producto")).to_have_count(141)
        expect(page.locator("#ver-lista-caja")).not_to_have_class(re.compile("ajena"))

        # 16. Sofi entra y ve solo su lista; no administra.
        sofi_ctx, sofi = contexto_nuevo(navegador, github, errores)
        sofi.goto(f"http://127.0.0.1:{PUERTO}/")
        entrar(sofi, "sofi", "una frase nueva de sofi")
        expect(sofi.locator(".producto")).to_have_count(1)
        expect(producto(sofi, "Protector solar")).to_have_count(1)
        expect(sofi.locator("#ver-lista-caja")).to_be_hidden()
        sofi.click("#abrir-cuenta")
        sofi.wait_for_timeout(500)
        for seccion in sofi.locator("#dialogo-cuenta details[data-solo-admin]").all():
            expect(seccion).to_be_hidden()
        sofi.keyboard.press("Escape")
        # La sesión queda cifrada en el dispositivo.
        guardada = json.loads(sofi.evaluate("localStorage.getItem('changuito:sesion')"))
        assert set(guardada) == {"iv", "datos"}, guardada
        # Una sesión de antes de cifrarlas (se usa más abajo).
        sesion_sofi = json.dumps(
            {
                "nombre": "Sofi",
                "clave": "sofi",
                "lista": listas[1],
                "token": TOKEN,
                "repoDatos": DATOS,
                "repoSitio": "matias/changuito",
                "admin": False,
                "adminNombre": "Matías",
            }
        )
        # Si otro dispositivo eliminó el producto, se avisa que el cambio no se guardó.
        sin_productos = copy.deepcopy(github.lista("Sofi")) | {"productos": []}
        github.poner(github.ruta_de("Sofi"), sin_productos)
        producto(sofi, "Protector solar").locator(".tilde").click()
        expect(sofi.locator("#notificacion")).to_contain_text(
            "Un cambio no se pudo guardar: El producto ya no existe"
        )
        expect(sofi.locator(".producto")).to_have_count(0)
        # Al salir se borran de la compu la sesión y las copias de las listas.
        assert sofi.evaluate(
            "Object.keys(localStorage).some((k) => k.startsWith('changuito:copia:'))"
        )
        sofi.click("#abrir-cuenta")
        sofi.click("#salir")
        expect(sofi.locator("#pantalla-acceso")).to_be_visible(timeout=10000)
        claves = sofi.evaluate("Object.keys(localStorage)")
        assert not any(
            k.startswith(("changuito:copia:", "changuito:sesion", "changuito:carrito"))
            for k in claves
        ), claves
        sofi_ctx.close()

        # 17. Modo oscuro, recarga y pantalla chica.
        elegir_tema(page, "Oscuro")
        captura(page, "08-oscuro")
        page.reload()
        expect(page.locator(".producto")).to_have_count(141, timeout=10000)
        expect(page.locator("html")).to_have_attribute("data-tema", "oscuro")
        expect(page.locator("#comparar-dia")).to_have_attribute("aria-pressed", "true")
        pestania(page, "Farmacity").click()
        page.reload()
        expect(pestania(page, "Farmacity")).to_have_attribute(
            "aria-selected", "true", timeout=10000
        )
        for ancho in (1024, 768):
            page.set_viewport_size({"width": ancho, "height": 860})
            captura(page, f"09-ancho-{ancho}")
        page.set_viewport_size({"width": 375, "height": 860})
        sin_desborde = page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert sin_desborde, "la página se desborda a lo ancho en 375 px"
        page.set_viewport_size({"width": 400, "height": 860})
        captura(page, "09-celular")
        page.set_viewport_size({"width": 1440, "height": 900})
        elegir_tema(page, "Como el dispositivo")
        expect(page.locator("html")).to_have_attribute("data-tema", "claro")

        # 17b. En un celular: todo entra a lo ancho, menú, botón flotante y arrastrar con el dedo.
        cel_ctx, cel = contexto_nuevo(
            navegador,
            github,
            errores,
            viewport={"width": 390, "height": 844},
            device_scale_factor=2,
            is_mobile=True,
            has_touch=True,
        )
        cel.goto(f"http://127.0.0.1:{PUERTO}/")
        expect(cel.locator("#pantalla-acceso")).to_be_visible(timeout=15000)
        assert cel.evaluate("matchMedia('(hover: none) and (pointer: coarse)').matches")
        captura(cel, "11-celular-acceso")
        entrar(cel, "Matías", "mate con tostadas")
        expect(cel.locator(".producto")).to_have_count(141, timeout=10000)
        pestania(cel, "Carrefour").click()
        for ancho in (320, 360, 390):
            cel.set_viewport_size({"width": ancho, "height": 844})
            desborde = cel.evaluate(
                "document.documentElement.scrollWidth - document.documentElement.clientWidth"
            )
            assert desborde <= 0, f"a {ancho} px la página se desborda {desborde} px"
        captura(cel, "11-celular-lista")
        # Lo que se toca mide al menos 44 px de alto (2,75rem).
        chicos = cel.evaluate("""() => [...document.querySelectorAll(
            '#pantalla-lista :is(button:not([hidden]), input, select)')]
          .filter((e) => e.offsetParent && !e.closest('[hidden], dialog, .menu'))
          .map((e) => [e.id || e.className, e.getBoundingClientRect().height])
          .filter(([, alto]) => alto < 43.5)""")
        assert not chicos, f"botones chicos para el dedo: {chicos[:8]}"
        # Ningún producto ocupa más de una fila por los botones (el precio sí va abajo).
        partidas = cel.evaluate("""() => [
            ...document.querySelectorAll('.producto:not(.con-precio)')]
          .filter((f) => !f.hidden && f.querySelector('.editar').getBoundingClientRect().top
                         > f.querySelector('.tilde').getBoundingClientRect().top + 10)
          .map((f) => f.querySelector('.principal').textContent)""")
        assert not partidas, f"filas partidas en el celular: {partidas[:5]}"
        # Agregar: botón flotante abajo a la derecha (siempre a mano).
        agregar = cel.locator("#agregar-producto")
        caja = caja_de(agregar)
        assert caja["y"] + caja["height"] > 844 - 40 and caja["x"] + caja["width"] > 390 - 40, caja
        cel.evaluate("scrollTo(0, 1500)")
        expect(agregar).to_be_in_viewport()
        expect(
            cel.locator(".encabezado-lista")
        ).to_be_in_viewport()  # Pestañas y barra, fijas arriba.
        captura(cel, "11-celular-deslizada")
        # En el celular, los interruptores están en «Más acciones».
        expect(cel.locator("#comparar-dia")).to_be_hidden()
        opcion = menu(cel).locator('[data-menu="descuentos"]')
        expect(opcion).to_have_attribute("aria-checked", "false")
        captura(cel, "11-celular-menu")
        opcion.click()
        expect(menu(cel).locator('[data-menu="descuentos"]')).to_have_attribute(
            "aria-checked", "true"
        )
        cel.click('#menu-acciones [data-menu="comparar"]')
        expect(cel.locator(".hoja")).to_have_attribute("data-comparar", "")
        expect(menu(cel).locator('[data-menu="comparar"]')).to_have_attribute(
            "aria-checked", "true"
        )
        cel.keyboard.press("Escape")
        captura(cel, "11-celular-comparar")
        # Tocar marca y desmarca, como siempre.
        banana = producto(cel, "Banana")
        banana.scroll_into_view_if_needed()
        estado = banana.get_attribute("data-estado")
        banana.locator(".tilde").tap()
        expect(banana).not_to_have_attribute("data-estado", estado)
        # Desplazar con el dedo (sin esperar) no arrastra.
        cel.evaluate("scrollTo(0, 0)")
        jugo = producto(cel, "Jugo de naranja")
        jugo.scroll_into_view_if_needed()
        caja = caja_de(jugo.locator(".tilde"))
        cdp = cel_ctx.new_cdp_session(cel)
        punto = {"x": caja["x"] + 20, "y": caja["y"] + caja["height"] / 2}
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [punto]})
        cdp.send(
            "Input.dispatchTouchEvent",
            {"type": "touchMove", "touchPoints": [{**punto, "y": punto["y"] - 60}]},
        )
        cel.wait_for_timeout(600)
        expect(cel.locator(".arrastrando, .fantasma-arrastre")).to_have_count(0)
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        cdp.detach()
        # Mantener apretado y soltar en el mismo lugar: no cambia nada.
        guardados = len(github.guardados)
        arrastrar_con_el_dedo(cel, jugo.locator(".principal"), jugo.locator(".principal"))
        cel.wait_for_timeout(1200)
        expect(cel.locator(".fantasma-arrastre, .arrastrando, .destino")).to_have_count(0)
        assert jugo.get_attribute("data-estado") == "no_falta"
        assert len(github.guardados) == guardados, github.guardados[guardados:]
        # Mantener apretado y arrastrar a la categoría de abajo (Botiquín).
        botiquin = cel.locator('.categoria:has(h2:text-is("Botiquín"))')
        cel.evaluate("(y) => scrollBy(0, y)", caja_de(jugo)["y"] - 300)
        arrastrar_con_el_dedo(cel, jugo.locator(".principal"), botiquin.locator("h2"))
        expect(cel.locator("#notificacion")).to_contain_text("«Jugo de naranja» pasó a Botiquín.")
        expect(botiquin.locator(".principal", has_text="Jugo de naranja")).to_have_count(1)
        expect(cel.locator(".fantasma-arrastre, .arrastrando")).to_have_count(0)
        assert jugo.get_attribute("data-estado") == "no_falta"  # Soltar no cuenta como tocar.
        captura(cel, "11-celular-arrastre")
        cel.click("#notificacion button")
        expect(botiquin.locator(".principal", has_text="Jugo de naranja")).to_have_count(0)
        # Con el dedo quieto cerca del borde de abajo, la lista se desliza sola.
        cel.evaluate("(y) => scrollBy(0, y)", caja_de(jugo)["y"] - 300)
        cdp = cel_ctx.new_cdp_session(cel)
        caja = caja_de(jugo.locator(".principal"))
        punto = {"x": caja["x"] + 30, "y": caja["y"] + caja["height"] / 2}
        cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [punto]})
        cel.wait_for_timeout(550)
        antes = cel.evaluate("scrollY")
        cdp.send(
            "Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{**punto, "y": 820}]}
        )
        cel.wait_for_timeout(900)
        assert cel.evaluate("scrollY") > antes + 300, (
            "la lista no se deslizó con el dedo quieto abajo"
        )
        medio = {**punto, "y": 420}
        cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [medio]})
        cel.wait_for_timeout(100)
        categoria = cel.evaluate(
            "(p) => document.elementFromPoint(p.x, p.y).closest('.categoria')"
            ".querySelector('h2').textContent",
            medio,
        )
        cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        cdp.detach()
        expect(cel.locator("#notificacion")).to_contain_text(
            f"«Jugo de naranja» pasó a {categoria}."
        )
        cel.click("#notificacion button")
        jugo.scroll_into_view_if_needed()
        # Y a la pestaña Farmacity (las pestañas quedan arriba, fijas).
        arrastrar_con_el_dedo(cel, jugo.locator(".principal"), pestania(cel, "Farmacity"))
        expect(cel.locator("#notificacion")).to_contain_text(
            "«Jugo de naranja» pasó a Farmacity (Bebidas)"
        )
        cel.click("#notificacion button")
        expect(jugo).to_have_count(1)
        # El diálogo de un producto entra en la pantalla.
        cel.evaluate("scrollTo(0, 0)")
        agregar.click()
        dialogo_cel = cel.locator("#dialogo-producto")
        expect(dialogo_cel).to_be_visible()
        caja = caja_de(dialogo_cel)
        assert caja["x"] >= 0 and caja["x"] + caja["width"] <= 390, caja
        cel.wait_for_timeout(300)  # Que termine de aparecer.
        captura(cel, "11-celular-producto")
        cel.keyboard.press("Escape")
        cel.locator("#abrir-carrito").click()
        expect(cel.locator("#dialogo-carrito")).to_be_visible()
        cel.wait_for_timeout(300)
        captura(cel, "11-celular-carrito")
        cel.keyboard.press("Escape")
        cel_ctx.close()

        # 18. Borrar a Sofi: se borra su lista y se le cierra la sesión.
        page.click("#abrir-cuenta")
        page.locator("#dialogo-cuenta summary", has_text="Personas").click()
        page.locator("#lista-personas li", has_text="Sofi").locator("button").click()
        expect(page.locator("#confirmar-texto")).to_contain_text("Se borra también su lista")
        page.click('#dialogo-confirmar [data-valor="si"]')
        expect(page.locator("#dialogo-cuenta .aviso-ok")).to_contain_text("Listo: se borró a Sofi.")
        assert [u["nombre"] for u in github.usuarios()] == ["Matías", "Abuela"]
        assert f"{DATOS}/listas/{listas[1]}.json" not in github.archivos
        page.keyboard.press("Escape")
        expect(page.locator("#ver-lista option")).to_have_text(["Matías (vos)", "Abuela"])

        vieja, pagina = contexto_nuevo(navegador, github, errores)
        vieja.add_init_script(
            "if (!sessionStorage.getItem('ya')) { sessionStorage.setItem('ya', '1');"
            f" localStorage.setItem('changuito:sesion', {json.dumps(sesion_sofi)}); }}"
        )
        pagina.goto(f"http://127.0.0.1:{PUERTO}/")
        expect(pagina.locator("#pantalla-acceso")).to_be_visible(timeout=15000)
        expect(pagina.locator("#form-acceso .error")).to_contain_text(
            "Sofi ya no está en Changuito"
        )
        vieja.close()

        # 19. Una sesión dañada (sin lista) pide volver a entrar.
        daniada, pagina = contexto_nuevo(navegador, github, errores)
        sesion_daniada = json.loads(sesion_sofi)
        del sesion_daniada["lista"]
        daniada.add_init_script(
            f"localStorage.setItem('changuito:sesion', {json.dumps(json.dumps(sesion_daniada))})"
        )
        pagina.goto(f"http://127.0.0.1:{PUERTO}/")
        expect(pagina.locator("#pantalla-acceso")).to_be_visible(timeout=15000)
        daniada.close()

        # 20. El token venció: se carga uno nuevo sin salir, y le sirve a todas las personas.
        github.token = TOKEN_NUEVO
        page.reload()
        expect(page.locator("#banda")).to_contain_text("venció", timeout=10000)
        captura(page, "10-token-vencido")
        page.click("#banda button")
        page.fill("#token-nuevo", TOKEN_NUEVO)
        page.fill("#token-mia", "mate con tostadas")
        page.locator("#form-token button[type=submit]").click()
        expect(page.locator("#dialogo-cuenta .aviso-ok")).to_have_text(
            "Listo: se guardó el token nuevo.", timeout=15000
        )
        page.keyboard.press("Escape")
        expect(page.locator("#banda")).to_be_hidden()
        acceso = github.archivos[ACCESO]["contenido"]
        assert TOKEN_NUEVO not in json.dumps(acceso)
        # La abuela había entrado con el token viejo: sale, entra de nuevo y listo.
        sesion_abuela = json.dumps(
            json.loads(sesion_sofi)
            | {"nombre": "Abuela", "clave": "abuela", "lista": github.usuarios()[1]["lista"]}
        )
        abuela_ctx, pagina = contexto_nuevo(navegador, github, errores)
        abuela_ctx.add_init_script(
            "if (!sessionStorage.getItem('ya')) { sessionStorage.setItem('ya', '1');"
            f" localStorage.setItem('changuito:sesion', {json.dumps(sesion_abuela)}); }}"
        )
        pagina.goto(f"http://127.0.0.1:{PUERTO}/")
        expect(pagina.locator("#banda")).to_contain_text("Salí y volvé a entrar", timeout=10000)
        pagina.click("#banda button")
        expect(pagina.locator("#pantalla-acceso")).to_be_visible(timeout=10000)
        entrar(pagina, "abuela", "la contraseña de la abuela")
        expect(pagina.locator(".producto").first).to_be_visible(timeout=10000)
        expect(pagina.locator("#banda")).to_be_hidden()
        abuela_ctx.close()

        # 21. Sin conexión: los cambios quedan en el dispositivo y se guardan después.
        sin_conexion(navegador, github, errores)

        # 22. Quien tiene la contraseña guardada como antes de diciembre de 2026.
        acceso_de_antes(navegador, errores)

        navegador.close()

    # 404 (archivos que todavía no existen), 409 (conflicto simulado), 503
    # (GitHub caído, simulado), 401 (token vencido, simulado) y los pedidos sin
    # conexión son respuestas esperadas.
    esperados = re.compile(r"status of (401|404|409|503)|ERR_FAILED|ERR_INTERNET_DISCONNECTED")
    ruidos = [e for e in errores if not esperados.search(e)]
    if ruidos:
        print("Errores en la consola:", *ruidos, sep="\n  ")
        return 1
    print("E2E OK —", len(github.pedidos), "pedidos a GitHub simulado")
    return 0


if __name__ == "__main__":
    sys.exit(main())
