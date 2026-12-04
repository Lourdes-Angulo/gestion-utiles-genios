import type { SupabaseClient } from "@supabase/supabase-js";

export type PerfilDemo = { codigo: string; nombre: string };
export type EventoAcceso = "Inicio verificado" | "Solicitud de cierre" | "Solicitud por inactividad";

export function leerPerfilDemo(valor: unknown): (PerfilDemo & { aislado: boolean }) | null {
  if (!valor || typeof valor !== "object") return null;
  const datos = valor as Record<string, unknown>;
  if (typeof datos.codigo !== "string" || !/^ING-000[1-5]$/.test(datos.codigo) ||
      typeof datos.nombre !== "string" || !datos.nombre.trim() || typeof datos.aislado !== "boolean") return null;
  return { codigo: datos.codigo, nombre: datos.nombre, aislado: datos.aislado };
}

const formatoLima = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit",
  hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
});

export function fechaAccesoLima(instante: string) {
  const partes = formatoLima.formatToParts(new Date(instante));
  const valor = (tipo: string) => partes.find(parte => parte.type === tipo)?.value ?? "";
  return `${valor("day")}/${valor("month")}/${valor("year")} ${valor("hour")}:${valor("minute")}:${valor("second")}`;
}

export async function registrarAcceso(cliente: SupabaseClient, evento: EventoAcceso) {
  const { error } = await cliente.rpc("sigue_registrar_evento_acceso", { p_evento: evento }).abortSignal(AbortSignal.timeout(1500));
  if (error) throw new Error("No se pudo guardar el evento de acceso.");
}