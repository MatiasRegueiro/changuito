"""GitHub y el lector de precios simulados, y la página construida servida en esta compu.

Los datos son inventados: una lista de ejemplo (140 productos, 37 marcados y 6
urgentes, como la de una persona real) y las fichas de unos pocos productos, con
la misma forma que las escribe el lector (ver ``changuito-datos``).
"""

from __future__ import annotations

import base64
import copy
import functools
import hashlib
import http.server
import json
import re
import sys
import threading
import time
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlsplit

from ayudas import MOTOR
from playwright.sync_api import Route

SITIO = Path(__file__).resolve().parents[2] / "sitio"
LISTA_DE_EJEMPLO = Path(__file__).with_name("lista-de-ejemplo.json")
TOKEN = "github_pat_" + "A1b2C3d4E5" * 8  # Inventados.
TOKEN_NUEVO = "github_pat_" + "Z9y8X7w6V5" * 8
DATOS = "matias/changuito-datos"
ACCESO = "matias/changuito/docs/acceso.json"
PRECIOS = f"{DATOS}/precios.json"

LECHE_C = "https://www.carrefour.com.ar/leche-descremada-larga-vida-las-tres-ninas-1-l/p"
LECHE_D = (
    "https://diaonline.supermercadosdia.com.ar/leche-descremada-las-3-ninas-larga-vida-1-lt-58462/p"
)
ARROZ_C = "https://www.carrefour.com.ar/arroz-largo-fino-gallo-oro-1-kg/p"
NUEVO_C = "https://www.carrefour.com.ar/yerba-mate-playadito-suave-1-kg/p"
NUEVO_D = "https://diaonline.supermercadosdia.com.ar/yerba-mate-suave-playadito-1-kg-12345/p"
FIDEOS_C = "https://www.carrefour.com.ar/fideos-tirabuzon-matarazzo-500-g/p"
FIDEOS_D = "https://diaonline.supermercadosdia.com.ar/fideos-tirabuzon-matarazzo-500-gr-67890/p"
BANANA_C = "https://www.carrefour.com.ar/banana-seleccion-x-kg/p"
IBU_F = "https://www.farmacity.com/actron-ibuprofeno-400-mg-x-20-caps/p"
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
FICHAS: dict[str, dict[str, Any]] = {
    LECHE_C: {
        "nombre": "Leche descremada larga vida Las tres niñas 1 l.",
        "marca": "Las Tres Niñas",
        "cantidad": 1,
        "unidad": "L",
        "precio": 2980,
        "disponible": True,
        "producto": "644672",
        "rubro": "1/7/70",
        "promos": [
            {
                "etiqueta": "15% off",
                "minimo": 1,
                "factor": 0.85,
                "condicion": "con Tarjeta Carrefour",
            },
            {"etiqueta": "3x2", "minimo": 3, "factor": 2 / 3, "maximo": 24},
        ],
    },
    LECHE_D: {
        "nombre": "Leche Descremada Las 3 Niñas Larga Vida 1 Lt.",
        "marca": "LAS TRES NIÑAS",
        "cantidad": 1,
        "unidad": "L",
        "precio": 2235,
        "precio_lista": 2979,
        "disponible": True,
        "producto": "58462",
        "rubro": "3/9",
        "promos": [
            {"etiqueta": "2do al 50%", "minimo": 2, "factor": 0.75},
        ],
    },
    ARROZ_C: {
        "nombre": "Arroz largo fino Gallo Oro 1 kg.",
        "marca": "Gallo",
        "cantidad": 1,
        "unidad": "kg",
        "precio": 1890,
        "precio_lista": 2100,
        "disponible": True,
        "producto": "9001",
        "rubro": "2/20/200",
        "error": "La tienda no respondió (timeout).",
    },
    NUEVO_C: {
        "nombre": "Yerba mate suave Playadito 1 kg.",
        "marca": "Playadito",
        "cantidad": 1,
        "unidad": "kg",
        "precio": 5400,
        "disponible": True,
        "producto": "9002",
        "rubro": "2/21",
        "promos": [
            {"etiqueta": "2do al 70%", "minimo": 2, "factor": 0.65},
        ],
    },
    NUEVO_D: {
        "nombre": "Yerba Mate Suave Playadito 1 Kg.",
        "marca": "Playadito",
        "cantidad": 1,
        "unidad": "kg",
        "precio": 5150,
        "disponible": True,
        "producto": "12345",
        "rubro": "4/8",
    },
    FIDEOS_C: {
        "nombre": "Fideos tirabuzón Matarazzo 500 g.",
        "marca": "Matarazzo",
        "cantidad": 500,
        "unidad": "g",
        "precio": 1650,
        "disponible": True,
        "producto": "9003",
        "rubro": "2/22",
    },
    FIDEOS_D: {
        "nombre": "Fideos Tirabuzón Matarazzo 500 Gr.",
        "marca": "Matarazzo",
        "cantidad": 500,
        "unidad": "g",
        "precio": 1590,
        "disponible": True,
        "producto": "67890",
        "rubro": "4/9",
    },
    BANANA_C: {
        "nombre": "Banana selección x kg.",
        "marca": "",
        "cantidad": 1,
        "unidad": "kg",
        "paso": 0.5,
        "precio": 1999,
        "disponible": True,
        "producto": "719074",
        "rubro": "8/80",
    },
    IBU_F: {
        "nombre": "Actron Ibuprofeno 400 mg x 20 Cáps",
        "marca": "Actron",
        "cantidad": 20,
        "unidad": "u",
        "precio": 7340,
        "disponible": True,
        "producto": "25940",
        "rubro": "50/51",
        "promos": [
            {"etiqueta": "40% off", "minimo": 1, "factor": 0.6, "condicion": "con Tu Farmacity"},
        ],
    },
}
CORS = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": (
        "Authorization, Content-Type, If-None-Match, X-GitHub-Api-Version"
    ),
    "Access-Control-Allow-Methods": "GET, PUT, POST, DELETE, OPTIONS",
    "Access-Control-Expose-Headers": "ETag",
}
# En qué va una corrida cada vez que se le pregunta: (estado, pasos terminados).
PASOS = ("Consultar las tiendas", "Guardar precios.json", "Post Descargar el repositorio")
AVANCE = (
    ("queued", 0),
    ("in_progress", 0),
    ("in_progress", 1),
    ("in_progress", 2),
    ("completed", 3),
)


def ahora() -> str:
    """Fecha y hora actual, como la escribe el lector."""
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())


def sha_de_git(texto: str) -> str:
    """El identificador que le da git a un archivo con ese contenido."""
    crudo = texto.encode()
    return hashlib.sha1(b"blob %d\0" % len(crudo) + crudo, usedforsecurity=False).hexdigest()


class GitHubSimulado:
    """Repositorios en memoria con la misma API que usa la página."""

    def __init__(self, archivos: dict[str, dict] | None = None) -> None:
        self.archivos = copy.deepcopy(archivos or {})
        self.token = TOKEN  # El único que vale: con otro, responde 401.
        if not archivos:
            self.poner(ACCESO, {"usuarios": []})
        self.corridas: dict[int, dict] = {}
        self.listas_caidas = False  # Simula que GitHub no responde al leer las listas.
        self.lector_caido = False  # Simula que GitHub no acepta pedidos de precios.
        self.cortes = 0  # Cuántas veces falla preguntar en qué va una corrida.
        # Cómo puede quedar mal la instalación.
        self.datos_publicos = False
        self.sin_lector = False
        self.solo_lectura = False
        self.pedidos: list[str] = []
        self.guardados: list[dict] = []

    # --- Archivos ---------------------------------------------------------------

    def poner(self, ruta: str, contenido: object) -> str:
        """Guarda un archivo y devuelve su sha."""
        texto = json.dumps(contenido, ensure_ascii=False)
        self.archivos[ruta] = {"contenido": copy.deepcopy(contenido), "texto": texto}
        self.archivos[ruta]["sha"] = sha_de_git(texto)
        return self.archivos[ruta]["sha"]

    def usuarios(self) -> list[dict]:
        """Las personas de acceso.json."""
        return self.archivos[ACCESO]["contenido"]["usuarios"]

    def ruta_de(self, nombre: str) -> str:
        """Dónde está la lista de esa persona."""
        usuario = next(u for u in self.usuarios() if u["nombre"] == nombre)
        return f"{DATOS}/listas/{usuario['lista']}.json"

    def lista(self, nombre: str = "Matías") -> dict:
        """La lista guardada de esa persona (vacía si todavía no guardó nada)."""
        vacia = {"contenido": {"pestanias": [], "categorias": [], "productos": []}}
        return self.archivos.get(self.ruta_de(nombre), vacia)["contenido"]

    def producto(self, nombre: str, de: str = "Matías") -> dict:
        """Un producto, como está guardado."""
        return next(p for p in self.lista(de)["productos"] if p["nombre"] == nombre)

    def cambiar_producto(self, nombre: str, **cambios: object) -> None:
        """Cambia un producto de Matías desde «otro dispositivo»."""
        datos = copy.deepcopy(self.lista())
        next(p for p in datos["productos"] if p["nombre"] == nombre).update(cambios)
        self.poner(self.ruta_de("Matías"), datos)

    def cargar_lista_de_ejemplo(self, nombre: str = "Matías") -> None:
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

    def precios(self) -> dict[str, Any]:
        """Una copia de precios.json, para cambiarla y volver a ponerla."""
        vacio = {"contenido": {"version": 2, "links": {}}}
        return copy.deepcopy(self.archivos.get(PRECIOS, vacio)["contenido"])

    # --- El lector de precios -----------------------------------------------------

    def correr(self, link: str = "") -> None:
        """Lo que hace el lector: precios y, para Carrefour sin Día, el de Día."""
        precios = self.precios()
        listas = [a["contenido"] for r, a in self.archivos.items() if "/listas/" in r]
        productos = [p for d in listas for p in d["productos"]]
        pedidos = link.split()
        enlaces = pedidos or sorted({p[c] for p in productos for c in ("link", "dia") if p[c]})
        sin_dia = set(pedidos or [p["link"] for p in productos if p["link"] and not p["dia"]])
        enlaces += [e for c in sorted(sin_dia) if (e := EQUIVALENTES.get(c)) and e not in enlaces]
        momento = ahora()
        for enlace in enlaces:
            if enlace not in FICHAS:
                continue
            ficha = copy.deepcopy(FICHAS[enlace])
            if ficha.get("error"):
                ficha["ultimo_ok"] = "2026-11-28T12:00:00Z"
            if pedidos:
                ficha["consultado"] = momento
            if enlace in EQUIVALENTES and enlace in sin_dia:
                ficha["equivalente_dia"] = EQUIVALENTES[enlace]
                ficha["parecidos_dia"] = PARECIDOS.get(enlace, [])
            precios["links"][enlace] = ficha
        if not pedidos:
            precios["actualizado"] = momento
        self.poner(PRECIOS, precios)

    def _avanzar(self, numero: int) -> dict:
        """La corrida, un paso más adelante que la última vez que se preguntó."""
        corrida = self.corridas[numero]
        estado, terminados = AVANCE[min(corrida["consultas"], len(AVANCE) - 1)]
        if terminados == 2 and corrida["terminados"] < 2:
            self.correr(corrida["link"])  # Justo se guardó precios.json.
        corrida["consultas"] += 1
        corrida |= {"estado": estado, "terminados": terminados}
        return corrida

    # --- La API ---------------------------------------------------------------------

    def atender(self, route: Route) -> None:
        """Contesta un pedido a api.github.com."""
        pedido = route.request
        if pedido.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        ruta = urlsplit(pedido.url).path
        self.pedidos.append(f"{pedido.method} {ruta}")
        if pedido.headers.get("authorization") != f"Bearer {self.token}":
            return responder(route, 401, {"message": "Bad credentials"})
        if m := re.fullmatch(r"/repos/(\w+/[\w.-]+)/contents/(.+)", ruta):
            return self._archivo(route, f"{m[1]}/{unquote(m[2])}")
        if m := re.fullmatch(r"/repos/\w+/[\w.-]+/actions/(.+)", ruta):
            return self._actions(route, m[1])
        if m := re.fullmatch(r"/repos/(\w+)/([\w.-]+)", ruta):
            privado = m[2].endswith("datos") and not self.datos_publicos
            return responder(route, 200, {"default_branch": "main", "private": privado})
        raise AssertionError(f"Pedido no simulado: {pedido.method} {ruta}")

    def _archivo(self, route: Route, clave: str) -> None:
        pedido = route.request
        archivo = self.archivos.get(clave)
        if pedido.method == "GET":
            if self.listas_caidas and "/listas/" in clave:
                return responder(route, 503, {"message": "Service Unavailable"})
            if not archivo:
                return responder(route, 404, {"message": "Not Found"})
            etag = f'"{archivo["sha"]}"'
            # Playwright no puede contestar «no cambió» en Safari: se manda de nuevo.
            if pedido.headers.get("if-none-match") == etag and MOTOR != "webkit":
                return route.fulfill(status=304, headers=CORS)
            if "raw" in pedido.headers.get("accept", ""):
                tipo = "application/vnd.github.raw+json; charset=utf-8"
                encabezados = {**CORS, "ETag": etag, "Content-Type": tipo}
                return route.fulfill(status=200, body=archivo["texto"], headers=encabezados)
            contenido = base64.encodebytes(archivo["texto"].encode()).decode()
            cuerpo = {"encoding": "base64", "content": contenido, "sha": archivo["sha"]}
            return responder(route, 200, cuerpo, {"ETag": etag})
        if self.solo_lectura:
            mensaje = "Resource not accessible by personal access token"
            return responder(route, 403, {"message": mensaje})
        cuerpo = json.loads(pedido.post_data or "{}")
        if (archivo["sha"] if archivo else None) != cuerpo.get("sha"):
            return responder(route, 409 if archivo else 422, {"message": "sha does not match"})
        self.guardados.append({"archivo": clave, "mensaje": cuerpo["message"]})
        if pedido.method == "DELETE":
            del self.archivos[clave]
            return responder(route, 200, {"commit": {}})
        texto = base64.b64decode(cuerpo["content"]).decode()
        sha = sha_de_git(texto)
        self.archivos[clave] = {"contenido": json.loads(texto), "texto": texto, "sha": sha}
        return responder(route, 200, {"content": {"sha": sha}})

    def _actions(self, route: Route, ruta: str) -> None:
        if ruta == "workflows/precios.yml":
            if self.sin_lector:
                return responder(route, 404, {"message": "Not Found"})
            return responder(route, 200, {"id": 1, "path": ruta, "state": "active"})
        if ruta == "workflows/precios.yml/dispatches":
            if self.lector_caido:
                return responder(route, 503, {"message": "Service Unavailable"})
            numero = 1000 + len(self.corridas)
            pedido = json.loads(route.request.post_data or "{}")
            link = pedido["inputs"].get("link", "")
            self.corridas[numero] = {"link": link, "consultas": 0, "terminados": 0}
            return responder(route, 200, {"workflow_run_id": numero})
        if m := re.fullmatch(r"runs/(\d+)(/jobs)?", ruta):
            if self.cortes:
                self.cortes -= 1
                return route.abort()
            corrida = self._avanzar(int(m[1]))
            estado = corrida["estado"]
            conclusion = "success" if estado == "completed" else None
            trabajo = {"status": estado, "conclusion": conclusion}
            if not m[2]:
                return responder(route, 200, trabajo)
            pasos = [
                {"name": nombre, "status": "completed", "conclusion": "success"}
                if orden < corrida["terminados"]
                else {"name": nombre, "status": "queued", "conclusion": None}
                for orden, nombre in enumerate(PASOS)
            ]
            if estado == "in_progress" and corrida["terminados"] < len(PASOS):
                pasos[corrida["terminados"]]["status"] = "in_progress"
            trabajos = [] if estado == "queued" else [trabajo | {"steps": pasos}]
            return responder(route, 200, {"total_count": len(trabajos), "jobs": trabajos})
        raise AssertionError(f"Pedido no simulado: {route.request.method} actions/{ruta}")

    def acceso_publicado(self, route: Route) -> None:
        """acceso.json, como lo publica GitHub Pages."""
        texto = json.dumps(self.archivos[ACCESO]["contenido"])
        route.fulfill(status=200, body=texto, headers={"Content-Type": "application/json"})


def responder(route: Route, estado: int, cuerpo: object, extra: dict | None = None) -> None:
    """Contesta con JSON, como la API de GitHub."""
    encabezados = {**CORS, "Content-Type": "application/json", **(extra or {})}
    route.fulfill(status=estado, body=json.dumps(cuerpo), headers=encabezados)


class _Silencioso(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        pass


def servir(carpeta: Path, puerto: int = 0) -> tuple[http.server.ThreadingHTTPServer, str]:
    """Publica ``carpeta`` en esta compu; devuelve el servidor y su dirección."""
    if not (SITIO / "index.html").exists():
        sys.exit("Falta construir la página: npm run construir")
    manejador = functools.partial(_Silencioso, directory=str(carpeta))
    servidor = http.server.ThreadingHTTPServer(("127.0.0.1", puerto), manejador)
    threading.Thread(target=servidor.serve_forever, daemon=True).start()
    return servidor, f"http://127.0.0.1:{servidor.server_port}/"
