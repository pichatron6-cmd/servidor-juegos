# Crea una invitación desde el servicio como admin (dentro de la VM), igual que la app en Perfil,
# con una clave de Tailscale hecha a mano en la consola: de un solo uso, preaprobada, con tag:amigos
# (y mejor efímera, para que el equipo de prueba desaparezca solo). Escribe el código BIBLIO1.…
#   en-vm.ps1 invitacion.py tskey-auth-... [para]
import sys
from romm import Cliente

c = Cliente(sys.argv[1])
if len(sys.argv) < 3 or not sys.argv[2].startswith("tskey-"):
    raise SystemExit("Uso: invitacion.py <contraseña> tskey-auth-... [para]")
para = sys.argv[3] if len(sys.argv) > 3 else "prueba"
s, r = c.pedir("POST", "/extra/invitaciones", usuario="admin", datos={"para": para, "clave": sys.argv[2]})
if s != 201:
    raise SystemExit(f"No se creó la invitación ({s}): {r}")
print(f"Invitación {r['id']} para {para}. Código (solo se muestra ahora):")
print(r["codigo"])
