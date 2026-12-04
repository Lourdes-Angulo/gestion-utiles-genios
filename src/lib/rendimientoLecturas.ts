import type { SupabaseClient } from '@supabase/supabase-js';
export async function medirLectura<T>(etapa: string, ejecutar: () => PromiseLike<T>): Promise<T> {
  const inicio = performance.now();
  let fallo: unknown;
  try {
    const resultado = await ejecutar();
    if (resultado && typeof resultado === "object" && "error" in resultado) fallo = resultado.error;
    return resultado;
  } catch (error) {
    fallo = error;
    throw error;
  } finally {
    if (import.meta.env?.DEV) {
      const codigo = fallo && typeof fallo === "object" && "code" in fallo ? fallo.code : undefined;
      const estado = typeof codigo === "string" && /^[A-Z0-9]{5,9}$/.test(codigo)
        ? codigo : fallo ? "error" : "ok";
      console.debug("[SIGUE rendimiento]", etapa, Math.round(performance.now() - inicio), "ms", estado);
    }
  }
}
export async function leerFilasInstitucionales(cliente: SupabaseClient, tabla: string, signal: AbortSignal, porFecha = false,
  alcance?: { columnas: string; anioId: string },
) {
  const filas = [];
  const tamano = 250;
  for (let inicio = 0; !signal.aborted; inicio += tamano) {
    const consulta = cliente.from(tabla).select(alcance?.columnas ?? "*");
    if (alcance) consulta.eq("anio_id", alcance.anioId);
    if (porFecha) consulta.order("fecha", { ascending: false });
    const { data, error } = await medirLectura(`${tabla} página ${inicio / tamano + 1}`, () =>
      consulta.order("id").range(inicio, inicio + tamano - 1).abortSignal(signal));
    if (error) return { data: null, error };
    filas.push(...data);
    if (data.length < tamano) break;
  }
  return { data: filas, error: null };
}