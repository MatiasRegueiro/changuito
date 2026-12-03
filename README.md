# Changuito

La lista de compras de casa, en **https://changuito.dev.ar**: se abre desde
cualquier compu (aunque la tuya esté apagada), muestra los precios de
Carrefour y de Día con sus promociones, y solo pueden entrar las personas que
tienen usuario y contraseña.

## Cómo funciona

```
changuito.dev.ar ──(CNAME)──► GitHub Pages: la página (repositorio público «changuito»)
                                   │ lee y guarda con el token de GitHub
                                   ▼
                     repositorio privado «changuito-datos»
                       ├─ datos.json    la lista (la escribe la página)
                       ├─ precios.json  los precios (los escribe el lector)
                       └─ lector de precios (GitHub Actions): consulta
                          Carrefour y Día cuando tocás «Actualizar precios»
```

- **Sin servidor propio y gratis**: GitHub guarda la página y los datos, y
  corre el lector de precios.
- **La lista es privada**: está en un repositorio privado. La página es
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

Para comprobarlo: en `changuito-datos` tenés que ver `datos.json` y la carpeta
`.github`; en `changuito`, la carpeta `docs`.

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
  puede sumar después desde **Cuenta → Personas**).

La primera persona queda como **administradora**: es la única que ve, en
**Cuenta**, la lista de personas (para sumar o borrar perfiles) y el cambio de
token. Las demás solo pueden cambiar su contraseña.

Las contraseñas tienen que tener al menos 10 caracteres: lo más fácil es una
frase de tres o cuatro palabras que solo esa persona conozca. Tocá **Guardar y
entrar** y listo.

### 7. Primera actualización de precios

1. Editá un producto (lápiz al pasar el mouse) y pegá su **Link de
   Carrefour**: la dirección de la página del producto, que termina en `/p`.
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

Tu lista no se pierde: la versión web ya tiene los 149 productos, con la marca
y el tamaño en sus propios casilleros.

## Uso

- **Marcar lo que falta**: tocá el producto (queda resaltado). El **!** lo
  marca como urgente.
- **Desmarcar todo**: al lado de los filtros (aparece cuando hay algo
  marcado). Pide confirmación y, si te arrepentís, tocá **Deshacer**.
- **Mover de categoría**: arrastrá el producto (de la agarradera ⋮⋮ que
  aparece a la izquierda) hasta otra categoría. Todo se ordena solo,
  alfabéticamente. Si te equivocás, tocá **Deshacer** en el aviso de abajo.
- **Agregar un producto**: pegá el link de Carrefour y tocá **Traer datos**:
  completa nombre, marca, tamaño y precio (tarda alrededor de medio minuto).
- **Precios**: al lado de cada producto con link se ve solo el precio (es un
  link a la página del producto en la tienda). Si tiene rebaja o promociones
  aparece un ícono de etiqueta: pasá el mouse por el precio (o tocá el ícono)
  para ver el detalle, por ejemplo «3x2: llevando 3, sale $ 1.987 c/u» o
  «15% pagando con tarjeta». Un precio gris con un ícono rojo es el último
  que se consiguió: el detalle explica por qué no se pudo actualizar.
- **Comparar con Día**: muestra la columna de Día y encierra en un círculo el
  precio más barato por unidad (sin contar promos por cantidad ni de
  tarjeta, que se ven en el detalle).
- **Modo oscuro**: el botón de la luna (o el sol).
- **Buscar**: tecla `/`.

Los cambios se guardan solos en unos segundos y se ven en la otra compu al
volver a la pestaña. Si las dos personas cambian algo a la vez, se combinan:
no se pisa nada.

## Si algo falla

- **«GitHub rechazó el token»**: venció o lo borraron. Quien administra crea
  otro (paso 3) y lo carga en **Cuenta → Token de GitHub** con su contraseña.
  Las contraseñas de todos siguen igual.
- **Un precio aparece en gris con un ícono rojo**: la última consulta falló
  (pasá el mouse para ver el motivo) y se muestra el último precio conocido. Si sigue
  así, revisá que el link del producto siga funcionando.
- **«El lector de precios terminó con un error»**: en `changuito-datos` →
  **Actions** se ve el detalle de cada consulta.
- **Alguien se olvidó la contraseña**: quien administra entra a **Cuenta →
  Personas**, borra ese perfil y lo vuelve a sumar con una contraseña nueva.
  Si la olvidó quien administra: en GitHub editá `docs/acceso.json` del
  repositorio `changuito` para que quede `{"version": 1, "usuarios": []}` y
  repetí el paso 6 (con un token nuevo).
- **Borrar a alguien**: **Cuenta → Personas → Borrar** (solo quien
  administra). Si esa persona tenía Changuito abierto, se le cierra la sesión
  la próxima vez que lo abra. Como todos usan el mismo token, para cortarle el
  acceso del todo reemplazá también el token.

## Seguridad

- La lista está en un repositorio privado; el token solo tiene acceso a los
  dos repositorios de Changuito y solo los permisos necesarios.
- El token se guarda cifrado con cada contraseña; las contraseñas no se
  guardan en ningún lado.
- La página tiene una política de seguridad de contenido estricta (solo
  ejecuta su propio código y solo se conecta con GitHub), nunca inserta HTML
  de afuera (todo se escribe como texto) y no se puede mostrar dentro de otra
  página.
- Solo se aceptan links de páginas de producto de Carrefour y Día; el lector
  de precios vuelve a validarlos y limita el tamaño de las respuestas.

## Para desarrollar

```
npm install
npm test        # pruebas de la página (Node 22 o más nuevo)
npm run lint    # ESLint
```

Las pruebas del lector de precios están en el repositorio `changuito-datos`.

Fuentes: Atkinson Hyperlegible Next y Kalam (licencia SIL OFL, en `docs/fuentes`).
