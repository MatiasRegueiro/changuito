"""Mide cuánto tarda Changuito en un celular lento (el procesador, 4 veces más lento).

Uso, para comparar antes y después de un cambio::

    npm run construir
    CHROME=/usr/bin/google-chrome uv run tests/e2e/medir.py

Cada tiempo es la mediana de varias repeticiones, en milisegundos, desde el
toque hasta que la pantalla muestra el resultado. Menos de 100 se siente
instantáneo.
"""

import os
import statistics

from conftest import CELULAR, configurar, contexto_nuevo
from playwright.sync_api import Page, expect, sync_playwright
from simulacion import SITIO, GitHubSimulado, servir

REPETICIONES = 5
HACER_Y_MEDIR = """async (selector) => {
  const inicio = performance.now();
  document.querySelector(selector).click();
  await new Promise((listo) => requestAnimationFrame(() => setTimeout(listo)));
  return performance.now() - inicio;
}"""
BUSCAR_Y_MEDIR = """async (texto) => {
  const buscador = document.querySelector("#buscar");
  const inicio = performance.now();
  buscador.value = texto;
  buscador.dispatchEvent(new Event("input", { bubbles: true }));
  await new Promise((listo) => requestAnimationFrame(() => setTimeout(listo)));
  return performance.now() - inicio;
}"""
ACCIONES = {
    "marcar un producto": [".producto:not([hidden]) .tilde"],
    "filtrar lo que falta y volver": ['[data-filtro="faltan"]', '[data-filtro="todo"]'],
    "cambiar de pestaña y volver": [
        "#pestanias .pestania:last-child",
        "#pestanias .pestania:first-child",
    ],
    "colapsar y abrir una categoría": [".titulo-categoria", ".titulo-categoria"],
}


def medir_apertura(page: Page) -> float:
    """Desde que se pide la página hasta que se ve la lista."""
    page.reload(wait_until="commit")
    expect(page.locator(".producto").first).to_be_visible(timeout=30_000)
    return page.evaluate("() => performance.now()")


def main() -> None:
    """Imprime una tabla con los tiempos."""
    servidor, direccion = servir(SITIO)
    github = GitHubSimulado()
    with sync_playwright() as p:
        navegador = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        contexto = contexto_nuevo(navegador, github, service_workers="allow", **CELULAR)
        page = contexto.new_page()
        configurar(page, direccion)
        github.cargar_lista_de_ejemplo()  # 140 productos.
        github.correr()
        contexto.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": 4})
        tiempos = {"abrir": [medir_apertura(page) for _ in range(REPETICIONES)]}
        for nombre, selectores in ACCIONES.items():
            tiempos[nombre] = []
            for _ in range(REPETICIONES):
                for selector in selectores:
                    tiempos[nombre].append(page.evaluate(HACER_Y_MEDIR, selector))
                    page.wait_for_timeout(300)
        textos = ["leche", "", "a", ""]
        tiempos["buscar"] = [page.evaluate(BUSCAR_Y_MEDIR, texto) for texto in textos]
        navegador.close()
    servidor.shutdown()
    for nombre, valores in tiempos.items():
        print(f"{nombre:<34}{statistics.median(valores):>6.0f} ms")


if __name__ == "__main__":
    main()
