# Cambios

Qué cambió en cada versión de la página, de la más nueva a la más vieja. La versión
que estás usando figura en **Ajustes → Diagnóstico**.

## 4.7.5 (31/12/2026)

**Corregido**

- En algunas pantallas, al círculo de urgente le faltaba un pedacito arriba, y en los
  productos no urgentes se veía un punto rojo sobre el signo. Ahora el círculo se dibuja
  entero, y solo en los urgentes.

## 4.7.4 (31/12/2026)

**Corregido**

- En el celular, mientras se actualizaban los precios, el botón se montaba sobre el del
  carrito. Ahora dice «Consultando…», sin la cantidad, y nunca lo tapa; tampoco el aviso
  de precios viejos o sin actualizar.

**Mejorado**

- Al arrastrar con el dedo, el nombre de lo que se lleva queda centrado: el dedo va en
  el medio del borde de abajo.

## 4.7.3 (31/12/2026)

**Corregido**

- En el celular, al agregar un producto o al tocar uno de los que no se pudieron
  actualizar, la lista se deslizaba a otro lugar y el producto no se veía. La causa era
  un atajo para dibujar solo lo que está en pantalla, que cada navegador resuelve
  distinto: se quitó. En un celular lento, abrir la lista tarda una décima más.
- El producto agregado ya no queda tapado por el aviso ni por el botón «Agregar
  producto».
- En el carrito, si llegaba un cambio de otro dispositivo mientras escribías una
  cantidad, se perdía lo escrito.

(Las versiones 4.7.1 y 4.7.2 fueron pasos intermedios de estos mismos arreglos.)

## 4.7.0 (31/12/2026)

Revisión completa: cada función se volvió a probar, también en Firefox y en el motor
de Safari.

**Corregido**

- Si el celular se bloqueaba o se cortaba Internet un momento mientras se actualizaban
  los precios, la actualización se daba por fallida aunque hubiera salido bien. Ahora
  espera hasta 30 segundos a que vuelva la conexión.
- Con Changuito abierto a la medianoche, los precios del día se pedían a esa hora y a
  la mañana ya no se actualizaban. Ahora se espera a que vuelvas a la página.
- Al pegar un link con la sugerencia del teclado del celular (sin «Pegar») no se
  completaban los datos.
- En Firefox, los nombres de más de una palabra se partían en dos renglones.
- En Firefox y en Safari, el informe de Diagnóstico no decía cuál había sido el error.
- Si GitHub pedía esperar por hacer muchos pedidos seguidos, a veces se decía que el
  token no tenía permiso.
- Una conexión que quedaba colgada trababa el guardado hasta recargar la página: ahora
  se abandona a los 30 segundos y se reintenta. Y si se cortaba a mitad de una
  descarga, el mensaje aparecía en inglés.
- Al copiar un nombre de una página, a veces venían caracteres invisibles y no se podía
  guardar el producto: ahora se sacan solos.

**Mejorado**

- Lectores de pantalla: la lista tiene título y regiones, y cada producto se anuncia
  igual que como se lee.

**Quitado**

- El plan B por si GitHub no informaba el número de la consulta de precios: la versión
  de su API que se usa lo informa siempre.

## 4.6 (29 al 31/12/2026)

- **4.6.3**: el símbolo de urgente es un círculo y las opciones del menú quedan
  alineadas.
- **4.6.2**: al abrir una sección de Ajustes, la ventana no cambia de tamaño.
- **4.6.0**: informe de diagnóstico y modo detallado en Ajustes.

## 4.5 (29/12/2026)

- Encabezado que no salta, precios alineados, dos columnas fijas al comparar en el
  celular, carrito más compacto y movimientos suaves.

## 4.4 (29/12/2026)

- Al pegar el link se completa todo, con la categoría sugerida. Abre y guarda más
  rápido.

## 4.3 (29/12/2026)

- Promos según el día y las tarjetas de cada persona, carrito por kilo y precios más
  rápidos.

## 4.2 (29/12/2026)

- Correcciones de la revisión del código.

## 4.1 (22/12/2026)

- Contraseñas con Argon2id. Se quitó la lectura de los formatos viejos.

## 4.0 (22/12/2026)

- La página se arma y se publica desde GitHub Actions, con pruebas automáticas; queda
  guardada en el dispositivo y abre sin conexión.

## 2.0 (3/12/2026)

- Primera versión web. En los días siguientes: una lista por persona, pestañas por
  comercio, Farmacity, carrito, orden libre, precios con descuento y Buscar en Día.
