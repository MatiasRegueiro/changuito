# Changuito

La lista de compras, en **https://changuito.dev.ar**: se abre desde cualquier
compu o celular, también sin Internet. Cada persona tiene su propia lista,
separada en pestañas por comercio (Carrefour, Farmacity, la verdulería...), con
los precios de Carrefour, Día y Farmacity y sus promociones. Solo pueden entrar
las personas que tienen usuario y contraseña.

## Cómo funciona

```
changuito.dev.ar ──(CNAME)──► GitHub Pages: la página (repositorio público «changuito»)
                                   │ lee y guarda con el token de GitHub
                                   ▼
                     repositorio privado «changuito-datos»
                       ├─ listas/       una lista por persona (las escribe la página)
                       ├─ precios.json  los precios (los escribe el lector)
                       └─ lector de precios (GitHub Actions): consulta Carrefour,
                          Día y Farmacity una vez por día, cuando abrís
                          Changuito, o al tocar «Actualizar precios»
```

- **Sin servidor propio y gratis**: GitHub guarda la página y los datos, y
  corre el lector de precios.
- **Las listas son privadas**: están en un repositorio privado. La página es
  pública, pero sin usuario y contraseña no puede leer ni cambiar nada.
- **Usuario y contraseña**: el token de GitHub se publica *cifrado* en
  `docs/acceso.json`, por separado para cada persona; cada una lo abre con su
  contraseña (ver [Seguridad](#seguridad)).

## Instalación (una sola vez)

Tarda unos 20 minutos. Necesitás tu cuenta de GitHub y el panel de dev.ar.
En los pasos, `TU-USUARIO` es tu nombre de usuario de GitHub.

### 1. Crear los dos repositorios

En GitHub, arriba a la derecha: **+** → **New repository**.

| | Primero | Después |
|---|---|---|
| Repository name | `changuito` | `changuito-datos` |
| Visibilidad | **Public** | **Private** |
| Add README / .gitignore / license | no | no |

Tocá **Create repository** en cada uno.

> El de la página tiene que ser público porque GitHub Pages gratis solo
> publica repositorios públicos. La lista va en el privado.

### 2. Subir los archivos

Con [git](https://git-scm.com), en la carpeta de cada repositorio (`changuito` y
`changuito-datos`):

```
git init --initial-branch main
git add .
git commit -m "Changuito"
git remote add origin https://github.com/TU-USUARIO/NOMBRE-DEL-REPOSITORIO.git
git push -u origin main
```

Para comprobarlo: los dos tienen que tener la carpeta `.github`; `changuito`,
además, `docs`; y `changuito-datos`, `changuito_precios`. (La carpeta `listas`
aparece sola cuando se guarda la primera lista.)

### 3. Crear el token

1. Foto de perfil (arriba a la derecha) → **Settings** → abajo a la izquierda
   **Developer settings** → **Personal access tokens** → **Fine-grained
   tokens** → **Generate new token**.
2. Completá:
   - **Token name**: `Changuito`
   - **Expiration**: `No expiration` (si no aparece, elegí la fecha más
     lejana y anotala: ese día hay que repetir este paso).
   - **Repository access**: **Only select repositories** → elegí
     `changuito` y `changuito-datos`.
   - **Permissions** → **Repository permissions**:
     - **Actions**: `Read and write`
     - **Contents**: `Read and write`
     - **Metadata**: `Read-only` (se marca solo)
3. **Generate token** y copiá el token (empieza con `github_pat_`). GitHub no
   lo vuelve a mostrar: tenelo a mano para el paso 6 y no lo compartas.

### 4. Publicar la página

En el repositorio `changuito`: **Settings** → **Pages**.

1. **Source**: `GitHub Actions`.
2. **Custom domain**: `changuito.dev.ar` → **Save**.
3. En la pestaña **Actions** del repositorio → **Publicar** → **Run workflow**.
   Desde ahí se publica sola con cada cambio.

### 5. Apuntar changuito.dev.ar a GitHub

1. Entrá a https://home.dev.ar/dashboard (**Ir a mi panel**).
2. Si tu subdominio tiene una «Redirección (heredada)», borrala primero.
3. Como valor del subdominio poné `TU-USUARIO.github.io` (sin `https://` ni
   barras; en este caso, `matiasregueiro.github.io`). El panel crea el
   registro CNAME solo.
4. Esperá a que propague: suele tardar minutos (dev.ar avisa que puede llegar
   a 48 horas).
5. Volvé a **Settings → Pages** en `changuito`: cuando GitHub diga que el DNS
   está bien, marcá **Enforce HTTPS** (el certificado lo pone GitHub; puede
   tardar un rato en habilitarse).

### 6. Configuración inicial

Abrí https://changuito.dev.ar. Como todavía no hay personas cargadas, aparece
**Configurar Changuito**:

- **Tu usuario de GitHub**: `TU-USUARIO`
- **Token**: el del paso 3
- **Tu nombre** y **contraseña**; y si querés, los de tu hermana (también se
  puede sumar después desde **Ajustes → Personas**).

Cada persona tiene su propia lista, que empieza con dos pestañas: Carrefour y
Farmacity. La primera persona queda como **administradora**: es la única que
ve, en **Ajustes**, la lista de personas (para sumarlas, eliminarlas o
ponerles una contraseña nueva) y el cambio de token, y la única que puede ver
y editar las listas de las demás. Las demás pueden cambiar su contraseña y el
orden de su lista.

Las contraseñas tienen que tener al menos 10 caracteres: lo más fácil es una
frase de tres o cuatro palabras que solo esa persona conozca. Tocá **Guardar y
entrar** y listo.

### 7. Primera actualización de precios

1. Editá un producto (lápiz al pasar el mouse) y pegá el link de la tienda
   de su pestaña (**Link de Carrefour** o **Link de Farmacity**): la
   dirección de la página del producto, que termina en `/p`.
2. Tocá **Actualizar precios** (arriba a la derecha): tarda unos 15 segundos.
   Desde el día siguiente se actualizan solos la primera vez que abrís Changuito.

### 8. En el celular, como una app

Abrí https://changuito.dev.ar y, en el menú del navegador, elegí **Agregar a la
pantalla de inicio** (en iPhone, con el botón Compartir de Safari).

### 9. Proteger los repositorios (recomendado)

En `changuito`: **Settings** → **Rules** → **Rulesets** → **New ruleset** →
**New branch ruleset**. Nombre `Proteger main`; **Enforcement status**: `Active`;
**Target branches** → **Add target** → **Include default branch**; marcá
**Restrict deletions** y **Block force pushes** → **Create**. Así nadie puede
borrar la rama ni reescribir el historial.

En los dos: **Settings** → **Advanced Security** → activá **Dependabot alerts**.

## Uso

- **Pestañas**: cada comercio tiene su pestaña, con sus categorías y
  productos; el número amarillo es cuántos productos faltan ahí. **+ Pestaña**
  agrega otra (por ejemplo «Verdulería») y ahí elegís de qué tienda online se
  leen los precios: Carrefour, Día, Farmacity o ninguna (no se puede cambiar
  después). En **Más acciones** se renombra o se elimina la pestaña que estás
  viendo (para eliminarla tiene que estar vacía). En el celular, **Agregar
  pestaña** también está en **Más**.
- **Marcar lo que falta**: tocá el producto (queda resaltado). El **!** lo
  marca como urgente. Al lado del nombre de cada categoría se lee cuánto falta,
  por ejemplo «Faltan 3» y «1 urgente».
- **Más acciones** (al lado de los filtros; en el celular, **Más**): lo que se
  usa de vez en cuando, para la pestaña que estás viendo.
  - **Desmarcar todo / Desmarcar urgentes** (aparecen cuando hay algo marcado
    o urgente): desmarcan del todo los productos de la pestaña (o solo los
    urgentes); piden confirmación y, si te arrepentís, tocá **Deshacer**.
  - **Colapsar todo / Expandir todo**: cierra o abre todas las categorías.
  - **Categorías de…**: agregarlas, renombrarlas o eliminarlas.
  - **Renombrar o eliminar** la pestaña.
  - **Buscar productos en Día** y **Revisar parecidos en Día** (solo en
    Carrefour): ver más abajo.
- **Carrito**: el botón de arriba a la derecha muestra cuánto suman los
  productos marcados de la pestaña. Al tocarlo, ves cada uno con su cantidad
  (con − y +), su precio y la promo que se le aplica (3x2, 2do al 50%...); si
  te falta poco para una promo, te avisa («Llevando 1 más: 3x2»). Lo que se
  vende por kilo va en kilos, de a lo que vende la tienda (por ejemplo, de a
  0,5 kg). Arriba elegís si suma **Todos los marcados** o **Solo urgentes**, y
  abajo, si cuenta las promos de tus tarjetas y programas. Los que no tienen
  precio quedan al final, plegados. Las cantidades se recuerdan en ese
  dispositivo hasta que desmarcás el producto.
- **Mis tarjetas y programas** (en **Ajustes**): marcá los que tenés (Tarjeta
  Carrefour, Mi Carrefour, Tu Farmacity, ClubDía) y Changuito tiene en cuenta
  solo esas promos en los precios y en el carrito. Es de cada lista: se ve igual
  en todos los dispositivos.
- **Mover de categoría o de pestaña**: arrastrá el producto (de la
  agarradera ⋮⋮ que aparece a la izquierda) hasta otra categoría, o hasta otra
  pestaña: ahí va a la categoría del mismo nombre (si no existe, se crea) y se
  le quita el link de la otra tienda. Si te equivocás, tocá **Deshacer** en el
  aviso de abajo. En el celular: mantené apretado el nombre del producto
  (medio segundo, hasta que vibra y aparece su nombre al lado del dedo) y
  arrastralo; cerca del borde de abajo o de arriba la lista se desliza sola.
- **Pasar una categoría entera a otra pestaña**: arrastrala de su título
  (también aparece la agarradera ⋮⋮) hasta la pestaña. Se lleva todos sus
  productos; si allá ya hay una categoría con ese nombre, se juntan.
- **Orden**: en **Ajustes** (el botón con tu nombre, arriba) elegís si
  categorías y productos se mantienen en orden alfabético (se ordenan solos) o
  en orden libre: los acomodás arrastrándolos, y una raya azul muestra dónde
  van a quedar. Se guarda en la lista: se ve igual en todos los dispositivos.
- **Agregar un producto**: pegá el link de la tienda de la pestaña. En unos 10
  segundos se completan el nombre, la marca, el tamaño y el precio; si es de
  Carrefour, también el link de Día; y la categoría, si ya tenés productos
  parecidos. (Si escribís el link a mano, tocá **Traer datos**.) En **Categoría**
  también podés crear una nueva. En el celular, **Agregar producto** es el botón
  azul de abajo a la derecha.
- **Buscar en Día**: para los productos de Carrefour, Changuito busca en Día
  el mismo producto (con el mismo código de barras, así no se confunde de
  marca ni de tamaño). Lo hace solo al actualizar los precios, para los que no
  tienen link de Día, y avisa cuántos encontró (con **Deshacer**). También se
  puede pedir con **Buscar en Día** en un producto. Un link de Día que quitás no
  vuelve a cargarse solo.
- **Parecidos en Día**: si Día no tiene el mismo código de barras, busca
  productos de la misma marca con un tamaño y un nombre parecidos, y te los
  muestra para que elijas **Usar este** o **No es el mismo**. Nunca se cargan
  solos.
- **Precios**: al lado de cada producto con link se ve solo el precio (es un
  link a la página del producto en la tienda). Si tiene rebaja o promociones
  aparece un ícono de etiqueta: pasá el mouse por el precio (o tocá el ícono)
  para ver la más conveniente, por ejemplo «3x2: llevando 3, $ 1.987 c/u». Una
  promo con tarjeta o programa se muestra solo si conviene más, y las que son de
  un día («solo los martes») o hasta una fecha, solo cuando valen. Los precios que
  cambiaron se resaltan un momento. Si uno no se pudo actualizar, tiene un ícono
  rojo; y si pasaron más de tres días, se ve en gris y con su fecha.
- **Actualizar precios**: se hace solo la primera vez que abrís Changuito en el
  día, y cuando toques el botón (que cuenta en qué va). Debajo del botón aparece
  un aviso solo si los precios tienen más de un día o alguno no se pudo
  actualizar: al tocar el ícono rojo ves cuáles, y tocando uno vas hasta él.
- **Precios con descuento**: muestra el precio por unidad con la promo más
  conveniente (por cantidad, con tarjeta o con el programa de la tienda) y,
  debajo, cuál es, por ejemplo «3x2» o «15% Tarjeta Carrefour».
- **Comparar con Día** (solo en la pestaña de Carrefour): muestra la columna
  de Día y encierra en un círculo el más barato. Si los envases son distintos,
  compara y muestra el precio por kilo o por litro. Con **Precios con
  descuento** activado, compara los precios con descuento; si no, el de una
  unidad sin promos. En el celular y en las tabletas, este
  interruptor y el de precios con descuento están en **Más**.
- **La lista de otra persona** (solo quien administra): arriba aparece
  **Lista de**; elegí a la persona para ver y editar su lista. Mientras no
  sea la tuya, el selector queda resaltado en amarillo.
- **Tema**: en **Ajustes**, claro, oscuro o como el dispositivo.
- **Buscar** (tecla `/`): busca en la pestaña que estás viendo, por nombre, marca o
  tamaño, en cualquier orden («leche 1 l»). Si no está ahí, te dice en qué
  pestaña hay.

Los cambios se guardan solos en unos segundos y se ven en otro dispositivo al
volver a Changuito. Si dos cambian la misma lista a la vez, se combinan: no se
pisa nada. Sin Internet podés seguir usando la lista: los cambios quedan en el
dispositivo y se guardan cuando vuelve la conexión, aunque hayas cerrado la
página.

Las versiones nuevas de la página se bajan solas y se usan la próxima vez que la
abrís; si la tenés abierta, aparece un aviso con **Actualizar**.

## Qué está probado y qué no

Con cada cambio, GitHub recorre la página como lo haría una persona (91 escenas) en
Chrome, en Firefox y en WebKit, el motor de Safari; y corre las pruebas unitarias de la
lógica. El resultado de la última vez está en la pestaña **Actions** → **Pruebas**, y lo
que cambió en cada versión, en [CHANGELOG.md](CHANGELOG.md).

| Qué | Chrome | Firefox | Safari |
|---|---|---|---|
| Configuración inicial, entrar, salir, contraseñas, personas y token | sí | sí | sí |
| Marcar, urgentes, filtros, buscar, categorías, pestañas y deshacer | sí | sí | sí |
| Arrastrar con el mouse y orden libre | sí | sí | sí |
| Arrastrar con el dedo | sí | en parte (1) | en parte (1) |
| Agregar y editar productos, traer datos, Buscar en Día y parecidos | sí | sí | sí |
| Precios: actualizar, comparar, descuentos, detalle y errores | sí | sí | sí |
| Carrito, promos, tarjetas y lo que se vende por kilo | sí | sí | sí |
| Cambios desde otro dispositivo | sí | sí | sí |
| Sin conexión: seguir usándola, guardar después y abrirla | sí | sí | sí |
| Sin conexión, sin haberla abierto antes ahí | sí | sí | no (2) |
| Versión nueva, tema, diagnóstico, teclado y accesibilidad | sí | sí | sí |

1. La página recibe los movimientos del dedo, pero no los hace el navegador: no se
   prueba cómo decide él entre desplazar y arrastrar.
2. La herramienta de pruebas no puede simular que vuelve la conexión en ese caso.

En esas pruebas, GitHub y las tiendas son simulados, y el celular es un navegador de
compu con pantalla chica y dedo. **No está probado** en un iPhone, una Mac ni un celular
Android de verdad, más allá del uso de todos los días. El lector de precios se prueba con
respuestas guardadas de las tiendas; con las tiendas de verdad, cada vez que se usa.

### Limitaciones conocidas

- **Precios**: son los de la tienda online, no los de una sucursal. No se cuentan los
  descuentos de los bancos ni de las billeteras. Si una tienda cambia su página, sus
  precios dejan de actualizarse hasta adaptar el lector.
- **Navegadores**: se prueba en las versiones actuales y usa funciones que aparecieron
  hasta mediados de 2024 (Chrome 120, Firefox 129 y Safari 17.5): en uno más viejo puede
  verse mal o no andar.
- **iPhone y iPad**: Safari borra lo que guardan las páginas que no se abren por una
  semana, y hay que volver a entrar (la lista no se pierde: está en GitHub). No pasa si
  la agregás a la pantalla de inicio (paso 8).
- **Cantidades del carrito y tema**: son de cada dispositivo; no viajan con la lista.
- **Un solo token para todos**: ver «Listas de cada persona», en [Seguridad](#seguridad).
- **Sin conexión** no se pueden actualizar precios ni traer datos de un producto.

## Si algo falla

- **«GitHub rechazó el token»**: venció o lo borraron. Quien administra crea
  otro (paso 3) y lo carga en **Ajustes → Token de GitHub** con su contraseña.
  Las contraseñas de todos siguen igual.
- **Algo anda raro y no sabés qué**: en **Ajustes → Diagnóstico** tocá **Copiar
  informe** y mandáselo a quien te ayude. Dice qué hizo Changuito desde que lo
  abriste, cuánto tardó y qué falló; no incluye contraseñas, el token ni los
  nombres de los productos.
- **Un precio tiene un ícono rojo**: la última consulta falló y se muestra el
  último precio conocido. El motivo está en el ícono rojo de debajo de
  **Actualizar precios**. Si la tienda cambió el link, se corrige solo.
- **«El lector de precios terminó con un error»**: en `changuito-datos` →
  **Actions**, la última corrida dice qué falló.
- **«Este navegador no pudo comprobar la contraseña»**: comprobarla usa 64 MB de
  memoria. Cerrá otras pestañas y probá de nuevo; si sigue igual, actualizá el
  navegador o usá otro.
- **Alguien se olvidó la contraseña**: quien administra entra a **Ajustes →
  Personas → Alguien se olvidó la contraseña**. Su lista no cambia.
- **Se la olvidó quien administra**:
  - Si hay otra persona: en GitHub, editá `docs/acceso.json` del repositorio
    `changuito`, borrá `"admin": true,` de tu usuario y escribilo en el de esa
    persona. Ella entra, te pone una contraseña nueva (punto anterior) y
    después devolvés el `"admin": true,` a tu usuario.
  - Si no hay nadie más: en ese archivo copiá el valor de `"lista"` de tu
    usuario (algo como `l-k3j9x0a1qz`) y dejá el archivo así, con tu valor:
    `{"usuarios": [], "lista": "l-k3j9x0a1qz"}`. Después
    repetí el paso 6 con un token nuevo: tu lista se conserva.
- **Eliminar a alguien**: **Ajustes → Personas → Eliminar** (solo quien
  administra, con su contraseña). Se elimina también su lista (queda en el
  historial de `changuito-datos` por si hiciera falta recuperarla). Si esa persona tenía
  Changuito abierto, se le cierra la sesión la próxima vez que lo abra. Como
  todos usan el mismo token, para cortarle el acceso del todo creá un token
  nuevo, cargalo en **Ajustes → Token de GitHub** y borrá el viejo en GitHub.

## Seguridad

- **Datos privados y permisos mínimos**: las listas están en un repositorio
  privado; el token solo tiene acceso a los dos repositorios de Changuito y
  solo los permisos necesarios.
- **Contraseñas**: no se guardan en ningún lado. Cada persona tiene un par de
  claves: la contraseña abre la privada (Argon2id con 64 MiB y 3 vueltas, y
  AES-GCM) y el token se cifra con la pública (ECDH P-256, HKDF y AES-GCM). Así,
  al reemplazar el token nadie cambia su contraseña, y quien ya no está no puede
  leer el nuevo aunque conserve una copia vieja de `acceso.json`.
- **Listas de cada persona**: la página le muestra a cada una solo la suya,
  pero todas usan el mismo token de GitHub: alguien que sepa usar la API de
  GitHub podría leer las listas de las demás. Separarlas del todo requeriría
  un repositorio de datos y un token por persona.
- **Sesión**: mientras está abierta, el token queda guardado en ese navegador,
  cifrado con una clave que el navegador no deja leer ni copiar. También quedan
  una copia de la lista y de los precios (para abrir al instante y sin Internet)
  y las cantidades del carrito. **Ajustes → Salir** borra todo eso; en una compu
  compartida, salí siempre. Se cierra sola a los 90 días sin usarla.
- **Contra código inyectado (XSS)**: la página tiene una política de
  seguridad de contenido estricta (solo ejecuta su propio código y solo se
  conecta con GitHub), nunca inserta HTML (todo se escribe como texto; ESLint
  prohíbe `innerHTML` y parecidos, y el navegador lo impide con «Trusted
  Types») y los links a las tiendas se abren sin darles acceso a la página
  (`noopener noreferrer`).
- **Contra el «clickjacking»**: no se puede mostrar dentro de otra página.
- **Solo los archivos de Changuito**: la página solo lee y escribe una lista
  cerrada de archivos; las listas se nombran con códigos que genera la app,
  nunca con texto escrito por alguien.
- **Datos validados**: todo lo que llega de GitHub o de las tiendas se valida
  antes de usarlo (solo campos conocidos, con límites de tamaño y cantidad), y
  cada cambio se vuelve a validar antes de guardarlo.
- **Links**: solo se aceptan páginas de producto de Carrefour, Día y
  Farmacity. El lector de precios los vuelve a validar, arma él mismo la
  dirección que consulta y no sigue redirecciones a otros sitios (ver el
  README de `changuito-datos`).
- **Dependencias**: la página usa una sola biblioteca,
  [hash-wasm](https://github.com/Daninet/hash-wasm), para Argon2id (los
  navegadores no lo traen), aislada en un trabajador que no ve el resto de la
  página; el lector usa solo la biblioteca estándar de Python. Todas las versiones
  están fijadas y se revisan con `npm audit` y `pip-audit`. GitHub revisa el
  código con CodeQL y rechaza los cambios que incluyan un token por error.

## Para desarrollar

El código está en `docs/`. `npm run construir` arma en `sitio/` lo que se
publica: un solo archivo de JavaScript y uno de CSS, achicados; `argon2.js`, que
comprueba las contraseñas; y `sw.js`, que guarda la página en el dispositivo.

```
npm ci --ignore-scripts   # herramientas (Node 24)
npm test                  # pruebas unitarias
npm run lint              # ESLint
npm run construir         # arma sitio/
```

Para verla, serví esa carpeta (`python -m http.server --directory sitio`) y abrí
http://localhost:8000.

| Carpeta | Qué tiene |
|---|---|
| `docs/js/` | La lógica: lista (`modelo.js`, `acciones.js`), guardado (`almacen.js`, `github.js`, `conexion.js`), precios, cifrado y sesión |
| `docs/js/ui/` | La pantalla: la lista, los diálogos y las animaciones |
| `docs/css/` | Los estilos, un archivo por parte de la pantalla (se publican juntos) |
| `herramientas/` | Lo que arma la página (`construir.mjs`, `sw.js`) y dibuja los íconos |
| `tests/` | Pruebas unitarias y, en `e2e/`, las de punta a punta |

Pruebas de punta a punta (con GitHub y el lector simulados, en la compu y en un
celular), con [uv](https://docs.astral.sh/uv/), que instala
Python y Playwright con las versiones exactas de `uv.lock`:

```
uv run playwright install chromium   # solo la primera vez
npm run construir                    # prueba la página construida
uv run pytest -n auto                # todas, varias a la vez
uv run pytest -k carrito             # solo las del carrito
MOTOR=webkit uv run pytest -n auto   # en Safari (o firefox); antes, instalarlo como chromium
uv run tests/e2e/medir.py            # cuánto tarda en un celular lento
```

Usan una lista inventada (`tests/e2e/lista-de-ejemplo.json`) y dejan capturas
de pantalla en una carpeta temporal (o en `$CAPTURAS`).

En GitHub, el flujo **Pruebas** corre todo esto con cada cambio de código, en los tres
navegadores (si algo falla, guarda las capturas), **Seguridad** lo revisa con CodeQL
y **Publicar** arma la página y la publica. Dependabot propone las versiones
nuevas de las herramientas una vez por mes.

Para ver qué pasa por adentro: **Ajustes → Diagnóstico** tiene un informe de lo que
hizo la página (pedidos a GitHub, tiempos, errores) sin datos privados, y el **modo
detallado** (que también se prende abriendo la página con `#depurar` al final de la
dirección) escribe todo en la consola del navegador. Mientras está prendido, se ve un
cartelito amarillo abajo a la izquierda.

Las pruebas del lector de precios están en el repositorio `changuito-datos`.

Fuentes: Atkinson Hyperlegible Next y Kalam (SIL OFL, en `docs/fuentes/LICENCIAS`).
Argon2id: hash-wasm (MIT). Las licencias se publican con la página, en `LICENCIAS/`. Las
herramientas para desarrollar (esbuild, ESLint, axe-core, Playwright, pytest...) no se
publican.
