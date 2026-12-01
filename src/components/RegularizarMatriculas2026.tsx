import { useRef, useState } from 'react';
import { useApp } from '../context/AppContext';
import { useConsultaAnual } from '../context/ConsultaAnualContext';
import { operarAnio } from '../lib/aniosEscolares';

type Revision = { anio_id: string; estudiantes: string[] };
type Operacion = Revision & { modo: 'regularizar_2026'; confirmado: true; operacion_id: string };
type Resultado = { creadas: number; omitidas: number; errores: { estudiante_id: string; mensaje: string }[] };

export default function RegularizarMatriculas2026() {
  const { cliente, rolSesion, idSesion, aniosEscolares, estudiantes, recargarDatos } = useApp();
  const { modo } = useConsultaAnual();
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const enCurso = useRef(false);
  if (modo === 'demo' || (rolSesion !== null && rolSesion !== 'Administrador' && rolSesion !== 'Directora')) return null;
  if (!idSesion || !rolSesion) {
    return <p role="alert" className="my-4 text-sm text-rose-700">
      No se pudo verificar el perfil institucional de la sesión para regularizar matrículas. Vuelve a iniciar sesión.
    </p>;
  }
  if (!aniosEscolares.some(anio => anio.anio === 2026 && anio.estado === 'Activo')) return null;

  async function regularizar() {
    if (enCurso.current) return;
    enCurso.current = true;
    setOcupado(true);
    setError('');
    setMensaje('');
    setResultado(null);
    const clave = `sigue:regularizar-matriculas-2026:${idSesion}`;
    try {
      const pendiente = localStorage.getItem(clave);
      let operacion: Operacion;
      if (pendiente) {
        operacion = JSON.parse(pendiente) as Operacion;
        if (!window.confirm(`¿Reintentar la operación confirmada para ${operacion.estudiantes.length} estudiantes de 2026?`)) return;
      } else {
        const { data, error } = await cliente.rpc('sigue_previsualizar_regularizacion_2026');
        if (error) throw new Error(error.message);
        const revision = data as Revision;
        if (revision.estudiantes.length === 0) {
          setMensaje('Hay 0 estudiantes activos sin matrícula en 2026.');
          recargarDatos();
          return;
        }
        if (!window.confirm(`Hay ${revision.estudiantes.length} estudiantes activos sin matrícula en 2026. ¿Crear las matrículas con su nivel y grado actuales?`)) return;
        operacion = { ...revision, modo: 'regularizar_2026', confirmado: true, operacion_id: crypto.randomUUID() };
        localStorage.setItem(clave, JSON.stringify(operacion));
      }
      setResultado(await operarAnio(cliente, 'matricular', operacion) as Resultado);
      localStorage.removeItem(clave);
      recargarDatos();
    } catch (fallo) {
      setError(fallo instanceof Error ? fallo.message : 'No se pudo completar la regularización.');
      recargarDatos();
    } finally {
      enCurso.current = false;
      setOcupado(false);
    }
  }

  return <section className="my-4 space-y-2 rounded-xl border p-4">
    <button type="button" disabled={ocupado} onClick={() => void regularizar()}
      className="rounded-xl bg-emerald-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
      {ocupado ? 'Procesando matrículas…' : 'Regularizar matrículas 2026'}
    </button>
    {mensaje && <p role="status">{mensaje}</p>}
    {error && <p role="alert" className="text-rose-700">{error}</p>}
    {resultado && <div role="status" className="text-sm">
      <p>Matrículas creadas {resultado.creadas} · Omitidas {resultado.omitidas} · Errores {resultado.errores.length}</p>
      {resultado.errores.length > 0 && <ul className="list-disc pl-5 text-rose-700">
        {resultado.errores.map(({ estudiante_id, mensaje }) => {
          const estudiante = estudiantes.find(e => e.id === estudiante_id);
          return <li key={estudiante_id}>{estudiante ? `${estudiante.nombres} ${estudiante.apellidos}` : estudiante_id} · {mensaje}</li>;
        })}
      </ul>}
    </div>}
  </section>;
}
