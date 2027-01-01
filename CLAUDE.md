# Changuito: guía para trabajar en este proyecto

Lista de compras de Matías y de quien él sume, en `changuito.dev.ar`, con los precios de Carrefour, Día y Farmacity. La usan todos los días, desde la compu y el celular.
Este archivo es público: no puede tener productos de una lista real, medios de pago ni otros datos personales. Eso va en `changuito-datos`.

## Reglas que no se negocian

1. **Las listas son privadas** y solo van en `changuito-datos`. No se copian a este repositorio, a las pruebas, a los registros ni a una respuesta. Si hace falta mirarlas, se informan cantidades, no productos.
2. **Ningún token ni contraseña** en GitHub, en los registros ni en el chat. Los crea y los escribe Matías. La única excepción es el token cifrado de `docs/acceso.json`, que arma la página.
3. **Lo que escriben la página y el lector no se edita a mano**: `docs/acceso.json`, `listas/` y `precios.json`. La excepción es recuperar el acceso, como explica el `README.md`.
4. **Nada se presenta como listo sin probarlo.** Lo no probado se dice en la respuesta y en el README, en «Qué está probado y qué no».
5. **Se publica con la aprobación de Matías**, antes de cada publicación.
6. **Todo gratis, sin servidor propio ni servicios intermediarios.** Si algo se vuelve pago, se avisa antes de reemplazarlo.
7. **Todo en GitHub.** Matías no tiene que instalar ni guardar nada en la PC.
8. **Solo este proyecto.** Los otros repositorios, tokens y tareas de Matías no se tocan desde acá.

## Cómo trabajar con Matías

- Responder en español rioplatense, breve y concreto. Si algo no se puede, decirlo directo y proponer la alternativa más cercana.
- Si pregunta si algo es posible, una o dos líneas con qué se puede y después las limitaciones.
- Planificar antes de hacer. Preguntar lo que no se entienda, con una recomendación en cada pregunta. Lo que se pueda averiguar, averiguarlo.
- Hacer todo lo posible sin él, sobre todo en GitHub. Lo que solo puede hacer él va en pasos cortos, con valores concretos, y queda anotado en `PENDIENTES.md`, en «Para Matías».
- Ante una duda, investigar en la documentación oficial.
- Revisar cada archivo o captura que manda antes de contestar. Si se ve algo mal, ampliarla y reproducirlo antes de cambiar nada.
- Si pide algo para más adelante, anotarlo en `PENDIENTES.md`.
- No crear tareas programadas de Claude. Los precios se actualizan solos al abrir la página.
- Mejorar antes que agregar: soluciones más simples y confiables, no más líneas. Sacar lo roto, repetido o sin uso.

## Cada versión, paso a paso

1. Traer lo último de los dos repositorios: la página y el lector guardan cambios solos. Leer `PENDIENTES.md` y revisar los issues y pedidos abiertos.
2. Trabajar en una rama `version-X.Y.Z`. Una versión por vez.
3. Si es un error, escribir primero la prueba que falla. Después arreglar, probar todo (ver «Pruebas»), sacar las capturas y mirarlas.
4. Actualizar `CHANGELOG.md` con Agregado, Mejorado, Corregido y Quitado, contado como lo nota quien la usa. Si cambia lo que está probado, una función o una limitación, también el `README.md`.
5. Subir el número en `package.json` y `pyproject.toml`, con `npm install --package-lock-only --ignore-scripts` y `uv lock`.
6. Abrir el pedido a `main` y esperar que pase en Chrome, Firefox y Safari. En Firefox y Safari aparecen fallas que en Chrome no se ven.
7. Mostrarle capturas con datos inventados, contar qué cambia y pedir la aprobación.
8. Con el sí, unir a `main`: eso publica. Comprobar que el código de `https://changuito.dev.ar/sw.js` (`changuito-<código>`) sea el de `data-version` en `sitio/index.html`. Un cambio que no toca `docs/`, `herramientas/` ni `package-lock.json` no publica.
9. Sacar de `PENDIENTES.md` lo resuelto y avisarle para que pruebe. Tiene que aceptar la versión nueva o volver a abrir la página.

Los cambios del lector de precios siguen los mismos pasos en `changuito-datos`. Ahí, unir a `main` ya los deja en uso.

## Dónde va cada cosa

| Lugar | Qué tiene |
|---|---|
| `changuito` (público) | la página (`docs/`), `herramientas/`, `tests/`, `README.md`, `CHANGELOG.md` y este archivo |
| `changuito-datos` (privado) | las listas, los precios, el lector (`changuito_precios/`) y `PENDIENTES.md` |
| `CLAUDE.md` | reglas que valen siempre |
| `PENDIENTES.md` | pedidos para más adelante, decisiones y lo que tiene que hacer Matías |
| `README.md`, en cada repositorio | instalación, uso, seguridad y cómo está armado |

| Archivo | Quién lo escribe |
|---|---|
| `docs/acceso.json` | la página, al cambiar personas, contraseñas o el token |
| `listas/l-<código>.json` | la página, una por persona |
| `precios.json` | el lector, cuando lo pide la página |

`sitio/` es lo que se arma para publicar. No se sube.

## Cuidados con los datos

**Listas**
- Todo cambio pasa por una operación de `modelo.js`: no modifica lo que recibe y se vuelve a validar antes de guardar. Así se combinan los cambios de dos dispositivos sin pisar nada.
- Lo que elimina o desmarca muchas cosas a la vez se confirma antes y se puede deshacer.
- Sin Internet se sigue usando: los cambios quedan en el dispositivo y se guardan al volver.
- Un cambio de formato tiene que leer las listas que ya existen.

**Precios**
- Se actualizan solos la primera vez en el día que alguien abre Changuito o vuelve a él. Nunca a la medianoche, con la página abierta y sin nadie mirándola.
- Si una consulta falla, se muestra el último precio con su fecha y el motivo. Nunca un cero ni un valor inventado.
- Una promo cuenta solo si vale hoy y si la persona tiene esa tarjeta o programa.
- Al comparar envases distintos, el precio va por kilo o por litro. Lo que se vende por kilo usa el paso que informa la tienda.
- El mismo producto en Día se busca por código de barras exacto. Los que empiezan con 2 no sirven: los inventa cada tienda. Un parecido nunca se carga solo.
- Los descuentos de bancos y billeteras no se cuentan. Están postergados, con el detalle en `PENDIENTES.md`.
- Para probar el lector con las tiendas, un solo link. La lectura completa deja los precios como actualizados hoy y la página ya no los vuelve a pedir.
- Si cambia el formato de `precios.json`, primero se publica la página, que tiene que entender los dos, y después el lector. `precios-de-ejemplo.json` es igual en los dos repositorios.

## Interfaz

Una lista de papel: hoja cuadriculada, tinta de birome, resaltador amarillo para lo que falta y lapicera roja para lo urgente. De noche, la misma hoja con la luz apagada. Limpia, clara, ordenada y rápida. Vale igual en la compu y en el celular.

**Textos**
- Español rioplatense, de vos. Frases cortas. Pocos dos puntos y guiones largos.
- Sin comentarios innecesarios. Un aviso aparece solo si hay algo que hacer o saber.
- Un error dice qué pasó y cómo seguir, sin palabras técnicas ni en inglés.
- Cuatro tamaños de letra, en `base.css`: 13, 16, 20 y 28 px. Kalam solo en títulos y pestañas; lo demás, Atkinson Hyperlegible.

**Distribución**
- **Nada se mueve solo**: ni al actualizar precios, ni al abrir una sección, ni al filtrar. Lugar reservado y columnas de ancho fijo.
- Nada se superpone ni se corta, desde 320 px de ancho y con los textos más largos posibles.
- Precios alineados entre sí y con el nombre del producto.
- En el celular, lo que se usa poco va en **Más**. Todo lo que se toca mide al menos 44 px.
- Al señalar un producto, queda a la vista: no lo tapan el encabezado, un aviso ni el botón flotante.

**Movimiento y contraste**
- Animaciones de 120 a 200 ms, solo como respuesta a una acción. Más largo, únicamente el resaltado de lo que recién cambió. Ninguna si el dispositivo pide menos movimiento.
- Modo claro y oscuro con las mismas funciones. axe-core revisa contraste, nombres y regiones en cada pantalla.
- Se puede usar con el teclado. Lo que se arrastra a otra categoría también se cambia al editar el producto.
- Evitar atajos de CSS que cada navegador o placa de video resuelve distinto. Ya hubo que sacar `content-visibility` y una máscara con `conic-gradient`.

## Código

- **Página:** HTML, CSS y JavaScript modernos, sin framework. La lógica va en `docs/js/` y la pantalla en `docs/js/ui/`. Prohibido `innerHTML`: se arma con `crear()`, de `dom.js`.
- **Seguridad:** política de contenido estricta. La página se conecta solo con GitHub y valida todo lo que recibe. El lector consulta solo las tres tiendas y arma él mismo cada dirección.
- **Dependencias:** las mínimas, con versión fija y servidas desde el propio sitio. La página usa una sola, hash-wasm. El lector, solo la biblioteca estándar.
- **Python:** siempre con `uv`, nunca `pip`. PEP 8, docstrings PEP 257, tipos en todo, `ruff` y `ty`.
- **Nombres y comentarios** en español. Los comentarios dicen por qué, no qué.
- **Licencias:** respetarlas, listarlas en `README.md` y publicarlas con la página.
- **GitHub Actions:** acciones fijadas por hash y permisos mínimos.

## Pruebas

La instalación está en `README.md`. GitHub Actions corre lo mismo en los tres navegadores.

```sh
npm run lint && npm test                      # estilo y lógica
uv run ruff check . && uv run ruff format --check . && uv run ty check
npm run construir && uv run pytest -n auto    # uso completo (MOTOR=chromium, firefox o webkit)
CAPTURAS=/tmp/capturas uv run pytest -n auto  # igual, y deja ahí las capturas
uv run tests/e2e/medir.py                     # cuánto tarda en un celular lento
uv run zizmor --no-online-audits .github      # seguridad de los flujos
uv run pytest --cov && uv run pip-audit       # en changuito-datos: el lector (también ruff y ty)
```

- Cada error que se encuentra lleva una prueba que falle sin el arreglo.
- Datos inventados (`tests/e2e/lista-de-ejemplo.json`). Un token de prueba se arma por partes, para que GitHub no lo confunda con uno real.
- El resultado no puede depender del día en que se corre: fechas fijas, y con el año a la vista.
- GitHub y las tiendas son simulados: las pruebas no piden nada a los de verdad.
- En cada cambio visual: capturas en claro y oscuro, en la compu (820 a 1920 px) y en el celular (320 a 412 px), y mirarlas.
- Antes de publicar: correr todas las escenas, no solo las de lo que cambió.
- Un cambio que puede afectar la velocidad se mide antes y después.
- Borrar lo temporal al terminar: `sitio/`, las capturas y lo que se haya creado para probar.

**Desde la nube**
- La consola no llega al sitio ni a las tiendas. El sitio se comprueba leyéndolo como página web, con algo distinto al final de la dirección (`sw.js?v=…`) para no recibir una copia vieja.
- Firefox y Safari se prueban en GitHub Actions. En la consola, solo Chrome: `CHROME=/usr/bin/google-chrome`.
- No se puede probar en un iPhone, una Mac ni un Android de verdad. Decirlo cuando importe.

## Revisión completa, cuando la pida

1. Leer cada archivo de los dos repositorios y anotar errores, erratas, código repetido y lo que sobre.
2. Revisar tiempos de carga y guardado, interfaz, pruebas, Diagnóstico y seguridad.
3. Armar el plan con todo lo anotado y pedir la aprobación antes de cambiar nada.
