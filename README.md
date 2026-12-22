# Changuito

La lista de compras, en **https://changuito.dev.ar**: se abre desde cualquier
compu (aunque la tuya esté apagada), cada persona tiene su propia lista,
separada en pestañas por comercio (Carrefour, Farmacity, la verdulería...),
muestra los precios de Carrefour, Día y Farmacity con sus promociones, y solo
pueden entrar las personas que tienen usuario y contraseña.

## Cómo funciona

```
changuito.dev.ar ──(CNAME)──► GitHub Pages: la página (repositorio público «changuito»)
                                   │ lee y guarda con el token de GitHub
                                   ▼
                     repositorio privado «changuito-datos»
                       ├─ listas/       una lista por persona (las escribe la página)
                       ├─ precios.json  los precios (los escribe el lector)
                       └─ lector de precios (GitHub Actions): consulta Carrefour,
                          Día y Farmacity cuando tocás «Actualizar precios»
```

- **Sin servidor propio y gratis**: GitHub guarda la página y los datos, y
  corre el lector de precios.
- **Las listas son privadas**: están en un repositorio privado. La página es
  pública, pero sin usuario y contraseña no puede leer ni cambiar nada.
- **Usuario y contraseña**: el token de GitHub se publica *cifrado* en
  `docs/acceso.json`; solo se abre con la contraseña de alguna de las personas
  configuradas (PBKDF2-SHA256 con 600.000 iteraciones + AES-GCM).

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

Los archivos están en tu compu, en `Changuito\Versión web`.

1. Abrí `changuito-datos` en GitHub y tocá el enlace **uploading an existing
   file**.
2. Arrastrá **todo el contenido** de la carpeta `changuito-datos` (no la
   carpeta en sí: lo de adentro) y abajo tocá **Commit changes**.
3. Todavía en `changuito-datos`: **Add file** → **Create new file**.
   - En el nombre escribí `.github/workflows/precios.yml` (con cada barra,
     GitHub arma la carpeta).
   - Abrí `Versión web\precios.yml` con el Bloc de notas, copiá todo y
     pegalo en GitHub.
   - Tocá **Commit changes**. Este archivo es el que corre el lector de
     precios.
4. Repetí el punto 1 y 2 con el repositorio `changuito` y el contenido de la
   carpeta `changuito` (incluidas `docs`, `tests` y los archivos sueltos).

Para comprobarlo: en `changuito-datos` tenés que ver las carpetas `.github` y
`changuito_precios`; en `changuito`, la carpeta `docs`. (La carpeta `listas`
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

1. **Source**: `Deploy from a branch`. **Branch**: `main` y carpeta `/docs`
   → **Save**.
2. **Custom domain**: `changuito.dev.ar` → **Save**.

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
ve, en **Ajustes**, la lista de personas (para sumar o borrar perfiles y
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
2. Tocá **Actualizar precios** (arriba a la derecha). La primera vez tarda
   alrededor de un minuto.

### 8. Sacar la versión vieja de tu compu

Cuando ya uses la versión web:

1. En `C:\Users\Matias\OneDrive - UBA\Proyectos\Changuito`, abrí
   **Desinstalar Changuito.bat** (frena el programa y lo saca del inicio de
   Windows).
2. Borrá todo lo de esa carpeta **menos** la carpeta `Versión web`:
   `.venv`, `backups`, `changuito`, `data`, `tests`, `Claude outputs`,
   `.gitignore`, `Desinstalar Changuito.bat`, `Instalar Changuito.bat`,
   `INFORME_CALIDAD.md`, `pyproject.toml`, `README.md` y `requirements.txt`.

Tu lista no se pierde: ya está en la versión web.

## Uso

- **Pestañas**: cada comercio tiene su pestaña, con sus categorías y
  productos; el número amarillo es cuántos productos faltan ahí. **+ Pestaña**
  agrega otra (por ejemplo «Verdulería») y ahí elegís de qué tienda online se
  leen los precios: Carrefour, Día, Farmacity o ninguna (no se puede cambiar
  después). El lápiz de la derecha la renombra o la elimina (tiene que estar
  vacía). En el celular, las dos cosas están en **Más**.
- **Marcar lo que falta**: tocá el producto (queda resaltado). El **!** lo
  marca como urgente. Debajo del nombre de cada categoría se lee cuánto falta,
  por ejemplo «Faltan 3, de los cuales 1 es urgente».
- **Más acciones** (al lado de los filtros; en el celular, **Más**): lo que se
  usa de vez en cuando, para la pestaña que estás viendo.
  - **Desmarcar todo / Desmarcar urgentes** (aparecen cuando hay algo marcado
    o urgente): desmarcan del todo los productos de la pestaña (o solo los
    urgentes); piden confirmación y, si te arrepentís, tocá **Deshacer**.
  - **Colapsar todo / Expandir todo**: cierra o abre todas las categorías.
  - **Categorías de…**: agregarlas, renombrarlas o eliminarlas.
  - **Buscar productos en Día** (solo en Carrefour): ver más abajo.
- **Carrito**: el botón de arriba a la derecha muestra cuánto suman los
  productos marcados de la pestaña. Al tocarlo, ves cada uno con su cantidad
  (con − y +), su precio y la promo que se le aplica (3x2, 2do al 50%...); si
  te falta poco para una promo, te avisa («Llevando 1 más: 3x2»). Arriba
  elegís si suma **Todos los marcados** o **Solo urgentes**. Las promos con
  tarjeta o con el programa de la tienda (Tu Farmacity...) se suman solo si
  marcás la casilla. Las cantidades se recuerdan en esa compu hasta que
  desmarcás el producto.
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
  van a quedar. Se guarda en la lista, así que se ve igual en todas las compus.
- **Agregar un producto**: pegá el link de la tienda de la pestaña y tocá
  **Traer datos**: completa nombre, marca, tamaño y precio (tarda alrededor de
  medio minuto) y, si es de Carrefour, también el link de Día. En
  **Categoría** también podés crear una nueva. En el celular, **Agregar
  producto** es el botón azul de abajo a la derecha.
- **Buscar en Día**: para los productos de Carrefour, Changuito busca en Día
  el mismo producto (con el mismo código de barras, así no se confunde de
  marca ni de tamaño). Lo hace solo al tocar **Actualizar precios**, para los
  que no tienen link de Día, y avisa cuántos encontró (con **Deshacer**).
  También se puede pedir: **Buscar en Día** al lado del link de Día de un
  producto, o **Más acciones → Buscar productos en Día** para toda la
  pestaña. Si Día no lo tiene, podés pegar el link a mano.
- **Precios**: al lado de cada producto con link se ve solo el precio (es un
  link a la página del producto en la tienda). Si tiene rebaja o promociones
  aparece un ícono de etiqueta: pasá el mouse por el precio (o tocá el ícono)
  para ver el detalle, por ejemplo «3x2: llevando 3, sale $ 1.987 c/u»,
  «15% pagando con tarjeta» o «40% con Tu Farmacity». Un precio gris con un
  ícono rojo es el último que se consiguió: el detalle explica por qué no se
  pudo actualizar. **Actualizar precios** consulta los productos de todas las
  listas; debajo dice cuándo se consultaron (por ejemplo «Hoy, 14:26 · 2 sin
  actualizar»; pasando el mouse, la frase completa). Si alguno no se pudo
  actualizar, al lado aparece un ícono rojo: pasá el mouse (o tocalo) para
  ver cuáles son y tocá uno para ir hasta él.
- **Precios con descuento**: muestra el precio por unidad con la promo más
  conveniente (por cantidad, con tarjeta o con el programa de la tienda) y,
  debajo, cuál es, por ejemplo «3x2» o «15% con tarjeta».
- **Comparar con Día** (solo en la pestaña de Carrefour): muestra la columna
  de Día y encierra en un círculo el precio más barato por unidad. Con
  **Precios con descuento** activado, compara los precios con descuento; si
  no, el de una unidad sin promos. En el celular, este interruptor y el de
  precios con descuento están en **Más**.
- **La lista de otra persona** (solo quien administra): arriba aparece
  **Lista de**; elegí a la persona para ver y editar su lista. Mientras no
  sea la tuya, el selector queda resaltado en amarillo.
- **Modo oscuro**: el botón de la luna (o el sol).
- **Buscar**: tecla `/` (busca en la pestaña que estás viendo).

Los cambios se guardan solos en unos segundos y se ven en otra compu al volver
a la pestaña del navegador. Si dos compus cambian la misma lista a la vez (por
ejemplo, dos personas que entran con el mismo usuario), se combinan: no se
pisa nada.

## Si algo falla

- **«GitHub rechazó el token»**: venció o lo borraron. Quien administra crea
  otro (paso 3) y lo carga en **Ajustes → Token de GitHub** con su contraseña.
  Las contraseñas de todos siguen igual.
- **Un precio aparece en gris con un ícono rojo**: la última consulta falló
  (pasá el mouse para ver el motivo) y se muestra el último precio conocido.
  Si sigue así, revisá que el link del producto siga funcionando.
- **«El lector de precios terminó con un error»**: en `changuito-datos` →
  **Actions** se ve el detalle de cada consulta.
- **Alguien se olvidó la contraseña**: quien administra entra a **Ajustes →
  Personas** y le pone una nueva en «Si alguien se olvidó su contraseña». Su
  lista no cambia.
- **Se la olvidó quien administra**:
  - Si hay otra persona: en GitHub, editá `docs/acceso.json` del repositorio
    `changuito`, borrá `"admin": true,` de tu usuario y escribilo en el de esa
    persona. Ella entra, te pone una contraseña nueva (punto anterior) y
    después devolvés el `"admin": true,` a tu usuario.
  - Si no hay nadie más: en ese archivo copiá el valor de `"lista"` de tu
    usuario (algo como `l-k3j9x0a1qz`) y dejá el archivo así, con tu valor:
    `{"version": 1, "usuarios": [], "lista": "l-k3j9x0a1qz"}`. Después
    repetí el paso 6 con un token nuevo: tu lista se conserva.
- **Borrar a alguien**: **Ajustes → Personas → Borrar** (solo quien
  administra). Se borra también su lista (queda en el historial de
  `changuito-datos` por si hiciera falta recuperarla). Si esa persona tenía
  Changuito abierto, se le cierra la sesión la próxima vez que lo abra. Como
  todos usan el mismo token, para cortarle el acceso del todo reemplazá
  también el token.

## Seguridad

- **Datos privados y permisos mínimos**: las listas están en un repositorio
  privado; el token solo tiene acceso a los dos repositorios de Changuito y
  solo los permisos necesarios.
- **Contraseñas**: no se guardan en ningún lado. El token se guarda cifrado
  con cada contraseña (PBKDF2-SHA256 con 600.000 iteraciones y AES-GCM, atado
  al nombre de cada persona: una entrada copiada a otro nombre no sirve).
- **Listas de cada persona**: la página le muestra a cada una solo la suya,
  pero todas usan el mismo token de GitHub: alguien que sepa usar la API de
  GitHub podría leer las listas de las demás. Separarlas del todo requeriría
  un repositorio de datos y un token por persona.
- **Sesión**: mientras la sesión está abierta, el token queda guardado en el
  navegador de esa compu, junto con una copia de la lista y de los precios
  (para que la página abra al instante) y las cantidades del carrito.
  **Ajustes → Salir** borra todo eso; en una compu compartida, salí siempre.
- **Contra código inyectado (XSS)**: la página tiene una política de
  seguridad de contenido estricta (solo ejecuta su propio código y solo se
  conecta con GitHub), nunca inserta HTML (todo se escribe como texto; ESLint
  prohíbe `innerHTML` y parecidos) y los links a las tiendas se abren sin
  darles acceso a la página (`noopener noreferrer`).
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
- **Dependencias**: la página no usa bibliotecas externas y el lector solo la
  biblioteca estándar de Python; las herramientas de desarrollo tienen la
  versión fijada y se revisan con `npm audit` y `pip-audit`.

## Para desarrollar

```
npm install
npm test        # pruebas de la página (Node 22 o más nuevo)
npm run lint    # ESLint
```

Prueba de punta a punta (en Chrome, con GitHub y el lector simulados, en la
compu y en un celular), con [uv](https://docs.astral.sh/uv/), que instala
Python y Playwright con las versiones exactas de `uv.lock`:

```
uv run playwright install chromium     # solo la primera vez
uv run tests/e2e/prueba_completa.py
```

Usa una lista inventada (`tests/e2e/lista-de-ejemplo.json`) y deja capturas
de pantalla en una carpeta temporal (o en `$CAPTURAS`).

El flujo **Pruebas** corre todo esto en GitHub con cada cambio de código, y si
la prueba en Chrome falla, guarda las capturas. Dependabot propone las
versiones nuevas de las herramientas una vez por mes.

Para depurar en el navegador, abrí la página con `#depurar` al final de la
dirección (o escribí `localStorage.setItem("changuito:depurar", "1")` en la
consola): la consola muestra cada cambio que se guarda, los conflictos y las
consultas a GitHub (nunca el token). Se apaga con
`localStorage.removeItem("changuito:depurar")`.

Las pruebas del lector de precios están en el repositorio `changuito-datos`.

Fuentes: Atkinson Hyperlegible Next y Kalam (licencia SIL OFL, en `docs/fuentes`).
