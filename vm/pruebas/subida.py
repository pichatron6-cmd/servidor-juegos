# Subida de un juego como la hace la app (dentro de la VM, como ana, que tiene que ser editora:
# ejecuta antes cuentas-romm.py). Sube 12 MiB por trozos a la consola NES, comprueba que el
# archivo llega entero, que RomM lo registra solo (vigila la carpeta) y que sale en Novedades.
import hashlib, os, sys, time, urllib.parse
from romm import Cliente, comprobar

TAM_TROZO = 10 * 1024 * 1024  # el mismo que la app
c = Cliente(sys.argv[1])
token = c.token("ana")["access_token"]
ok = True

_, plataformas = c.pedir("GET", "/api/platforms", token=token)
nes = next((p for p in plataformas if p["slug"] == "nes"), None)
if not nes:
    raise SystemExit("RomM no tiene la consola NES; ejecuta antes juego-prueba.sh")

nombre = f"Subida de prueba {time.strftime('%Y%m%d-%H%M%S')}.nes"
contenido = b"NES\x1a\x10\x00" + b"\x00" * 10 + os.urandom(12 * 1024 * 1024)
total = len(contenido)
trozos = -(-total // TAM_TROZO)
tam = -(-total // trozos)

s, r = c.pedir("POST", "/api/roms/upload/start", {
    "x-upload-platform": str(nes["id"]), "x-upload-filename": urllib.parse.quote(nombre),
    "x-upload-total-size": str(total), "x-upload-total-chunks": str(trozos)}, {"filename": nombre}, token=token)
if not comprobar("empezar la subida", s == 201, str(s) if s != 201 else ""):
    sys.exit(1)
t0 = time.time()
for i in range(trozos):
    s, _ = c.pedir("PUT", f"/api/roms/upload/{r['upload_id']}",
                   {"x-chunk-index": str(i), "content-type": "application/octet-stream"}, contenido[i * tam:(i + 1) * tam], token=token)
    ok &= comprobar(f"trozo {i + 1} de {trozos}", s == 200, str(s))
s, _ = c.pedir("POST", f"/api/roms/upload/{r['upload_id']}/complete", token=token)
ok &= comprobar(f"terminar la subida ({total / 1048576:.0f} MiB en {time.time() - t0:.1f} s)", s == 201, str(s))

ruta = f"/srv/juegos/biblioteca/roms/nes/{nombre}"
ok &= comprobar("el archivo llega entero al disco", os.path.exists(ruta) and
                hashlib.sha256(open(ruta, "rb").read()).digest() == hashlib.sha256(contenido).digest())

rom, t1 = None, time.time()
while not rom and time.time() - t1 < 300:
    _, res = c.pedir("GET", "/api/roms?" + urllib.parse.urlencode({"search_term": nombre[:-4], "limit": 5}), token=token)
    rom = next(iter(res.get("items", [])), None) if isinstance(res, dict) else None
    if not rom:
        time.sleep(10)
if not comprobar("RomM lo registra solo", rom is not None, f"{time.time() - t1:.0f} s" if rom else "no en 5 min"):
    sys.exit(1)

s, _ = c.pedir("POST", f"/extra/juegos/{rom['id']}/subido", datos={"nombre": nombre, "consola": "nes"}, token=token)
ok &= comprobar("avisar al servicio de la subida", s == 201, str(s))
_, ficha = c.pedir("GET", f"/extra/juegos/{rom['id']}", token=token)
ok &= comprobar("la ficha dice quién lo subió", (ficha.get("info") or {}).get("subido_por") == "ana")
_, nov = c.pedir("GET", "/extra/novedades", token=token)
ok &= comprobar("sale en Novedades", any(x["rom_id"] == rom["id"] for x in nov.get("subidas", [])))

sys.exit(0 if ok else 1)
