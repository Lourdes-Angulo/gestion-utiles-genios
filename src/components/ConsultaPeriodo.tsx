import { useConsultaAnual } from '../context/ConsultaAnualContext';
import { ConsultaDemoPeriodo } from './DemoAniosEscolares';
import ReporteAnual, { type ConsultaEstudiantesDesplegable } from './ReporteAnual';
import RegularizarMatriculas2026 from './RegularizarMatriculas2026';

export default function ConsultaPeriodo({ vista, consultaEstudiantes }: { vista: string; consultaEstudiantes?: ConsultaEstudiantesDesplegable }) {
  const { modo, seleccionado, errorPeriodos } = useConsultaAnual();
  if (modo === 'demo') return <ConsultaDemoPeriodo vista={vista} />;
  if (!seleccionado) return <p role="status" className="p-8 text-slate-600">{errorPeriodos || 'Consulta anual pendiente de integración. No hay períodos registrados disponibles.'}</p>;
  if (['inicio', 'prediccion'].includes(vista)) return <p role="status" className="p-8 text-slate-600">{seleccionado.anio} — {seleccionado.estado}. La consulta anual de este módulo está pendiente de integración.</p>;
  return <div className="space-y-4 overflow-y-auto bg-slate-50 p-4 md:p-8">
    <p className="rounded-xl border bg-white p-4 text-sm text-slate-600">Modo real · {seleccionado.anio} — {seleccionado.estado} · Consulta anual de solo lectura</p>
    {vista === 'estudiantes' && <RegularizarMatriculas2026 />}
    <ReporteAnual key={seleccionado.id} desplegable={vista === 'reportes' ? consultaEstudiantes : undefined} />
  </div>;
}
