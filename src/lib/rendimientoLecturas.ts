import type { SupabaseClient } from '@supabase/supabase-js';
export async function medirLectura<T>(etapa: string, ejecutar: () => PromiseLike<T>): Promise<T> {
  const inicio = performance.now();
  try {
    return await ejecutar();
  } finally {
    if (import.meta.env?.DEV) {
      console.debug("[SIGUE rendimiento]", etapa, Math.round(performance.now() - inicio), "ms");
    }
  }
}
export async function leerFilasInstitucionales(cliente: SupabaseClient, tabla: string, signal: AbortSignal, porFecha = false) {
  const filas = [];
  const tamano = 250;
  for (let inicio = 0; !signal.aborted; inicio += tamano) {
    const consulta = cliente.from(tabla).select("*");
    if (porFecha) consulta.order("fecha", { ascending: false });
    const { data, error } = await consulta.order("id").range(inicio, inicio + tamano - 1).abortSignal(signal);
    if (error) return { data: null, error };
    filas.push(...data);
    if (data.length < tamano) break;
  }
  return { data: filas, error: null };
}