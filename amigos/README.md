# Meter a un amigo nuevo

Vuelve al [README principal](../README.md).

Todo se hace desde la app de Sidape. No hace falta tocar el servidor ni Tailscale.

## Lo que haces tú (Ader), unos 2 minutos

1. Abre **Sidape** en tu PC y ve a **Administrar → Amigos**.
2. Escribe su **usuario** (por ejemplo `pablo`). Deja la contraseña que sale.
3. Elige el **permiso**. Si dudas, **Solo jugar** (se puede cambiar luego).
4. Pulsa **Crear amigo**. Sale un texto con su código, usuario y contraseña. Pulsa **Copiar**.
   Solo se enseña una vez: cópialo antes de salir de la pantalla.
5. Mándale por privado (WhatsApp, Telegram…) dos cosas:
   - el texto que acabas de copiar,
   - este enlace con la guía: https://github.com/pichatron6-cmd/sidape/blob/main/amigos/para-el-amigo.md

El código **sirve una sola vez** y **caduca a los 7 días**. Si caduca o se pierde: **Administrar → Amigos → Código para un equipo nuevo**, y le mandas el código nuevo.

## Lo que hace el amigo

Lo tiene explicado en [para-el-amigo.md](para-el-amigo.md): descargar la app, pegar el código, entrar con su usuario y elegir la carpeta de juegos. **No tiene que instalar Tailscale**: va dentro de la app.

## Comprobar que ha entrado

En https://login.tailscale.com/admin/machines aparece un equipo `sidape-<usuario>`.

## Quitarle el acceso

**Administrar → Amigos → Desactivar**. Si quieres cortarlo del todo, borra también su equipo `sidape-<usuario>` en https://login.tailscale.com/admin/machines.

## Solo la primera vez (si aún no está hecho)

- **Que haya una app publicada para descargar.** La guía del amigo enlaza a la última publicación. Si en https://github.com/pichatron6-cmd/sidape/releases no hay ninguna «Sidape app-v…», publícala:

  ```bash
  git tag app-v0.1.0 && git push origin app-v0.1.0
  ```

  Espera a que termine en la pestaña Actions, entra en Releases y pulsa **Publish release** en el borrador.

- **Que el código se cree solo.** Si al pulsar Crear amigo la app te pide pegar una clave de Tailscale, falta el cliente OAuth: ver el punto 5 de [Después de instalar](../arch/README.md#después-de-instalar). Mientras tanto, crea la clave a mano en https://login.tailscale.com/admin/settings/keys con **Reusable: no**, **Pre-approved: sí** y **Tags: `tag:amigos`**, y pégala.
