import { useRef, useState } from "react";
import { CheckCircle2, Clock3, Eye, GraduationCap, LockKeyhole, Search, X } from "lucide-react";
import { filtrosIniciales, resumenEntregas, type FilaRecepcion } from "../lib/alcanceRecepciones";
import { useAlcanceRecepciones } from "../lib/useAlcanceRecepciones";
import FiltrosRecepciones from "./FiltrosRecepciones";

const porPagina = 12;
const formato = new Intl.NumberFormat("es-PE");
const boton = "rounded-xl border border-slate-200 px-3 py-2 font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-40";
const normalizar = (texto: string) => texto.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-PE");
const colores = {
  Completo: "bg-emerald-100 text-emerald-900",
  Incompleto: "bg-amber-100 text-amber-900",
  Pendiente: "bg-sky-100 text-sky-900",
  "Sin lista": "bg-slate-100 text-slate-700",
};

export default function ViewEstudiantesAsignados() {
  const datos = useAlcanceRecepciones();
  return <DirectorioAsignado key={JSON.stringify([datos.rol, datos.seleccionado?.id, datos.alcance.nivel, datos.alcance.grado])} datos={datos} />;
}

function DirectorioAsignado({ datos }: { datos: ReturnType<typeof useAlcanceRecepciones> }) {
  const [busqueda, setBusqueda] = useState("");
  const [filtros, setFiltros] = useState(filtrosIniciales);
  const [pagina, setPagina] = useState(0);
  const [fichaId, setFichaId] = useState<string>();
  const dialogo = useRef<HTMLDialogElement>(null);
  const filas = datos.filas;
  const ficha = filas.find(fila => fila.id === fichaId);
  const totales = resumenEntregas(filas);
  const disponible = datos.consultaRecepciones.lista && !datos.consultaRecepciones.error && !!datos.seleccionado && datos.alcance.asignado;
  const indicadores = [
    { titulo: "Estudiantes matriculados", total: filas.length, Icono: GraduationCap },
    { titulo: "Recepciones completas", total: totales.Completo, Icono: CheckCircle2 },
    { titulo: "Recepciones incompletas", total: totales.Incompleto, Icono: Clock3 },
    { titulo: "Recepciones pendientes", total: totales.Pendiente, Icono: Clock3 },
  ];
  const coincidencias = filas.filter(fila =>
    (!filtros.grado || fila.grado === filtros.grado) &&
    (!filtros.estado || fila.estado === filtros.estado) &&
    normalizar([fila.estudiante, fila.codigo].filter(Boolean).join(" ")).includes(normalizar(busqueda.trim()))
  ).sort((a, b) => a.estudiante.localeCompare(b.estudiante, "es") || a.id.localeCompare(b.id));
  const ultima = Math.max(0, Math.ceil(coincidencias.length / porPagina) - 1);
  const actual = Math.min(pagina, ultima);
  const inicio = actual * porPagina;
  const visibles = coincidencias.slice(inicio, inicio + porPagina);

  return <div className="min-w-0 flex-1 space-y-5 overflow-y-auto bg-slate-50 p-4 md:p-8">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span className="rounded-2xl bg-emerald-100 p-3 text-emerald-800"><GraduationCap aria-hidden="true" /></span>
        <div><h1 className="text-2xl font-bold text-emerald-950 md:text-3xl">Estudiantes</h1>
          <p className="text-sm text-slate-600">Directorio de tu asignación{datos.seleccionado ? ` · ${datos.seleccionado.anio}` : ""}</p></div>
      </div>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-100 bg-white px-3 py-1.5 text-xs font-semibold text-emerald-900">
        <LockKeyhole size={14} aria-hidden="true" /> Solo lectura
      </span>
    </header>
    <section aria-label="Resumen de estudiantes" className="grid grid-cols-2 gap-3 xl:grid-cols-4">
      {indicadores.map(({ titulo, total, Icono }) => <article key={titulo} className="rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm">
        <Icono className="mb-2 text-emerald-700" size={19} aria-hidden="true" />
        <p className="text-xs font-semibold text-slate-600 sm:text-sm">{titulo}</p>
        <p className="text-2xl font-bold text-emerald-950">{disponible ? formato.format(total) : "—"}</p>
      </article>)}
    </section>
    <FiltrosRecepciones datos={{ ...datos, filtros, setFiltros: nuevos => {
      setFiltros(nuevos);
      setPagina(0);
    } }} />
    <section className="rounded-2xl border border-emerald-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-100 p-4">
        <h2 className="text-lg font-bold text-emerald-950">Directorio de estudiantes</h2>
        <div className="flex flex-wrap items-end gap-2">
          <label className="text-sm font-semibold text-slate-700">Buscar por nombre o código
            <span className="mt-1 flex items-center gap-2 rounded-xl border border-slate-200 px-3 text-emerald-800">
              <Search size={16} aria-hidden="true" /><input type="search" className="min-w-0 py-2 text-slate-700 outline-none focus-visible:underline"
                value={busqueda} onChange={evento => { setBusqueda(evento.target.value); setPagina(0); }} />
            </span>
          </label>
          {(busqueda || filtros.grado || filtros.estado) && <button type="button" className={boton}
            onClick={() => { setFiltros(filtrosIniciales); setBusqueda(""); setPagina(0); }}>Limpiar filtros</button>}
        </div>
      </div>
      {visibles.length ? <div className="overflow-x-auto" role="region" aria-label="Tabla de estudiantes" tabIndex={0}>
        <table className="min-w-full text-left text-sm">
          <thead className="bg-emerald-50 text-emerald-950"><tr>{["Código", "Estudiante", "Nivel", "Grado", "Estado de recepción", "Acción"]
            .map(columna => <th key={columna} scope="col" className="whitespace-nowrap px-4 py-3">{columna}</th>)}</tr></thead>
          <tbody className="divide-y divide-slate-100">{visibles.map(fila => <tr key={fila.id} className="hover:bg-emerald-50/60">
            <td className="whitespace-nowrap px-4 py-3 font-semibold text-emerald-800">{fila.codigo || "—"}</td>
            <th scope="row" className="min-w-40 px-4 py-3 font-semibold text-slate-800">{fila.estudiante}</th>
            <td className="px-4 py-3">{fila.nivel}</td><td className="whitespace-nowrap px-4 py-3">{fila.grado}</td>
            <td className="px-4 py-3"><Estado fila={fila} /></td>
            <td className="px-4 py-3"><button type="button" className={`${boton} inline-flex items-center gap-1 whitespace-nowrap`}
              aria-label={`Ver ficha de ${fila.estudiante}`} onClick={() => { setFichaId(fila.id); dialogo.current?.showModal(); }}>
              <Eye size={16} aria-hidden="true" />Ver ficha</button></td>
          </tr>)}</tbody>
        </table>
      </div> : disponible && <p role="status" className="p-5 text-sm text-slate-600">No hay estudiantes para los filtros seleccionados.</p>}
      {(disponible || visibles.length > 0) && <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 p-4 text-sm text-slate-600">
        <p aria-live="polite">Mostrando {visibles.length ? inicio + 1 : 0}–{inicio + visibles.length} de {formato.format(coincidencias.length)} {disponible ? "estudiantes" : "resultados disponibles"}</p>
        <div className="flex items-center gap-2">
          <button type="button" className={boton} disabled={actual === 0} onClick={() => setPagina(actual - 1)}>Anterior</button>
          <span>{actual + 1} / {ultima + 1}</span>
          <button type="button" className={boton} disabled={actual === ultima} onClick={() => setPagina(actual + 1)}>Siguiente</button>
        </div>
      </footer>}
    </section>
    <dialog ref={dialogo} aria-labelledby="ficha-asignada" onClose={() => setFichaId(undefined)}
      className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-emerald-100 bg-white p-5 text-slate-800 shadow-xl backdrop:bg-slate-900/40">
      <header className="mb-4 flex items-center justify-between gap-2">
        <h2 id="ficha-asignada" className="text-lg font-bold text-emerald-950">Ficha de estudiante</h2>
        <button type="button" className={boton} aria-label="Cerrar ficha" onClick={() => dialogo.current?.close()}><X size={17} /></button>
      </header>
      {ficha ? <dl className="grid grid-cols-2 gap-4 text-sm">
        <div className="col-span-2"><dt className="text-slate-600">Estudiante</dt><dd className="font-semibold">{ficha.estudiante}</dd></div>
        <div><dt className="text-slate-600">Código institucional</dt><dd>{ficha.codigo || "No disponible"}</dd></div>
        <div><dt className="text-slate-600">Año escolar</dt><dd>{datos.seleccionado?.anio}</dd></div>
        <div><dt className="text-slate-600">Nivel</dt><dd>{ficha.nivel}</dd></div>
        <div><dt className="text-slate-600">Grado</dt><dd>{ficha.grado}</dd></div>
        <div className="col-span-2"><dt className="mb-1 text-slate-600">Estado de recepción</dt><dd><Estado fila={ficha} /></dd></div>
      </dl> : <p role="status">La ficha ya no está disponible para esta asignación.</p>}
    </dialog>
  </div>;
}

function Estado({ fila }: { fila: FilaRecepcion }) {
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${colores[fila.estado]}`}>{fila.estado}</span>;
}