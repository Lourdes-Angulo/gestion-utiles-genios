import postgres from 'npm:postgres@3.4.7';
import { crearHandler, verificarToken, type EstadoClerk } from './seguridad.ts';

function requerida(nombre: string) {
  const valor = Deno.env.get(nombre);
  if (!valor) throw new Error('Configuración incompleta de evaluación');
  return valor;
}
function origenHttps(valor: string) {
  const url = new URL(valor);
  if (url.protocol !== 'https:' || url.origin !== valor) throw new Error('Origen de evaluación inválido');
  return url.origin;
}
const emisor = origenHttps(requerida('SIGUE_CLERK_EVALUADORES_EMISOR'));
const institucional = origenHttps(requerida('SIGUE_CLERK_INSTITUCIONAL_EMISOR'));
if (emisor === institucional) throw new Error('Los emisores deben ser distintos');
const origen = origenHttps(requerida('SIGUE_EVALUADORES_ORIGEN'));
const secretoClerk = requerida('SIGUE_CLERK_EVALUADORES_SECRET');
const credencial = new URL(requerida('SIGUE_EVALUADORES_DB_URL'));
if (!['postgres:', 'postgresql:'].includes(credencial.protocol) ||
    !/^sigue_evaluacion_backend(\.[a-z0-9]+)?$/.test(decodeURIComponent(credencial.username))) {
  throw new Error('La conexión debe utilizar el rol exclusivo de evaluación');
}
const db = postgres(credencial.href, { ssl: 'verify-full', prepare: false,
  max: 1, idle_timeout: 10, connect_timeout: 5 });
let cache: { hasta: number; claves: Array<JsonWebKey & { kid?: string }> } | undefined;

async function claves() {
  if (cache && cache.hasta > Date.now()) return cache.claves;
  const r = await fetch(emisor + '/.well-known/jwks.json', {
    redirect: 'error', signal: AbortSignal.timeout(3000),
  });
  if (!r.ok) throw new Error('Verificación no disponible');
  const respuesta = await r.json();
  if (!Array.isArray(respuesta.keys)) throw new Error('Verificación no disponible');
  cache = { claves: respuesta.keys, hasta: Date.now() + 60_000 };
  return cache.claves;
}

Deno.serve(crearHandler({
  origen,
  verificar: token => verificarToken(token, emisor, origen, claves),
  async estado(id, revocar) {
    const url = 'https://api.clerk.com/v1/sessions/' + encodeURIComponent(id) + (revocar ? '/revoke' : '');
    const r = await fetch(url, {
      method: revocar ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(4000),
      headers: { Authorization: 'Bearer ' + secretoClerk },
    });
    if (!r.ok) throw new Error('Verificación no disponible');
    return await r.json() as EstadoClerk;
  },
  async registrar(id, accion) {
    const [fila] = await db`select public.sigue_evento_evaluador_externo(
      ${id.emisor}, ${id.sujeto}, ${id.sesion}, ${accion}) as perfil`;
    return fila?.perfil ?? null;
  },
}));
