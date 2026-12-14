# Cómo se ve El Baúl

Capturas de la app de escritorio (diciembre de 2026, versión de `main` 61e607b), hechas en Windows a 1600×1000 con una cuenta de administrador. Las de Inicio, Novedades, Sugerencias, Emuladores y Guías son de antes del rediseño (Inicio, Tablón, portadas y Emuladores con sus guías): el texto ya describe cómo queda ahora y esas capturas se rehacen con la próxima versión instalada. Lo que hace cada pantalla está explicado en el [README de la app](../app/README.md#qué-hace-cada-pantalla).

La barra de arriba es la misma en todas las pantallas. A la izquierda están tu nombre y tu permiso, y en el centro los iconos de cada sección: Inicio, Tablón, Subir, Emuladores, Descargas, Perfil, Administrar y Ajustes. A la derecha, el punto verde indica que hay conexión con el servidor, y al lado está el reloj. Con un mando o con el teclado se navega igual que en una consola.

## Inicio

![Inicio](capturas/app/01-inicio.png)

«¿A qué jugamos hoy?», en tres bloques separados, uno debajo de otro:

1. **En este PC:** los juegos que ya tienes descargados, lo último primero.
2. **Consolas:** una tarjeta por consola con su número de juegos y si su emulador está instalado. Al pulsarla se abre el catálogo de esa consola.
3. **Juegos del servidor:** lo último que se ha subido al baúl (se puede ocultar en Ajustes).

Cada bloque enseña como mucho 10 cosas en una fila. Si hay más, «Ver todos ›» abre la pantalla **Ver todos**, con pestañas para *En este PC*, *Consolas* (todas, en rejilla) y *Todos los juegos* (con el buscador, los filtros y el orden del catálogo). Debajo hay una línea con las últimas novedades que lleva al Tablón. El buscador de arriba a la derecha busca en todas las consolas.

## Catálogo de una consola

![Catálogo de Nintendo DS](capturas/app/02-catalogo-consola.png)

Portadas de los juegos de la consola, con buscador, filtros (etiquetas, quién lo subió, descargados en este PC) y orden. El botón para subir un juego de esa consola también está aquí.

## Ficha de un juego

![Ficha de Pokémon Platino](capturas/app/03-ficha-juego.png)

Portada y datos del juego, Descargar (con su tamaño) y Jugar con el emulador recomendado. Avisa si hace falta BIOS. También están las etiquetas del grupo, las partidas guardadas y las notas.

### Portadas del mismo tamaño

Todas las portadas van en el mismo recuadro (3:4), sea cual sea la forma de la imagen. Por defecto la imagen se ve **entera** y el hueco que sobra se rellena con una copia difuminada de la propia portada, así las cajas anchas (como las de DS) no se cortan ni deforman la rejilla.

Quien puede subir juegos tiene **«Ajustar portada»** debajo de la portada de la ficha:

- **Encajar entera** o **Rellenar el recuadro** (recorta lo que sobre).
- **Tamaño** (de 1× a 3×) y **posición** horizontal y vertical, con vista previa al momento.
- **Volver al ajuste normal** quita el ajuste.

El ajuste se guarda en el servidor, así que todo el grupo ve la portada igual en Inicio, el catálogo, el tablón y la ficha.

## Tablón (con novedades y sugerencias)

Novedades, Tablón y Sugerencias son ahora una sola pantalla, **Tablón**, en dos columnas:

- **Izquierda**, con dos pestañas:
  - **Mensajes:** escribir al grupo (quedar para jugar, avisos, preguntas). Intro publica y Mayús + Intro hace un salto de línea. Cada uno edita o borra lo suyo, y colaboradores y administradores fijan arriba lo importante.
  - **Pedidos de juegos:** lo que antes era Sugerencias. Se pide un juego, se vota y se comenta, con pestañas para pedidas, aceptadas, ya en el baúl y rechazadas.
- **Derecha, «Últimas 10 novedades»:** el destacado de la semana y las 10 últimas cosas que han pasado en el baúl (subidas, notas, etiquetas, pedidos…). Las que son de un juego llevan a su ficha al pulsarlas.

El punto verde del icono del Tablón avisa de mensajes nuevos.

Capturas de antes del cambio, cuando eran pantallas separadas:

![Novedades (antes)](capturas/app/04-novedades.png)

![Sugerencias (antes)](capturas/app/06-sugerencias.png)

## Subir un juego

![Subir juego](capturas/app/07-subir-juego.png)

Asistente de 4 pasos: Archivos (arrastra el juego), Identificar, Imágenes e Información. La subida sigue en segundo plano y se reanuda si se corta.

## Emuladores (con sus guías)

Emuladores y Guías son ahora una sola sección, **Emuladores**:

- **Izquierda:** la lista de emuladores con buscador y su estado (Instalado, Sin instalar, Versión nueva, Falta su programa).
- **Derecha, el emulador elegido:** Instalar o Actualizar con un clic, «Elegir su programa» para enlazar uno que ya tienes sin moverlo, Web oficial y lo que necesita (BIOS o firmware).
- **Debajo, dos pestañas:** **Guía** (BIOS, ajustes, controles y partidas; cualquiera del grupo la mejora, con vista previa) y **Consejos del grupo** (consejos cortos por tema con votos de «me sirvió»).

Colaboradores y administradores tienen además «Añadir emulador» y «Buscar versiones nuevas».

Capturas de antes del cambio, cuando eran dos pantallas:

![Emuladores (antes)](capturas/app/08-emuladores.png)

![Guías de emuladores (antes)](capturas/app/09-guias-emuladores.png)

## Descargas

![Descargas](capturas/app/10-descargas.png)

Cola de descargas, subidas e instalaciones, y los juegos que hay en este PC.

## Perfil

![Perfil](capturas/app/11-perfil.png)

Tu cuenta, la carpeta de juegos y el servidor. Hay dos botones de salida:
- «Cerrar sesión» sale y te deja volver a entrar con tu usuario y contraseña.
- «Desconectar este equipo» quita el acceso al servidor; para volver hace falta un código de invitación nuevo.

## Ajustes

![Ajustes](capturas/app/12-ajustes.png)

Apariencia (tema, color de acento, tamaño de la interfaz y de las tarjetas) y opciones como la pantalla al abrir (Inicio, Tablón o Descargas), mostrar o no «Juegos del servidor» en Inicio, las animaciones o el reloj. Al final está el registro de la app, para ver o copiar los errores.

## Administrar

Solo la ven colaboradores y administradores. Las cuentas, los permisos y los códigos de invitación son solo para administradores.

![Administrar: consolas](capturas/app/13-administrar-consolas.png)

**Consolas:** añadir una consola de la lista, editarla (nombre, color, imagen, descripción, guías, emuladores), crear una nueva o quitar una vacía. Antes de quitar, la app pregunta.

![Administrar: amigos y etiquetas](capturas/app/14-administrar-amigos-etiquetas.png)

**Amigos:** crear la cuenta de un amigo con su código de invitación y cambiar su permiso: Solo jugar, Puede subir juegos, Colaborador o Administrador. Si le cambias el permiso a alguien, tiene que cerrar sesión y volver a entrar para que se aplique, y la app se lo avisa.

**Etiquetas:** crear, editar y borrar las etiquetas que todos pueden poner a los juegos.

![Administrar: registro e invitaciones](capturas/app/15-administrar-registro-invitaciones.png)

**Registro de actividad:** todo lo que se ha hecho, con filtros. **Código para un equipo nuevo:** un código suelto para quien ya tiene cuenta y estrena PC, y la lista de códigos activos.
