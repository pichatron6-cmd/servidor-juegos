// Guías de partida para los emuladores del catálogo. Son el punto de inicio:
// en cuanto alguien del grupo edita la guía de un emulador, se enseña la suya.
// Formato sencillo: "## Título", listas con "- ", **negrita** y [texto](https://…).

const COMUN_SIDAPE = `## Con Sidape
- Instálalo desde **Emuladores**. Si no se instala solo, bájalo de su web y pulsa «Elegir su programa».
- Descarga el juego en su ficha y pulsa **Jugar**: la app abre el emulador con el juego.`;

export const GUIAS_BASE: Record<string, string> = {
  duckstation: `Emulador de PlayStation (PS1) rápido y preciso.

## Antes de empezar
- Necesita la **BIOS de tu PS1** (por ejemplo \`scph5501.bin\` o \`scph1001.bin\`). Ponla en la carpeta \`bios\` de DuckStation o indícala en **Ajustes → BIOS**.
- Los juegos en \`.cue\`/\`.bin\` o \`.chd\` funcionan; si un juego tiene varios discos, usa un \`.m3u\`.

${COMUN_SIDAPE}

## Ajustes recomendados
- **Ajustes → Gráficos**: sube la resolución interna (x3 o x4) y activa el *PGXP* para quitar el temblor de los polígonos.
- **Ajustes → Controles**: elige tu mando en el puerto 1 y pulsa «Asignación automática».

## Partidas
- Las tarjetas de memoria (\`memcards\`) se sincronizan solas con Sidape al cerrar el emulador.`,

  pcsx2: `Emulador de PlayStation 2.

## Antes de empezar
- Necesita la **BIOS de tu PS2**. El asistente del primer arranque te pide la carpeta donde está.
- Los juegos en \`.iso\` o \`.chd\` funcionan directamente.

${COMUN_SIDAPE}

## Ajustes recomendados
- **Ajustes → Gráficos**: renderizador *Vulkan* o *Direct3D 12*, y resolución interna x2 o x3 si tu tarjeta gráfica aguanta.
- **Ajustes → Controladores**: «Asignación automática» con el mando conectado.
- Si un juego va lento, prueba a bajar la resolución interna antes de tocar otras opciones.

## Partidas
- Las tarjetas de memoria (\`memcards\`) se sincronizan solas al cerrar el emulador.`,

  rpcs3: `Emulador de PlayStation 3. Pide un PC potente (sobre todo el procesador).

## Antes de empezar
- Instala el **firmware oficial de PS3** (\`PS3UPDAT.PUP\`, se descarga de la web de Sony) con **Archivo → Instalar firmware**.
- Los juegos en carpeta (con \`PS3_GAME\`) se añaden con **Archivo → Añadir juegos**; los \`.pkg\` con **Archivo → Instalar paquetes**.

${COMUN_SIDAPE}

## Ajustes recomendados
- Mira la [lista de compatibilidad](https://rpcs3.net/compatibility) antes de jugar: muchos juegos tienen ajustes propios.
- La primera vez que se abre un juego compila los *shaders*: los primeros minutos pueden ir a tirones.

## Partidas
- Se sincroniza \`dev_hdd0/home/00000001/savedata/\` al cerrar el emulador.`,

  shadps4: `Emulador de PlayStation 4 en desarrollo: muchos juegos aún no funcionan o van con fallos.

## Antes de empezar
- Solo sirve con **juegos descifrados de tu propia PS4**.
- Consulta su [lista de compatibilidad](https://github.com/shadps4-emu/shadps4-game-compatibility/issues) antes de descargar un juego grande.

${COMUN_SIDAPE}`,

  ppsspp: `Emulador de PSP. Funciona en casi cualquier PC y no necesita BIOS.

## Antes de empezar
- Los juegos en \`.iso\` o \`.cso\` funcionan directamente.

${COMUN_SIDAPE}

## Ajustes recomendados
- **Ajustes → Gráficos**: resolución x2 o x3 y filtrado de texturas para que se vea más nítido.
- **Ajustes → Controles → Asignación de controles** para el mando.

## Partidas
- Se sincroniza \`PSP/SAVEDATA/\` al cerrar el emulador.`,

  dolphin: `Emulador de GameCube y Wii.

## Antes de empezar
- No necesita BIOS. Los juegos en \`.iso\`, \`.rvz\`, \`.gcz\` o \`.wbfs\` funcionan.
- Dolphin no publica una descarga directa que la app pueda instalar: bájalo de su web y pulsa «Elegir su programa».

${COMUN_SIDAPE}

## Ajustes recomendados
- **Gráficos → General**: backend *Vulkan* o *Direct3D 12*. En **Mejoras**, resolución interna x2 o x3.
- **Mandos**: para Wii, elige «Wiimote emulado» o conecta uno real con «Wiimote real».
- Activa **Compilar shaders antes de empezar** si notas tirones la primera vez.

## Partidas
- Se sincronizan \`GC/\` y \`Wii/title/\` al cerrar el emulador.`,

  cemu: `Emulador de Wii U.

## Antes de empezar
- Necesita las **claves de tu Wii U** (\`keys.txt\`) para los juegos cifrados.
- Los juegos en \`.wua\` son los más cómodos; también abre \`.wud\`/\`.wux\` y carpetas con \`.rpx\`.

${COMUN_SIDAPE}

## Ajustes recomendados
- **Opciones → Ajustes generales → Gráficos**: API *Vulkan*.
- **Opciones → Ajustes de entrada**: elige el tipo de mando (GamePad de Wii U o Pro Controller).

## Partidas
- Se sincroniza \`mlc01/usr/save/\` al cerrar el emulador.`,

  azahar: `Emulador de Nintendo 3DS (sucesor de Citra).

## Antes de empezar
- No necesita BIOS para la mayoría de juegos. Funciona con \`.3ds\`, \`.cci\` y \`.cia\` descifrados.

${COMUN_SIDAPE}

## Ajustes recomendados
- **Emulación → Configurar → Gráficos**: sube la resolución interna (x2 o x3).
- **Emulación → Configurar → Controles** para el mando; la pantalla táctil se usa con el ratón.
- **Vista → Disposición de pantallas** para poner las dos pantallas lado a lado.

## Partidas
- Se sincroniza \`sdmc/Nintendo 3DS/\` al cerrar el emulador.`,

  melonds: `Emulador de Nintendo DS y DSi.

## Antes de empezar
- Los juegos de **DS** funcionan sin BIOS: melonDS trae una libre.
- Para juegos de **DSi** (o si un juego de DS falla) pon la BIOS y el firmware de tu consola en **Config → Emu settings → DS-mode / DSi-mode**.

${COMUN_SIDAPE}

## Ajustes recomendados
- **Config → Input and hotkeys**: asigna el mando. La pantalla táctil se usa con el ratón.
- **View → Screen layout / Screen sizing** para poner las pantallas lado a lado o una más grande.
- **Config → Video settings**: renderizador OpenGL y escala x2 o x3 para que se vea más nítido.

## Partidas
- melonDS guarda el \`.sav\` junto al juego. Para pasarlo a otro PC, súbelo desde la ficha del juego en **Partidas guardadas**.`,

  xemu: `Emulador de la primera Xbox.

## Antes de empezar
- Necesita la **BIOS** y el **MCPX** de tu Xbox y una **imagen de disco duro**. Se indican en **Máquina → Ajustes → Sistema**.
- Los juegos tienen que estar en formato \`.xiso\`.

${COMUN_SIDAPE}

## Partidas
- Las partidas van dentro de la imagen de disco duro (varios GB), así que no se sincronizan solas.`,

  xenia: `Emulador de Xbox 360 (versión Canary). Solo para Windows.

## Antes de empezar
- No necesita BIOS. Funciona con \`.iso\`, \`.xex\` y juegos en formato *GOD*.
- Consulta su [lista de compatibilidad](https://github.com/xenia-canary/game-compatibility/issues) antes de descargar un juego.

${COMUN_SIDAPE}

## Partidas
- Se sincroniza \`content/\` al cerrar el emulador.`,

  retroarch: `Un programa que reúne muchos emuladores («núcleos»). En Sidape se usa para NES, Super Nintendo, Nintendo 64, Game Boy Advance y otras.

## Antes de empezar
- RetroArch se instala desde su web y luego se pulsa «Elegir su programa».
- Instala los núcleos desde **Menú principal → Actualizador en línea → Actualizador de núcleos**. Al pulsar Jugar, la app elige uno que tengas (Mesen o FCEUmm para NES, Snes9x para SNES, Mupen64Plus-Next para N64, mGBA para GBA).
- Algunos núcleos necesitan la BIOS de la consola en la carpeta \`system\`.

${COMUN_SIDAPE}

## Ajustes recomendados
- **Ajustes → Entrada → Controles del puerto 1** para el mando.
- Para salir de un juego: **F1** abre el menú rápido, o **Esc** cierra RetroArch.

## Partidas
- Se sincroniza \`saves/\` al cerrar el emulador.`,
};
