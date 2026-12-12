// Crea y revoca claves de Tailscale para las invitaciones, con un cliente
// OAuth de Tailscale (ámbito auth_keys, etiqueta tag:amigos).
// Docs: https://tailscale.com/kb/1215/oauth-clients y https://tailscale.com/api

export interface ClaveCreada {
  id: string;
  key: string;
  expires: string;
}

export interface Tailscale {
  configurado: boolean;
  crearClave(descripcion: string, diasValidez: number): Promise<ClaveCreada>;
  revocarClave(id: string): Promise<void>;
}

export function crearTailscale(opciones: {
  clientId?: string;
  clientSecret?: string;
  etiqueta: string;
  tailnet?: string;
  api?: string;
  fetcher?: typeof fetch;
}): Tailscale {
  const api = opciones.api ?? 'https://api.tailscale.com';
  const tailnet = opciones.tailnet ?? '-';
  const fetcher = opciones.fetcher ?? fetch;
  const configurado = Boolean(opciones.clientId && opciones.clientSecret);
  let token: { valor: string; hasta: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && token.hasta > Date.now() + 60_000) return token.valor;
    const res = await fetcher(`${api}/api/v2/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: opciones.clientId!,
        client_secret: opciones.clientSecret!,
      }),
    });
    if (!res.ok) throw new Error(`Tailscale OAuth respondió ${res.status}: ${await res.text()}`);
    const d = (await res.json()) as { access_token: string; expires_in: number };
    token = { valor: d.access_token, hasta: Date.now() + d.expires_in * 1000 };
    return token.valor;
  }

  return {
    configurado,
    async crearClave(descripcion, diasValidez) {
      if (!configurado) throw new Error('Tailscale no está configurado');
      const res = await fetcher(`${api}/api/v2/tailnet/${tailnet}/keys`, {
        method: 'POST',
        headers: { authorization: `Bearer ${await accessToken()}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          description: descripcion.replace(/[^a-zA-Z0-9 -]/g, '').slice(0, 50) || 'invitacion',
          expirySeconds: diasValidez * 86_400,
          capabilities: {
            devices: {
              create: { reusable: false, ephemeral: false, preauthorized: true, tags: [opciones.etiqueta] },
            },
          },
        }),
      });
      if (!res.ok) throw new Error(`Tailscale respondió ${res.status} al crear la clave: ${await res.text()}`);
      return (await res.json()) as ClaveCreada;
    },
    async revocarClave(id) {
      if (!configurado) return;
      const res = await fetcher(`${api}/api/v2/tailnet/${tailnet}/keys/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${await accessToken()}` },
      });
      if (!res.ok && res.status !== 404) throw new Error(`Tailscale respondió ${res.status} al revocar la clave`);
    },
  };
}
