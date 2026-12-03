import { useEffect, useState } from "react";
import { useApp } from "../context/AppContext";
import { useConsultaAnual } from "../context/ConsultaAnualContext";
import { alcanceMateriales, listasDelAlcance } from "./alcanceMateriales";
import { filasRecepcion, filtrosIniciales, gradosPorNivel } from "./alcanceRecepciones";

export function useAlcanceRecepciones() {
  const { cliente, rolSesion: rol, idSesion, usuarioActivo, asignacionesMateriales, listas, matriculas,
    estudiantes, recepcionesAnuales, consultaRecepciones } = useApp();
  const { seleccionado, seleccionar, periodos } = useConsultaAnual();
  const [filtros, setFiltros] = useState(filtrosIniciales);
  const anioId = seleccionado?.id;
  const historico = seleccionado?.estado === "Cerrado";
  const [nombres, setNombres] = useState<{ anioId: string; sesion: string; datos: Map<string, string> }>();
  useEffect(() => {
    if (!anioId || !idSesion || !historico) return;
    let vigente = true;
    async function cargar() {
      const datos = new Map<string, string>();
      for (let inicio = 0; vigente; inicio += 250) {
        const { data, error } = await cliente.rpc("sigue_nombres_matriculas", { p_anio_id: anioId })
          .order("estudiante_id").range(inicio, inicio + 249);
        if (error) { console.error("No se pudieron consultar los nombres del período:", error.message); return; }
        for (const fila of data ?? []) if (fila.nombre) datos.set(fila.estudiante_id, fila.nombre);
        if ((data?.length ?? 0) < 250) break;
      }
      if (vigente) setNombres({ anioId, sesion: idSesion, datos });
    }
    void cargar();
    return () => { vigente = false; };
  }, [anioId, cliente, historico, idSesion]);
  const alcance = alcanceMateriales(rol, seleccionado, asignacionesMateriales, usuarioActivo.id === idSesion ? usuarioActivo : undefined);
  const nivel = alcance.global ? filtros.nivel : "";
  const nivelGrados = alcance.global ? nivel : alcance.nivel;
  const grados = nivelGrados === "Inicial" || nivelGrados === "Primaria"
    ? gradosPorNivel[nivelGrados] : [...gradosPorNivel.Inicial, ...gradosPorNivel.Primaria];
  const grado = rol !== "Profesora" && grados.includes(filtros.grado) ? filtros.grado : "";
  const efectivos = { nivel, grado, estado: filtros.estado };
  const listasDelPeriodo = listasDelAlcance(listas, String(seleccionado?.anio ?? ""), rol, alcance);
  const filasConsultadas = seleccionado && consultaRecepciones.lista && (!consultaRecepciones.error || consultaRecepciones.recepcionesDisponibles)
    ? filasRecepcion(seleccionado.id, rol, alcance, efectivos, matriculas, recepcionesAnuales, estudiantes, listasDelPeriodo,
      nombres?.anioId === anioId && nombres?.sesion === idSesion ? nombres?.datos : undefined) : [];
  const filas = consultaRecepciones.error ? filasConsultadas.filter(fila => fila.recepcion) : filasConsultadas;
  return { rol, alcance, seleccionado, seleccionar, periodos, filtros: efectivos, setFiltros, grados, filas, listasDelPeriodo, consultaRecepciones };
}
