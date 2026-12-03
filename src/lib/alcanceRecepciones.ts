import { esRolGlobalMateriales, permiteAlcance, type alcanceMateriales, type NivelMateriales } from "./alcanceMateriales.ts";
import type { Matricula } from "./aniosEscolares.ts";
import type { RolSIGUE } from "./permisosRoles.ts";
import type { Estudiante, ListaUtil, Movimiento, Recepcion } from "../types.ts";

export type FiltrosRecepcion = { nivel: NivelMateriales | ""; grado: string; estado: Recepcion["estado"] | "" };
export const filtrosIniciales: FiltrosRecepcion = { nivel: "", grado: "", estado: "" };
export const gradosPorNivel = {
  Inicial: ["3 años", "4 años", "5 años"],
  Primaria: ["1er Grado", "2do Grado", "3er Grado", "4to Grado", "5to Grado", "6to Grado"],
};

// La RPC desplegada autoriza escrituras por el perfil vigente, no por la
// asignación anual usada para la lectura histórica.
export function permiteRegistrarRecepcion(rol: RolSIGUE | null,
  perfil: { nivel_asignado?: string | null; aula_asignada?: string | null } | undefined,
  nivel: string, grado: string,
) {
  return esRolGlobalMateriales(rol) || (perfil?.nivel_asignado === nivel &&
    (rol === "Auxiliar" || (rol === "Profesora" && perfil.aula_asignada === grado)));
}

export function filasRecepcion(
  anioId: string, rol: RolSIGUE | null, alcance: ReturnType<typeof alcanceMateriales>, filtros: FiltrosRecepcion,
  matriculas: Matricula[], recepciones: Recepcion[], fichas: Estudiante[], listasDelAnio: ListaUtil[],
  nombresAutorizados?: ReadonlyMap<string, string>,
) {
  const porMatricula = new Map(recepciones.filter(r => r.anio_id === anioId && r.matricula_id).map(r => [r.matricula_id, r]));
  const porId = new Map(fichas.map(e => [e.id, e]));
  const porAula = new Map(listasDelAnio.map(l => [`${l.nivel}/${l.grado}`, l]));
  const matriculasVisibles = new Map(matriculas.map(m => [m.id, m]));
  // La consulta de recepciones ya pasó por su propia RLS. Si la matrícula no
  // se devolvió por separado, se usan el nivel y grado validados al registrar.
  const registrosDeRecepcion: Matricula[] = [];
  for (const [id, r] of porMatricula) {
    if (!id || matriculasVisibles.has(id) || !r.estudianteId || !r.grado ||
        (r.nivel !== "Inicial" && r.nivel !== "Primaria")) continue;
    registrosDeRecepcion.push({ id, anio_id: anioId, estudiante_id: r.estudianteId, nivel: r.nivel, grado: r.grado });
  }
  return [...matriculas, ...registrosDeRecepcion].filter(m => m.anio_id === anioId && permiteAlcance(rol, alcance, m.nivel, m.grado)
    && (!filtros.nivel || filtros.nivel === m.nivel) && (!filtros.grado || filtros.grado === m.grado)).flatMap(m => {
      const ficha = porId.get(m.estudiante_id);
      const registrada = porMatricula.get(m.id);
      const recepcion = registrada?.estudianteId === m.estudiante_id ? registrada : undefined;
      const lista = porAula.get(`${m.nivel}/${m.grado}`);
      const estado = recepcion?.estado ?? (lista?.items.length ? "Pendiente" : "Sin lista");
      if (filtros.estado && estado !== filtros.estado) return [];
      const items = recepcion?.items ?? lista?.items.map(i => ({
        ...i, cantidadEsperada: i.cantidadRequerida, cantidadEntregada: 0,
      })) ?? [];
      return [{
        id: m.id, estudianteId: m.estudiante_id, codigo: ficha?.codigo, nivel: m.nivel, grado: m.grado, lista, recepcion, estado,
        estudiante: recepcion?.estudianteNombre || nombresAutorizados?.get(m.estudiante_id)
          || (ficha ? `${ficha.nombres} ${ficha.apellidos}`.trim() : m.estudiante_id),
        entregadoPor: recepcion?.entregadoPor || "No registrado",
        fecha: recepcion?.fechaRecepcion || "Sin entrega",
        utiles: items.map(i => ({ nombre: i.utilNombre, faltan: i.cantidadEsperada - i.cantidadEntregada })).filter(i => i.faltan > 0),
      }];
    });
}

export type FilaRecepcion = ReturnType<typeof filasRecepcion>[number];

export function resumenEntregas(filas: FilaRecepcion[]) {
  const totales = { Completo: 0, Incompleto: 0, Pendiente: 0, "Sin lista": 0 };
  for (const fila of filas) totales[fila.estado]++;
  return totales;
}

export function movimientosDelReporte(movimientos: Movimiento[], anioId: string, filas: FilaRecepcion[], institucional: boolean) {
  const ids = new Set(filas.filter(f => f.recepcion).map(f => f.id));
  return movimientos.filter(m => m.anio_id === anioId && (institucional || (
    m.tipo === "Entrada" && ids.has(/^Recepción de útiles · matrícula (\S+)$/.exec(m.motivo)?.[1] ?? "")
  )));
}

export function filasCsvRecepciones(filas: FilaRecepcion[], anio: number) {
  return filas.map(f => [String(anio), f.estudiante, f.nivel, f.grado, f.estado]);
}

export function filasPdfEntregas(filas: FilaRecepcion[]) {
  return filas.map(f => [f.estudiante, f.entregadoPor, f.nivel, f.grado, f.fecha, f.estado]);
}
