import type { ListaUtil, UtilEscolar } from "../types";
import type { PeriodoConsulta } from "./consultaAnual";
import type { RolSIGUE } from "./permisosRoles";

export type NivelMateriales = ListaUtil["nivel"];
export type AsignacionMateriales = { anio_id: string; nivel: NivelMateriales; grado: string };
type PerfilMateriales = { nivel_asignado?: string | null; aula_asignada?: string | null };

export function esRolGlobalMateriales(rol: RolSIGUE | null) {
  return rol === "Administrador" || rol === "Directora" || rol === "Secretaria";
}

export function alcanceMateriales(
  rol: RolSIGUE | null, periodo: PeriodoConsulta | null, asignaciones: AsignacionMateriales[], perfil?: PerfilMateriales,
) {
  const global = esRolGlobalMateriales(rol);
  const anual = asignaciones.find(a => a.anio_id === periodo?.id);
  const vigente = periodo?.estado === "Activo" ? perfil : undefined;
  const nivel = anual?.nivel ?? vigente?.nivel_asignado;
  const grado = anual?.grado ?? vigente?.aula_asignada;
  const asignado = (nivel === "Inicial" || nivel === "Primaria") &&
    (rol === "Auxiliar" || (rol === "Profesora" && Boolean(grado)));
  return { global, asignado, nivel, grado };
}

export function listasDelAlcance(
  listas: ListaUtil[], anio: string, rol: RolSIGUE | null, alcance: ReturnType<typeof alcanceMateriales>, filtroNivel: NivelMateriales | "" = "",
) {
  return listas.filter(lista => String(lista.anioEscolar) === anio &&
    permiteAlcance(rol, alcance, lista.nivel, lista.grado) && (!filtroNivel || lista.nivel === filtroNivel));
}

export function permiteAlcance(rol: RolSIGUE | null, alcance: ReturnType<typeof alcanceMateriales>, nivel: string, grado: string) {
  return alcance.global || (alcance.asignado && nivel === alcance.nivel && (rol === "Auxiliar" || grado === alcance.grado));
}

export function asociacionesMateriales(listas: ListaUtil[]) {
  const asociaciones = new Map<string, Set<string>>();
  for (const lista of listas) {
    for (const { utilId } of lista.items) {
      const grados = asociaciones.get(utilId) ?? new Set<string>();
      grados.add(`${lista.nivel} · ${lista.grado}`);
      asociaciones.set(utilId, grados);
    }
  }
  return asociaciones;
}

export function materialesVisibles(utiles: UtilEscolar[], asociaciones: ReadonlyMap<string, unknown>, catalogoCompleto: boolean) {
  return catalogoCompleto ? utiles : utiles.filter(util => asociaciones.has(util.id));
}
