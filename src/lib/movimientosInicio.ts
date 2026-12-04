import type { SupabaseClient } from '@supabase/supabase-js';
import type { Movimiento } from '../types';
import { medirLectura } from './rendimientoLecturas.ts';

type Fila = Pick<Movimiento, 'id' | 'tipo' | 'utilId' | 'utilNombre' | 'cantidad' | 'fecha'>;
export type MovimientoReciente = Pick<Movimiento, 'id' | 'tipo' | 'utilNombre' | 'cantidad' | 'fecha' | 'responsable' | 'motivo'>;
export type ResumenMovimientosInicio = {
  meses: { mes: string; entradas: number; salidas: number }[];
  consumo: { name: string; consumo: number }[];
  demanda: { id: string; cantidad: number; meses: number }[];
};

// El panel anterior conservaba el primer producto encontrado al empatar
// cantidades. Su consulta ordenaba fecha descendente e ID ascendente.
function compararOrden(a: Fila, b: Fila) {
  if (a.fecha !== b.fecha) {
    if (a.fecha == null) return -1;
    if (b.fecha == null) return 1;
    return a.fecha > b.fecha ? -1 : 1;
  }
  return a.id < b.id ? -1 : a.id === b.id ? 0 : 1;
}

export function acumularMovimientosInicio() {
  const meses = new Map<string, ResumenMovimientosInicio['meses'][number]>();
  const consumo = new Map<string, { cantidad: number; primero: Fila }>();
  const demanda = new Map<string, { cantidad: number; meses: Set<string> }>();

  return {
    agregar(fila: Fila) {
      if (fila.tipo !== 'Entrada' && fila.tipo !== 'Salida') return;
      const mes = (fila.fecha || '').substring(0, 7);
      const mensual = meses.get(mes) ?? { mes, entradas: 0, salidas: 0 };
      const cantidad = Number(fila.cantidad) || 0;
      if (fila.tipo === 'Entrada') mensual.entradas += cantidad;
      else mensual.salidas += cantidad;
      meses.set(mes, mensual);
      if (fila.tipo !== 'Salida') return;
      const nombre = fila.utilNombre ?? "";
      const salida = consumo.get(nombre) ?? { cantidad: 0, primero: fila };
      salida.cantidad += cantidad;
      if (compararOrden(fila, salida.primero) < 0) salida.primero = fila;
      consumo.set(nombre, salida);
      if (fila.utilId == null) return;
      const producto = demanda.get(fila.utilId) ?? { cantidad: 0, meses: new Set<string>() };
      producto.cantidad += cantidad;
      producto.meses.add(mes);
      demanda.set(fila.utilId, producto);
    },
    resultado(): ResumenMovimientosInicio {
      return {
        meses: [...meses.values()],
        consumo: [...consumo].sort(([, a], [, b]) =>
          b.cantidad - a.cantidad || compararOrden(a.primero, b.primero)).slice(0, 5)
          .map(([name, dato]) => ({ name, consumo: dato.cantidad })),
        demanda: [...demanda].map(([id, valor]) => ({ id, cantidad: valor.cantidad, meses: valor.meses.size })),
      };
    },
  };
}

export function resumirMovimientosInicio(filas: Fila[]) {
  const acumulador = acumularMovimientosInicio();
  filas.forEach(acumulador.agregar);
  return acumulador.resultado();
}

export async function leerResumenMovimientosInicio(cliente: SupabaseClient, anioId: string, signal: AbortSignal) {
  const rpc = await medirLectura('Inicio · resumen SQL', () =>
    cliente.rpc('sigue_resumen_movimientos_inicio', { p_anio_id: anioId }).abortSignal(signal));
  if (!rpc.error) {
    const data = rpc.data as ResumenMovimientosInicio | null;
    if (data && Array.isArray(data.meses) && Array.isArray(data.consumo) && Array.isArray(data.demanda)) {
      return { data, error: null };
    }
    return { data: null, error: { message: 'El resumen del año no está disponible para esta sesión.' } };
  }
  if (rpc.error.code !== 'PGRST202') return { data: null, error: rpc.error };
  if (import.meta.env?.DEV) console.debug('[SIGUE rendimiento]', 'Inicio · respaldo paginado por RPC ausente');

  const acumulador = acumularMovimientosInicio();
  let cursor: string | undefined;
  for (let pagina = 1; !signal.aborted; pagina++) {
    let consulta = cliente.from('movimientos').select('id,tipo,utilId,utilNombre,cantidad,fecha')
      .eq('anio_id', anioId).order('id').limit(250);
    if (cursor !== undefined) consulta = consulta.gt('id', cursor);
    const { data, error } = await medirLectura(`Inicio · movimientos del año, página ${pagina}`,
      () => consulta.abortSignal(signal));
    if (error) return { data: null, error };
    data.forEach(acumulador.agregar);
    if (data.length < 250) return { data: acumulador.resultado(), error: null };
    cursor = data[data.length - 1].id;
  }
  return { data: null, error: { message: 'Consulta cancelada.' } };
}

export function leerMovimientosRecientesInicio(cliente: SupabaseClient, anioId: string, signal: AbortSignal) {
  return cliente.from('movimientos').select('id,tipo,utilNombre,cantidad,fecha,responsable,motivo').eq('anio_id', anioId)
    .order('fecha', { ascending: false }).order('id').limit(5).abortSignal(signal);
}
