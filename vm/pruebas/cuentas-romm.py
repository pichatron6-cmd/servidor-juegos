# Cuentas de RomM y permisos en el servicio propio (dentro de la VM, después del paso 7).
# Crea el administrador "admin" y la cuenta "ana" si no existen (con la contraseña de la VM),
# y comprueba que el servicio da a cada uno su nivel: lector, editor (grupo Editor) y admin.
# Se puede repetir: no duplica nada. Al final ana queda en el grupo Editor.
import sys, time
from romm import Cliente, comprobar

c = Cliente(sys.argv[1])
ok = True

# Mientras RomM no tiene administrador, deja crear cuentas sin iniciar sesión
# (es su asistente de primera vez). Sin cabecera Authorization pide un token CSRF,
# así que se manda una cualquiera.
_, hb = c.pedir("GET", "/api/heartbeat")
if hb["SYSTEM"]["SHOW_SETUP_WIZARD"]:
    c.clave, clave = "x", c.clave
    s, r = c.pedir("POST", "/api/users", usuario="nadie",
                   datos={"username": "admin", "password": clave, "email": "admin@vm.local", "role": "admin"})
    c.clave = clave
    ok &= comprobar("crear el administrador admin", s == 201, str(s))

s, yo = c.pedir("GET", "/api/users/me", usuario="admin")
ok &= comprobar("admin entra en RomM como administrador", s == 200 and yo.get("role") == "admin")

s, _ = c.pedir("GET", "/api/users/me", usuario="ana")
if s != 200:
    s, r = c.pedir("POST", "/api/users", usuario="admin",
                   datos={"username": "ana", "password": c.clave, "email": "ana@vm.local", "role": "viewer"})
    ok &= comprobar("crear la cuenta ana", s == 201, str(s))
s, ana = c.pedir("GET", "/api/users/me", usuario="ana")

_, grupos = c.pedir("GET", "/api/permissions/groups", usuario="admin")
grupo = {g.get("system_key"): g["id"] for g in grupos}


def nivel_de_ana(esperado):
    # El servicio recuerda quién es quién hasta 60 s
    for _ in range(9):
        _, yo = c.pedir("GET", "/extra/yo", usuario="ana")
        if yo.get("nivel") == esperado:
            return True
        time.sleep(10)
    return False


c.pedir("PUT", f"/api/permissions/users/{ana['id']}", usuario="admin", datos={"permission_group_id": grupo["viewer"], "set_group": True})
ok &= comprobar("ana en el grupo Viewer -> lector en el servicio", nivel_de_ana("lector"))
s, _ = c.pedir("POST", "/extra/etiquetas", usuario="ana", datos={"nombre": "Prueba lector", "categoria": "grupo"})
ok &= comprobar("un lector no puede crear etiquetas", s == 403, str(s))

c.pedir("PUT", f"/api/permissions/users/{ana['id']}", usuario="admin", datos={"permission_group_id": grupo["editor"], "set_group": True})
_, yo = c.pedir("GET", "/api/users/me", usuario="ana")
ok &= comprobar("ana en el grupo Editor recibe roms.write", "roms.write" in (yo.get("oauth_scopes") or []))
ok &= comprobar("-> editor en el servicio", nivel_de_ana("editor"))

_, yo = c.pedir("GET", "/extra/yo", usuario="admin")
ok &= comprobar("admin -> admin en el servicio", yo.get("nivel") == "admin")
s, _ = c.pedir("GET", "/extra/invitaciones", usuario="admin")
ok &= comprobar("admin ve las invitaciones", s == 200, str(s))
s, _ = c.pedir("GET", "/extra/yo")
ok &= comprobar("sin sesión se rechaza", s == 401, str(s))
c.clave = "mala"
s, _ = c.pedir("GET", "/extra/yo", usuario="ana")
ok &= comprobar("con contraseña mala se rechaza", s == 401, str(s))

sys.exit(0 if ok else 1)
