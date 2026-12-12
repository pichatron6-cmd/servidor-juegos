# Ayudas comunes de las pruebas que corren dentro de la VM (las importa cada script).
import base64, json, urllib.error, urllib.parse, urllib.request

BASE = "http://127.0.0.1"


class Cliente:
    def __init__(self, clave):
        self.clave = clave

    def pedir(self, metodo, ruta, cab=None, datos=None, token=None, usuario=None, timeout=600):
        cab = dict(cab or {})
        cab.setdefault("accept", "application/json")
        if token:
            cab["authorization"] = f"Bearer {token}"
        elif usuario:
            cab["authorization"] = "Basic " + base64.b64encode(f"{usuario}:{self.clave}".encode()).decode()
        if isinstance(datos, (dict, list)):
            datos = json.dumps(datos).encode()
            cab["content-type"] = "application/json"
        req = urllib.request.Request(BASE + ruta, data=datos, headers=cab, method=metodo)
        try:
            with urllib.request.urlopen(req, timeout=timeout) as r:
                t = r.read()
                return r.status, (json.loads(t) if t[:1] in (b"{", b"[") else t)
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode(errors="replace")[:300]

    def token(self, usuario):
        """Inicia sesión como la app: permisos de /api/users/me y token OAuth2 con ellos."""
        s, yo = self.pedir("GET", "/api/users/me", usuario=usuario)
        if s != 200:
            raise SystemExit(f"{usuario} no puede iniciar sesión en RomM ({s}): ejecuta antes cuentas-romm.py")
        form = urllib.parse.urlencode({"grant_type": "password", "username": usuario, "password": self.clave,
                                       "scope": " ".join(yo.get("oauth_scopes") or [])}).encode()
        s, t = self.pedir("POST", "/api/token", {"content-type": "application/x-www-form-urlencoded"}, form)
        if s != 200:
            raise SystemExit(f"RomM no dio token a {usuario} ({s}): {t}")
        return t


def comprobar(nombre, ok, detalle=""):
    print(("OK    " if ok else "FALLO ") + nombre + (f": {detalle}" if detalle else ""))
    return ok
