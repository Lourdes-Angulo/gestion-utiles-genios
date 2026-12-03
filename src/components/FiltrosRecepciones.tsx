import type { useAlcanceRecepciones } from "../lib/useAlcanceRecepciones";
import type { FiltrosRecepcion } from "../lib/alcanceRecepciones";

export default function FiltrosRecepciones({ datos, mostrarEstado = true }: {
  datos: ReturnType<typeof useAlcanceRecepciones>; mostrarEstado?: boolean;
}) {
  const { rol, alcance, seleccionado, seleccionar, periodos, filtros, setFiltros, grados, consultaRecepciones } = datos;
  const campo = "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700";
  return <section className="space-y-3 rounded-2xl border border-emerald-100 bg-white p-4">
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className="text-sm font-semibold text-emerald-900">Año escolar
        <select className={campo} value={seleccionado?.id ?? ""} onChange={e => seleccionar(e.target.value)} disabled={!periodos.length}>
          {!periodos.length && <option value="">Sin períodos disponibles</option>}
          {periodos.map(p => <option key={p.id} value={p.id}>{p.anio} · {p.estado}</option>)}
        </select>
      </label>
      {alcance.global && <label className="text-sm font-semibold text-emerald-900">Nivel
        <select className={campo} value={filtros.nivel} onChange={e => setFiltros({ ...filtros, nivel: e.target.value as FiltrosRecepcion["nivel"], grado: "" })}>
          <option value="">Todos</option><option>Inicial</option><option>Primaria</option>
        </select>
      </label>}
      {(alcance.global || (rol === "Auxiliar" && alcance.asignado)) && <label className="text-sm font-semibold text-emerald-900">Grado
        <select className={campo} value={filtros.grado} onChange={e => setFiltros({ ...filtros, grado: e.target.value })}>
          <option value="">Todos</option>{grados.map(g => <option key={g}>{g}</option>)}
        </select>
      </label>}
      {mostrarEstado && <label className="text-sm font-semibold text-emerald-900">Estado de recepción
        <select className={campo} value={filtros.estado} onChange={e => setFiltros({ ...filtros, estado: e.target.value as FiltrosRecepcion["estado"] })}>
          <option value="">Todos</option><option>Pendiente</option><option>Incompleto</option><option>Completo</option>
        </select>
      </label>}
    </div>
    {!alcance.global && alcance.asignado && <p className="text-sm text-emerald-800">{alcance.nivel}{rol === "Profesora" ? ` · ${alcance.grado}` : ""}</p>}
    {seleccionado && seleccionado.estado !== "Activo" && <p className="text-sm text-slate-600">Consulta de solo lectura</p>}
    {consultaRecepciones.error ? <p role="alert" className="text-sm text-rose-700">No se pudieron consultar las recepciones. {consultaRecepciones.error}</p>
      : !consultaRecepciones.lista ? <p role="status" className="text-sm text-slate-600">Cargando recepciones…</p>
        : !alcance.global && !alcance.asignado && <p role="status" className="text-sm text-slate-600">Tu perfil no tiene una asignación para este año escolar.</p>}
  </section>;
}
