import { useEffect, useState } from "react";
import { useApp } from "../context/AppContext";
import { fechaAccesoLima } from "../lib/accesosSistema";

const paginaMaxima = 25;
const campo = "mt-1 block w-full rounded-xl border border-slate-200 bg-white p-2 text-sm";
const eventos = ["Inicio verificado", "Cierre verificado", "Solicitud de cierre", "Solicitud por inactividad"];
type Fila = { id: number; codigo: string | null; nombre: string; tipo: string; perfil: string; evento: string; resultado: string; ocurrido_en: string };

export default function HistorialAccesos() {
  const { cliente, rolSesion } = useApp();
  const autorizado = rolSesion === "Administrador" || rolSesion === "Directora";
  const [codigo, setCodigo] = useState("");
  const [tipo, setTipo] = useState("");
  const [evento, setEvento] = useState("");
  const [inicio, setInicio] = useState("");
  const [fin, setFin] = useState("");
  const [pagina, setPagina] = useState(0);
  const [revision, setRevision] = useState(0);
  const [usuarios, setUsuarios] = useState<{ codigo: string; nombre: string }[]>([]);
  const llave = JSON.stringify([codigo, tipo, evento, inicio, fin, pagina, revision]);
  const [resultado, setResultado] = useState<{ llave: string; filas: Fila[]; error?: string }>();
  useEffect(() => {
    if (!autorizado) return;
    const controller = new AbortController();
    void cliente.rpc("sigue_filtro_usuarios_accesos").abortSignal(controller.signal).then(({ data }) => {
      if (!controller.signal.aborted && Array.isArray(data)) setUsuarios(data);
    });
    return () => controller.abort();
  }, [cliente, autorizado]);
  useEffect(() => {
    if (!autorizado) return;
    const controller = new AbortController();
    if (inicio && fin && inicio > fin) return;
    const query = cliente.from("sigue_historial_accesos")
      .select("id,codigo,nombre,tipo,perfil,evento,resultado,ocurrido_en");
    if (codigo) query.eq("codigo", codigo);
    if (tipo) query.eq("tipo", tipo);
    if (evento) query.eq("evento", evento);
    if (inicio) query.gte("ocurrido_en", inicio + "T00:00:00-05:00");
    if (fin) query.lte("ocurrido_en", fin + "T23:59:59.999999-05:00");
    void query.order("ocurrido_en", { ascending: false }).order("id", { ascending: false })
      .range(pagina * paginaMaxima, (pagina + 1) * paginaMaxima).abortSignal(controller.signal)
      .then(({ data, error }) => {
        if (!controller.signal.aborted) setResultado({ llave, filas: (data ?? []) as Fila[],
          error: error ? "No se pudo consultar el historial de accesos." : undefined });
      });
    return () => controller.abort();
  }, [autorizado, cliente, codigo, tipo, evento, inicio, fin, pagina, llave]);
  if (!autorizado) return null;
  const actual = resultado?.llave === llave ? resultado : undefined;
  const filas = actual?.filas ?? [];
  const cambiar = (actualizar: (valor: string) => void, valor: string) => { actualizar(valor); setPagina(0); };
  return <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
    <h2 className="text-lg font-bold text-slate-800">Historial de accesos</h2>
    <div className="grid gap-3 text-sm font-semibold md:grid-cols-3 xl:grid-cols-5">
      <label>Usuario<select className={campo} value={codigo} onChange={e => cambiar(setCodigo, e.target.value)}>
        <option value="">Todos</option>{usuarios.map(u => <option key={u.codigo} value={u.codigo}>{u.nombre} · {u.codigo}</option>)}
      </select></label>
      <label>Tipo de cuenta<select className={campo} value={tipo} onChange={e => cambiar(setTipo, e.target.value)}>
        <option value="">Todos</option><option>Institucional</option><option>Demostración</option>
      </select></label>
      <label>Evento<select className={campo} value={evento} onChange={e => cambiar(setEvento, e.target.value)}>
        <option value="">Todos</option>{eventos.map(valor => <option key={valor}>{valor}</option>)}
      </select></label>
      <label>Desde<input className={campo} type="date" value={inicio} onChange={e => cambiar(setInicio, e.target.value)} /></label>
      <label>Hasta<input className={campo} type="date" value={fin} onChange={e => cambiar(setFin, e.target.value)} /></label>
    </div>
    {inicio && fin && inicio > fin ? <p role="alert">La fecha inicial debe ser anterior o igual a la final.</p>
      : !actual ? <p role="status">Consultando accesos…</p>
      : actual.error ? <p role="alert">{actual.error} <button type="button" className="underline" onClick={() => setRevision(v => v + 1)}>Reintentar</button></p>
      : filas.length === 0 ? <p role="status">No hay accesos para los filtros seleccionados.</p>
      : <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <thead className="bg-slate-50"><tr>{["Usuario", "Fecha y hora (Perú)", "Evento"].map(titulo => <th className="p-3" key={titulo} scope="col">{titulo}</th>)}</tr></thead>
        <tbody className="divide-y divide-slate-100">{filas.slice(0, paginaMaxima).map(fila => <tr key={fila.id}>
          <th scope="row" className="p-3 text-left"><strong>{fila.nombre}</strong><p className="mt-1 text-xs font-normal text-slate-600">{fila.codigo ?? "Sin código"} · {fila.tipo} · {fila.perfil}</p></th>
          <td className="whitespace-nowrap p-3"><time dateTime={fila.ocurrido_en}>{fechaAccesoLima(fila.ocurrido_en)}</time></td>
          <td className="p-3">{fila.evento}<p className="mt-1 text-xs text-slate-600">{fila.resultado}</p></td>
        </tr>)}</tbody>
      </table></div>}
    <div className="flex items-center justify-end gap-3 text-sm">
      <button type="button" disabled={!pagina || !actual} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={() => setPagina(p => p - 1)}>Anterior</button>
      <span>Página {pagina + 1}</span>
      <button type="button" disabled={filas.length <= paginaMaxima} className="rounded-lg border px-3 py-2 disabled:opacity-40" onClick={() => setPagina(p => p + 1)}>Siguiente</button>
    </div>
  </section>;
}