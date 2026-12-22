"""Genera los íconos de la app (``docs/iconos/``) a partir de ``docs/icono.svg``.

Uso, después de cambiar el dibujo::

    CHROME=/usr/bin/google-chrome uv run herramientas/iconos.py
"""

import os
from pathlib import Path

from playwright.sync_api import sync_playwright

DOCS = Path(__file__).resolve().parents[1] / "docs"
# nombre, lado en px, esquinas redondeadas, escala del dibujo (lo «recortable»
# lleva más margen: cada teléfono le da su forma).
ICONOS = [
    ("icono-180", 180, False, 0.9),
    ("icono-192", 192, True, 1.0),
    ("icono-512", 512, True, 1.0),
    ("icono-512-recortable", 512, False, 0.76),
]


def main() -> None:
    """Dibuja cada ícono en Chrome y lo guarda como PNG."""
    original = (DOCS / "icono.svg").read_text(encoding="utf-8")
    destino = DOCS / "iconos"
    destino.mkdir(exist_ok=True)
    with sync_playwright() as p:
        navegador = p.chromium.launch(executable_path=os.environ.get("CHROME") or None)
        page = navegador.new_page()
        for nombre, lado, redondeado, escala in ICONOS:
            margen = 20 * (1 - escala)
            # Se achican el resaltador y el carrito; la hoja ocupa todo.
            svg = original.replace(
                '<path d="M7.5',
                f'<g transform="translate({margen} {margen}) scale({escala})"><path d="M7.5',
            ).replace("</svg>", "</g></svg>")
            if not redondeado:
                svg = svg.replace(' rx="9"', "")
            page.set_viewport_size({"width": lado, "height": lado})
            page.set_content(f"<style>body{{margin:0}}svg{{display:block}}</style>{svg}")
            page.screenshot(path=destino / f"{nombre}.png", omit_background=True)
        navegador.close()


if __name__ == "__main__":
    main()
