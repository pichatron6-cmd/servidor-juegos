# Panel web y gráficas (paso 15)

Para ver cómo va el servidor y gestionarlo desde el navegador del PC o del móvil, en casa o por Tailscale. Los amigos que entran con la app no llegan a ninguno de los dos, porque la política de Tailscale solo les deja el puerto 80.

## Cockpit: gestionar el servidor

`https://servidor:9090`, con tu usuario y contraseña de Linux (el de `ADMIN_USUARIO` para poder cambiar cosas). La primera vez el navegador avisa del certificado: es el que Cockpit crea para sí mismo, acéptalo.

Desde ahí se ve y se hace casi todo sin terminal: uso de CPU y memoria en directo, servicios y temporizadores (copias, scrub, actualizaciones), registros del sistema, discos y el pool btrfs, red, cuentas, una terminal en el navegador y apagar o reiniciar. Funciona bien en el móvil.

No gasta nada mientras nadie lo abre: systemd lo arranca al entrar en la página y lo para al salir.

## Beszel: gráficas a lo largo del tiempo

`http://servidor:8090`. Guarda el historial de CPU, memoria, carga, disco del sistema y pool de juegos (espacio y lecturas/escrituras), red, **temperaturas** y uso de cada contenedor (RomM, base de datos, servicio, Caddy). Se puede ver la última hora, el último día, la última semana o el último mes, y crear **alertas** (por ejemplo, CPU por encima de 80 °C o disco al 90 %) que avisan por correo o por ntfy. Gasta unos 20-30 MB de memoria.

La primera vez hay que conectar el agente:

1. `sudo ./instalar.sh 15` arranca el panel.
2. Abre `http://servidor:8090` y crea la cuenta de administrador.
3. **Add System**: nombre `servidor`, Host/IP `/beszel_socket/beszel.sock`.
4. Copia la clave pública y el token de esa ventana a `arch/config.env`:

   ```bash
   BESZEL_KEY='ssh-ed25519 AAAA...'
   BESZEL_TOKEN='...'
   ```

5. `sudo ./instalar.sh 15` otra vez. En unos segundos el sistema sale en verde.

Para avisos por ntfy (los mismos del paso 10), en Beszel: Settings → Notifications → añade `ntfy://ntfy.sh/<tu tema>`.

El consumo del equipo en vatios solo aparece si la placa o la gráfica lo publican. Para medirlo de verdad hace falta un enchufe medidor.

## Ajustes

Opcionales, en `arch/config.env`:

```bash
COCKPIT=si      # no: sin Cockpit
GRAFICAS=si     # no: sin Beszel (y lo para si estaba en marcha)
BESZEL_KEY=
BESZEL_TOKEN=
```

Los datos de Beszel están en `/srv/romm/beszel` (`DATOS_DIR`), que entra en la copia diaria del paso 8.
