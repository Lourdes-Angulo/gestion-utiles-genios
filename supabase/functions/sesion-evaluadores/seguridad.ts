type Clave = JsonWebKey & { kid?: string; alg?: string };
export type Identidad = { emisor: string; sujeto: string; sesion: string };
type Accion = 'identificar' | 'inicio' | 'cierre';
type Perfil = { codigo: string; nombre: string };

function bytes(valor: string) {
  if (!/^[A-Za-z0-9_-]+$/.test(valor)) throw new Error('JWT inválido');
  const base = valor.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base.padEnd(Math.ceil(base.length / 4) * 4, '=')), c => c.charCodeAt(0));
}

export async function verificarToken(
  token: string, emisor: string, origen: string, claves: () => Promise<Clave[]>,
  ahora = Math.floor(Date.now() / 1000),
): Promise<Identidad> {
  const partes = token.split('.');
  if (partes.length !== 3 || token.length > 8192) throw new Error('JWT inválido');
  const [cabecera, cuerpo, firma] = partes;
  const leer = (parte: string) => JSON.parse(new TextDecoder().decode(bytes(parte)));
  const header = leer(cabecera);
  const p = leer(cuerpo);
  if (header.alg !== 'RS256' || typeof header.kid !== 'string' ||
      p.iss !== emisor || p.azp !== origen || p.sigue_db_role !== 'sigue_demo' ||
      p.sts === 'pending' || p.act != null ||
      typeof p.sub !== 'string' || !/^user_[A-Za-z0-9]+$/.test(p.sub) ||
      typeof p.sid !== 'string' || !/^sess_[A-Za-z0-9]+$/.test(p.sid) ||
      !Number.isSafeInteger(p.exp) || p.exp <= ahora ||
      !Number.isSafeInteger(p.nbf) || p.nbf > ahora + 5 ||
      !Number.isSafeInteger(p.iat) || p.iat > ahora + 5 || p.exp <= p.iat) {
    throw new Error('JWT inválido');
  }
  const candidatas = (await claves()).filter(k => k.kid === header.kid && k.kty === 'RSA' &&
    (!k.alg || k.alg === 'RS256') && (!k.use || k.use === 'sig'));
  if (candidatas.length !== 1) throw new Error('JWT inválido');
  const algoritmo = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
  const clave = await crypto.subtle.importKey('jwk', candidatas[0], algoritmo, false, ['verify']);
  if (!await crypto.subtle.verify(algoritmo, clave, bytes(firma), new TextEncoder().encode(cabecera + '.' + cuerpo))) {
    throw new Error('JWT inválido');
  }
  return { emisor: p.iss, sujeto: p.sub, sesion: p.sid };
}

export type EstadoClerk = { id: string; user_id: string; status: string };

export function crearHandler(deps: {
  origen: string;
  verificar: (token: string) => Promise<Identidad>;
  registrar: (id: Identidad, accion: Accion) => Promise<Perfil | null>;
  estado: (id: string, revocar: boolean) => Promise<EstadoClerk>;
}) {
  return async (req: Request) => {
    const headers = { 'Cache-Control': 'no-store', Vary: 'Origin' };
    if (req.headers.get('Origin') !== deps.origen) return new Response(null, { status: 403, headers });
    const cors = { ...headers, 'Access-Control-Allow-Origin': deps.origen,
      'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, X-Sigue-Accion' };
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (req.method !== 'POST') return new Response(null, { status: 405, headers: cors });
    const accion = req.headers.get('X-Sigue-Accion');
    if (accion !== 'inicio' && accion !== 'cierre') return new Response(null, { status: 400, headers: cors });
    const token = req.headers.get('Authorization')?.match(/^Bearer ([A-Za-z0-9_.-]+)$/)?.[1];
    let id: Identidad;
    try {
      if (!token) throw new Error();
      id = await deps.verificar(token);
    } catch {
      return new Response(null, { status: 401, headers: cors });
    }
    try {
      if (!await deps.registrar(id, 'identificar')) return new Response(null, { status: 403, headers: cors });
      const coincide = (s: EstadoClerk) => s.id === id.sesion && s.user_id === id.sujeto;
      let estado = await deps.estado(id.sesion, false);
      if (!coincide(estado)) return new Response(null, { status: 403, headers: cors });
      if (accion === 'cierre' && estado.status === 'active') estado = await deps.estado(id.sesion, true);
      if (!coincide(estado) || estado.status !== (accion === 'inicio' ? 'active' : 'revoked')) {
        return new Response(null, { status: 403, headers: cors });
      }
      const perfil = await deps.registrar(id, accion);
      if (!perfil) return new Response(null, { status: 403, headers: cors });
      return Response.json(accion === 'inicio' ? perfil : { cerrado: true }, { headers: cors });
    } catch {
      return new Response(null, { status: 503, headers: cors });
    }
  };
}
