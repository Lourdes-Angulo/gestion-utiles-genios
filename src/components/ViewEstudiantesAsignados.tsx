import { useAlcanceRecepciones } from "../lib/useAlcanceRecepciones";
import FiltrosRecepciones from "./FiltrosRecepciones";

export default function ViewEstudiantesAsignados({ onVerLista }: { onVerLista: (id: string) => void }) {
  const datos = useAlcanceRecepciones();
  return <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50 p-4 md:p-8">
    <FiltrosRecepciones datos={datos} mostrarEstado={false} />
    <section className="overflow-x-auto rounded-2xl border border-emerald-100 bg-white p-4">
      <h2 className="font-semibold text-emerald-900">Estudiantes de tu asignación</h2>
      {datos.filas.length ? <table className="mt-3 w-full text-left text-sm">
        <thead><tr>{["Estudiante", "Nivel", "Grado", "Recepción"].map(columna => <th key={columna} scope="col" className="p-2">{columna}</th>)}</tr></thead>
        <tbody>{datos.filas.map(f => <tr key={f.id} className="border-t">
          <td className="p-2">{f.estudiante}</td><td className="p-2">{f.nivel}</td><td className="p-2">{f.grado}</td>
          <td className="p-2"><button type="button" className="font-semibold text-emerald-800 underline" onClick={() => onVerLista(f.estudianteId)}>{f.estado}</button></td>
        </tr>)}</tbody>
      </table> : datos.consultaRecepciones.lista && !datos.consultaRecepciones.error &&
        <p role="status" className="mt-3 text-sm text-slate-600">No hay estudiantes para los filtros seleccionados.</p>}
    </section>
  </div>;
}
