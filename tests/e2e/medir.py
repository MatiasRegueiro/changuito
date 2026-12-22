"""Mide cuánto tarda Changuito en un celular lento (el procesador, 4 veces más lento).

Uso, para comparar antes y después de un cambio::

    CHROME=/usr/bin/google-chrome uv run tests/e2e/medir.py
    SITIO=sitio CHROME=/usr/bin/google-chrome uv run tests/e2e/medir.py

Cada tiempo es la mediana de varias repeticiones, en milisegundos, desde el
toque hasta que la pantalla muestra el resultado. Menos de 100 se siente
instantáneo.
"""

import os
import statistics

import prueba_completa as e2e
from playwright.sync_api import Page, expect, sync_playwright

REPETICIONES = 5
CONTRASENIA = "mate con tostadas"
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


def preparar(page: Page, github: e2e.GitHubSimulado) -> None:
    """Configura Changuito con la lista de ejemplo (140 productos)."""
    page.goto(f"http://127.0.0.1:{e2e.PUERTO}/")
    page.fill("#conf-github", "matias")
    page.fill("#conf-token", e2e.TOKEN)
    page.fill("#conf-nombre-1", "Matías")
    page.fill("#conf-clave-1", CONTRASENIA)
    page.fill("#conf-repetir-1", CONTRASENIA)
    page.click("#form-configurar button[type=submit]")
    expect(page.locator("#pantalla-lista")).to_be_visible(timeout=20_000)
    github.cargar_lista_de_ejemplo("Matías")


def medir_apertura(page: Page) -> float:
    """Desde que se pide la página hasta que se ve la lista."""
    page.reload(wait_until="commit")
    expect(page.locator(".producto").first).to_be_visible(timeout=30_000)
    return page.evaluate("() => performance.now()")


def main() -> None:
    """Imprime una tabla con los tiempos."""
    e2e.servir()
    github = e2e.GitHubSimulado()
    with sync_playwright() as p:
        navegador = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        contexto, page = e2e.contexto_nuevo(
            navegador,
            github,
            [],
            viewport={"width": 390, "height": 844},
            device_scale_factor=2,
            is_mobile=True,
            has_touch=True,
            service_workers="allow",
        )
        preparar(page, github)
        contexto.new_cdp_session(page).send("Emulation.setCPUThrottlingRate", {"rate": 4})
        tiempos = {"abrir": [medir_apertura(page) for _ in range(REPETICIONES)]}
        page.wait_for_timeout(12_000)  # Que termine la actualización de precios.
        for nombre, selectores in ACCIONES.items():
            tiempos[nombre] = []
            for _ in range(REPETICIONES):
                for selector in selectores:
                    tiempos[nombre].append(page.evaluate(HACER_Y_MEDIR, selector))
                    page.wait_for_timeout(300)
        textos = ["leche", "", "a", ""]
        tiempos["buscar"] = [page.evaluate(BUSCAR_Y_MEDIR, texto) for texto in textos]
        navegador.close()
    for nombre, valores in tiempos.items():
        print(f"{nombre:<34}{statistics.median(valores):>6.0f} ms")


if __name__ == "__main__":
    main()
