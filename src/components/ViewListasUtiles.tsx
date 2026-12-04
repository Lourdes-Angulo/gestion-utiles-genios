import React, { useState, useRef, useEffect } from "react";

import { useApp } from "../context/AppContext";
import { useConsultaAnual } from '../context/ConsultaAnualContext';
import { alcanceMateriales, asociacionesMateriales, listasDelAlcance, type NivelMateriales } from "../lib/alcanceMateriales";

import { ListaUtil } from "../types";

import {

  ClipboardList,

  Plus,

  Trash2,

  BookOpen,

  Calendar,

  GraduationCap,

  Sparkles,

  Check,

  X,

  PlusCircle

} from "lucide-react";





// Combobox: campo con búsqueda por texto + lista desplegable de útiles
function UtilCombobox({

  utiles,

  value,

  onChange

}: {

  utiles: { id: string; nombre: string; unidadMedida: string }[];

  value: string;

  onChange: (id: string) => void;

}) {

  const [abierto, setAbierto] = useState(false);

  const [busqueda, setBusqueda] = useState("");

  const ref = useRef<HTMLDivElement>(null);



  const seleccionado = utiles.find(u => u.id === value);

  const filtrados = utiles.filter(u =>

    u.nombre.toLowerCase().includes(busqueda.toLowerCase())

  );



  useEffect(() => {

    const handler = (e: MouseEvent) => {

      if (ref.current && !ref.current.contains(e.target as Node)) {

        setAbierto(false);

      }

    };

    document.addEventListener("mousedown", handler);

    return () => document.removeEventListener("mousedown", handler);

  }, []);



  return (

    <div ref={ref} className="relative">

      <input

        type="text"

        value={abierto ? busqueda : (seleccionado ? `${seleccionado.nombre} (${seleccionado.unidadMedida})` : "")}

        onChange={(e) => { setBusqueda(e.target.value); setAbierto(true); }}

        onFocus={() => { setBusqueda(""); setAbierto(true); }}

        placeholder="Seleccionar útil..."

        className="w-full bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 py-1.5 px-2.5 focus:outline-none focus:border-emerald-500"

      />

      {abierto && (

        <div className="absolute z-30 mt-1 w-full max-h-44 overflow-y-auto bg-white border border-slate-200 rounded-xl shadow-lg">

          {filtrados.length > 0 ? (

            filtrados.map(u => (

              <button

                type="button"

                key={u.id}

                onClick={() => { onChange(u.id); setAbierto(false); setBusqueda(""); }}

                className="w-full text-left px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-emerald-50"

              >

                {u.nombre} ({u.unidadMedida})

              </button>

            ))

          ) : (

            <div className="px-3 py-2 text-xs text-slate-400 font-semibold">No se encontró ningún útil.</div>

          )}

        </div>

      )}

    </div>

  );

}



export default function ViewListasUtiles() {

  const {

    listas,

    utiles,

    guardarListaUtil,

    eliminarListaUtil,

    estudiantes,

    usuarioActivo,
    idSesion,
    rolSesion: rol,
    asignacionesMateriales,

    configuracionColegio,
    aniosEscolares,
    matriculas

  } = useApp();



  const [filtroNivel, setFiltroNivel] = useState<"" | NivelMateriales>("");
  const { seleccionado, seleccionar } = useConsultaAnual();
  const perfil = usuarioActivo.id === idSesion ? usuarioActivo : undefined;
  const alcance = alcanceMateriales(rol, seleccionado, asignacionesMateriales, perfil);
  const { nivel: nivelAsignado, grado: aulaAsignada } = alcance;
  const anioConsulta = String(seleccionado?.anio ?? configuracionColegio.anioEscolar ?? '');
  const setFiltroAnio = (anio: string) => {
    const periodo = aniosEscolares.find(a => String(a.anio) === anio);
    if (periodo) seleccionar(periodo.id);
  };
  const { soloLecturaDemo } = useApp();
  const soloLectura = soloLecturaDemo || !!seleccionado && seleccionado.estado !== "Activo";
  const listasFiltradas = listasDelAlcance(listas, anioConsulta, rol, alcance, filtroNivel);
  const [listaSeleccionadaId, setListaSeleccionadaId] = useState<string | null>(null);
  const listaSeleccionada = listasFiltradas.find(l => l.id === listaSeleccionadaId) ?? listasFiltradas[0];
  const materialesDeSusListas = asociacionesMateriales(listasFiltradas);
  const materialesYaVinculados = asociacionesMateriales(listas);
  const materialesFormulario = rol === "Profesora" ? utiles.filter(u =>
    materialesDeSusListas.has(u.id) ||
    (!!idSesion && u.alta_docente_por === idSesion && u.alta_docente_anio === seleccionado?.id && !materialesYaVinculados.has(u.id))
  ) : utiles;

  const [mostrarModalCrear, setMostrarModalCrear] = useState(false);
  const [editandoListaId, setEditandoListaId] = useState<string | null>(null);

  const [formNivel, setFormNivel] = useState<"Inicial" | "Primaria">("Primaria");

  const [formGrado, setFormGrado] = useState("1er Grado");

  const [formAnio, setFormAnio] = useState(configuracionColegio.anioEscolar);

  const [itemsForm, setItemsForm] = useState<{ utilId: string; cantidadRequerida: number }[]>([]);



  const [mensajeExito, setMensajeExito] = useState("");



  const puedeGestionar = !soloLectura && (
    rol === "Administrador" || rol === "Secretaria" ||
    (rol === "Profesora" && alcance.asignado && nivelAsignado === perfil?.nivel_asignado && aulaAsignada === perfil?.aula_asignada)
  );
  const esAdmin = rol === "Administrador";



  const handleAbrirCrear = () => {
    if (!puedeGestionar) return;

    setFormNivel(rol === "Profesora" && nivelAsignado === "Inicial" ? "Inicial" : "Primaria");

    setFormGrado(rol === "Profesora" ? (aulaAsignada || "3 años") : "1er Grado");

    setFormAnio(anioConsulta);

    const existente = rol === "Profesora"
      ? listasFiltradas[0]
      : null;
    setItemsForm(existente ? existente.items.map(item => ({ utilId: item.utilId, cantidadRequerida: item.cantidadRequerida })) : [{ utilId: "", cantidadRequerida: 1 }]);

    setMostrarModalCrear(true);

  };



  // Editar una lista ya existente: cargar sus productos y cantidades actuales.
  const handleAbrirEdicion = (lista: ListaUtil) => {
    if (!puedeGestionar) return;
    if (rol === "Profesora" &&
       (lista.nivel !== nivelAsignado || lista.grado !== aulaAsignada)) return;
    setEditandoListaId(lista.id);
    setFormNivel(lista.nivel as "Inicial" | "Primaria");
    setFormGrado(lista.grado);
    setFormAnio(lista.anioEscolar);
    setItemsForm(lista.items.map(item => ({
      utilId: item.utilId,
      cantidadRequerida: item.cantidadRequerida
    })));
    setMostrarModalCrear(true);
  };

  const handleAgregarItemForm = () => {

    setItemsForm(prev => [...prev, { utilId: "", cantidadRequerida: 1 }]);

  };



  const handleQuitarItemForm = (idx: number) => {

    setItemsForm(prev => prev.filter((_, i) => i !== idx));

  };



  const handleCambiarItemForm = (idx: number, campo: "utilId" | "cantidadRequerida", valor: any) => {

    setItemsForm(prev => prev.map((item, i) => {

      if (i === idx) {

        return {

          ...item,

          [campo]: campo === "cantidadRequerida" ? Number(valor) : valor

        };

      }

      return item;

    }));

  };



  const [guardandoLista, setGuardandoLista] = useState(false);

  const handleGuardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeGestionar || guardandoLista) return;
    if (rol === "Profesora" && (!nivelAsignado || !aulaAsignada || formNivel !== nivelAsignado || formGrado !== aulaAsignada)) {
      alert("Solo puedes gestionar la lista de tu aula asignada.");
      return;
    }
    if (itemsForm.length === 0 || itemsForm.some(it => !it.utilId || !Number.isInteger(it.cantidadRequerida) || it.cantidadRequerida <= 0)) {
      alert("Agrega materiales válidos con cantidades enteras mayores a cero.");
      return;
    }
    if (new Set(itemsForm.map(it => it.utilId)).size !== itemsForm.length) {
      alert("No repitas el mismo material en la lista.");
      return;
    }
    const listaItems = itemsForm.map(it => {
      const utilObj = materialesFormulario.find(u => u.id === it.utilId);
      return { utilId: it.utilId, utilNombre: utilObj?.nombre ?? "Material no encontrado", cantidadRequerida: it.cantidadRequerida };
    });
    if (listaItems.some(it => it.utilNombre === "Material no encontrado")) {
      alert("Uno de los materiales ya no está disponible en el catálogo.");
      return;
    }
    const existente = listas.find(l => l.grado === formGrado && l.nivel === formNivel && l.anioEscolar === formAnio);
    if (!editandoListaId && existente) {
      alert("Ya existe una lista para ese nivel, grado y año. Selecciónala y usa 'Editar esta lista'.");
      return;
    }
    if (editandoListaId && existente && existente.id !== editandoListaId) {
      alert("Ya existe otra lista para ese nivel, grado y año.");
      return;
    }
    const nuevaLista: ListaUtil = {
      id: editandoListaId ?? crypto.randomUUID(),
      anioEscolar: formAnio,
      nivel: formNivel,
      grado: formGrado,
      items: listaItems
    };
    setGuardandoLista(true);
    try {
      await guardarListaUtil(nuevaLista);
      setMostrarModalCrear(false);
      setMensajeExito("Lista guardada correctamente en Supabase.");
      setTimeout(() => setMensajeExito(""), 4000);
    } catch (err) {
      alert(err instanceof Error ? err.message : "No se pudo guardar la lista.");
    } finally {
      setGuardandoLista(false);
    }
  };

  // Get total students enrolled in this selected grade
  const getAlumnosEnGrado = (grado: string) => {

    if (aniosEscolares.length) return matriculas.filter(m => m.grado === grado && m.anio_id === aniosEscolares.find(a => String(a.anio) === anioConsulta)?.id).length;
    return estudiantes.filter(e => e.grado === grado && e.estado === "Activo").length;

  };



  return (

    <div className={`flex-1 p-4 md:p-8 bg-[#f0f4f8] ${mostrarModalCrear && puedeGestionar ? "overflow-hidden" : "overflow-y-auto"}`}>

      <div inert={mostrarModalCrear && puedeGestionar} className="space-y-6">


      {mensajeExito && (

        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 p-4 rounded-xl flex items-center gap-3 shadow-xs animate-fade-in">

          <ClipboardList className="w-5 h-5 text-emerald-600" />

          <span className="text-xs font-bold">{mensajeExito}</span>

        </div>

      )}



      {/* Header filter & List Actions */}

      <div className="glass-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">

        <div className="flex items-center gap-3">

          <Calendar className="w-5 h-5 text-emerald-600 shrink-0" />

          <div>

            <h4 className="font-bold text-slate-800 text-sm">Año escolar {anioConsulta}{soloLectura ? " · Solo lectura" : ""}</h4>
            {aniosEscolares.length > 0 && <select aria-label="Año de las listas" value={anioConsulta} onChange={e => setFiltroAnio(e.target.value)} className="mt-2 rounded-xl border p-2 text-sm">{aniosEscolares.map(a => <option key={a.id} value={a.anio}>{a.anio} · {a.estado}</option>)}</select>}

            <p className="text-[11px] text-slate-400 mt-0.5">Listas vigentes y cantidades estimadas por alumno matriculado</p>

          </div>

        </div>



        <div className="flex flex-wrap items-center gap-3">
          {alcance.global && (
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-1.5">
              <span className="text-xs font-bold text-slate-400">Nivel:</span>
              <select
                aria-label="Nivel de las listas"
                value={filtroNivel}
                onChange={(e) => setFiltroNivel(e.target.value as "" | "Inicial" | "Primaria")}
                className="text-xs font-semibold text-slate-600 bg-transparent border-none focus:ring-0 cursor-pointer p-0 pr-6"
              >
                <option value="">Todos</option>
                <option value="Inicial">Inicial</option>
                <option value="Primaria">Primaria</option>
              </select>
            </div>
          )}
          {puedeGestionar && (
            <button
              type="button"
              onClick={handleAbrirCrear}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-colors hover:bg-emerald-700"
            >
              <Plus size={17} /> Agregar lista
            </button>
          )}
        </div>

      </div>



      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">



        {/* Left Side: List Selector */}

        <div className="lg:col-span-4 space-y-3">

          <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block px-2">Listas por Grado Académico</span>

          {listasFiltradas.length > 0 ? (

            listasFiltradas.map((lista) => {

              const isSelected = listaSeleccionada?.id === lista.id;

              const totalItems = lista.items.reduce((sum, it) => sum + it.cantidadRequerida, 0);

              const alumnosCount = getAlumnosEnGrado(lista.grado);



              return (

                <button

                  key={lista.id}

                  onClick={() => setListaSeleccionadaId(lista.id)}

                  className={`w-full text-left p-4.5 rounded-2xl border transition-all duration-200 flex items-center justify-between ${

                    isSelected

                      ? "bg-emerald-50 border-emerald-300 shadow-xs"

                      : "glass-card hover:bg-slate-50/50"

                  }`}

                >

                  <div className="flex items-center gap-3">

                    <div className={`p-2.5 rounded-xl border ${

                      isSelected ? "bg-emerald-200/50 text-emerald-800 border-emerald-300" : "bg-slate-50 text-slate-500 border-slate-100"

                    }`}>

                      <GraduationCap className="w-5 h-5" />

                    </div>

                    <div>

                      <h5 className="font-bold text-slate-800 text-xs">

                        {lista.grado}

                      </h5>

                      <div className="flex items-center gap-2 mt-1">

                        <span className="text-[10px] text-slate-400 font-semibold">{lista.nivel}</span>

                        <span className="w-1 h-1 bg-slate-300 rounded-full" />

                        <span className="text-[10px] text-slate-400 font-semibold">{lista.items.length} Útiles</span>

                      </div>

                    </div>

                  </div>



                  <div className="text-right flex flex-col items-end">

                    <span className="text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded-md border border-slate-200">

                      {totalItems} unid.

                    </span>

                    <span className="text-[9px] text-slate-400 mt-1 font-bold">

                      {alumnosCount} Alumno(s)

                    </span>

                  </div>

                </button>

              );

            })

          ) : (

            <div className="bg-white p-6 rounded-2xl border border-slate-150 text-center text-slate-400 text-xs font-bold">

              <p>{!alcance.global && !alcance.asignado
                ? "No tienes una asignación para consultar listas en este año escolar."
                : "No hay listas de útiles para este alcance en el año seleccionado."}</p>
              {puedeGestionar && (
                <button type="button" onClick={handleAbrirCrear}
                  className="mt-3 rounded-xl bg-emerald-600 px-4 py-2 text-white hover:bg-emerald-700">
                  <Plus className="mr-1 inline h-4 w-4" /> Crear primera lista
                </button>
              )}

            </div>

          )}

        </div>



        {/* Right Side: List Details checklist */}

        <div className="lg:col-span-8">

          {listaSeleccionada ? (

            <div className="glass-card overflow-hidden flex flex-col">



              {/* Header Details */}

              <div className="p-6 bg-slate-50 border-b border-slate-150 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">

                <div>

                  <div className="flex items-center gap-2">

                    <span className="px-2 py-0.5 text-[10px] font-bold uppercase bg-emerald-100 text-emerald-800 rounded">

                      {soloLecturaDemo ? "Listado ficticio" : "Listado oficial"}

                    </span>

                    <span className="text-[10px] font-bold uppercase bg-slate-150 text-slate-600 px-2 py-0.5 rounded">

                      Año {listaSeleccionada.anioEscolar}

                    </span>

                  </div>

                  <h3 className="font-extrabold text-slate-800 text-sm mt-2">

                    Lista de Útiles Requeridos - {listaSeleccionada.grado} ({listaSeleccionada.nivel})

                  </h3>

                </div>



                {puedeGestionar && (
                  <button
                    type="button"
                    onClick={() => handleAbrirEdicion(listaSeleccionada)}
                    className="flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100"
                  >
                    Editar esta lista
                  </button>
                )}

                {esAdmin && (

                  <button

                    onClick={() => {

                      if (confirm("¿Está seguro de eliminar esta lista de útiles?")) {

                        eliminarListaUtil(listaSeleccionada.id);

                        setListaSeleccionadaId(null);

                      }

                    }}

                    className="flex items-center gap-1.5 text-rose-600 hover:text-rose-700 font-bold text-xs hover:underline bg-rose-50 border border-rose-100 px-3.5 py-1.5 rounded-xl"

                  >

                    <Trash2 className="w-4 h-4" />

                    Eliminar Lista

                  </button>

                )}

              </div>



              {/* Grid with statistics of list requirements */}

              <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-slate-100">

                <div className="bg-emerald-50/40 p-4 rounded-2xl border border-emerald-100">

                  <span className="text-[9px] uppercase tracking-wider text-emerald-800 font-bold block mb-1">

                    Total Útiles por Estudiante

                  </span>

                  <span className="text-xl font-black text-emerald-950">

                    {listaSeleccionada.items.reduce((sum, i) => sum + i.cantidadRequerida, 0)} <span className="text-xs font-bold text-emerald-800">unidades en total</span>

                  </span>

                </div>



                <div className="bg-indigo-50/40 p-4 rounded-2xl border border-indigo-100">

                  <span className="text-[9px] uppercase tracking-wider text-indigo-800 font-bold block mb-1">

                    Demanda Estimada del Grado ({getAlumnosEnGrado(listaSeleccionada.grado)} alumnos)

                  </span>

                  <span className="text-xl font-black text-indigo-950">

                    {listaSeleccionada.items.reduce((sum, i) => sum + i.cantidadRequerida, 0) * getAlumnosEnGrado(listaSeleccionada.grado)} <span className="text-xs font-bold text-indigo-800">unidades requeridas</span>

                  </span>

                </div>

              </div>



              {/* Items Table */}

              <div className="overflow-x-auto">

                <table className="w-full text-left">

                  <thead>

                    <tr className="bg-slate-50/50 border-b border-slate-100 text-slate-400 text-[10px] font-bold uppercase tracking-wider">

                      <th className="p-4 pl-6">Nro.</th>

                      <th className="p-4">Material Escolar / Útil</th>

                      <th className="p-4 text-center">Cant. Requerida</th>

                      <th className="p-4 text-right pr-6">Acción Recomendada</th>

                    </tr>

                  </thead>

                  <tbody className="divide-y divide-slate-100 text-xs font-semibold text-slate-700">

                    {listaSeleccionada.items.map((item, idx) => {

                      const utilObj = utiles.find(u => u.id === item.utilId);

                      return (

                        <tr key={idx} className="hover:bg-slate-50/30 transition-colors">

                          <td className="p-4 pl-6 text-slate-400 font-mono">{idx + 1}</td>

                          <td className="p-4">

                            <div className="flex items-center gap-2.5">

                              <BookOpen className="w-4 h-4 text-emerald-600" />

                              <div>

                                <span className="font-bold text-slate-800 block">{item.utilNombre}</span>

                                {utilObj && (

                                  <span className="text-[9px] text-slate-400 block mt-0.5">Ubicación: {utilObj.ubicación}</span>

                                )}

                              </div>

                            </div>

                          </td>

                          <td className="p-4 text-center font-black text-slate-800">

                            {item.cantidadRequerida}

                          </td>

                          <td className="p-4 text-right pr-6">

                            <span className="text-[10px] bg-slate-50 text-slate-500 border border-slate-200 px-2 py-0.5 rounded">

                              Recepción y control de stock

                            </span>

                          </td>

                        </tr>

                      );

                    })}

                  </tbody>

                </table>

              </div>



            </div>

          ) : (

            <div className="bg-white p-12 rounded-3xl border border-slate-150 text-center text-slate-400 font-bold">

              Selecciona un grado académico para ver los útiles escolares requeridos.

            </div>

          )}

        </div>



      </div>



      </div>

      {/* Modal: Crear / Modificar Lista */}

      {mostrarModalCrear && puedeGestionar && (

        <div className="fixed inset-0 z-50 flex items-center justify-center overflow-hidden overscroll-none bg-slate-900/40 p-2 backdrop-blur-xs sm:p-4">

          <form onSubmit={handleGuardar} role="dialog" aria-modal="true" aria-labelledby="titulo-modal-lista-utiles" className="flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-slate-150 bg-white text-xs font-semibold shadow-2xl animate-scale-up">

            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-150 bg-slate-50 p-3 sm:p-6">

              <h3 id="titulo-modal-lista-utiles" className="font-bold text-slate-800 text-sm flex items-center gap-2">

                <ClipboardList className="w-5 h-5 text-emerald-600" />

                Configurar Lista de Útiles Escolares ({formAnio})

              </h3>

              <button

                type="button"
                aria-label="Cerrar formulario de lista de útiles"
                onClick={() => setMostrarModalCrear(false)}

                className="shrink-0 text-slate-400 hover:text-slate-600 p-1 bg-white rounded-lg border border-slate-200"

              >

                <X className="w-4 h-4" />

              </button>

            </div>



            <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain space-y-4 p-3 sm:p-6">

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 sm:gap-4">

                <div>

                  <label className="block text-slate-500 mb-1.5 uppercase tracking-wide font-bold">Nivel</label>

                  <select

                    value={formNivel}
                    disabled={rol === "Profesora"}

                    onChange={(e) => {

                      const selectedNivel = e.target.value as "Inicial" | "Primaria";

                      if (rol === "Profesora") return;
                      setFormNivel(selectedNivel);

                      if (selectedNivel === "Inicial") {

                        setFormGrado("3 años");

                      } else {

                        setFormGrado("1er Grado");

                      }

                    }}

                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none"

                  >

                    <option value="Inicial">Inicial</option>

                    <option value="Primaria">Primaria</option>

                  </select>

                </div>

                <div>

                  <label className="block text-slate-500 mb-1.5 uppercase tracking-wide font-bold">Grado Académico</label>

                  <select

                    value={formGrado}

                    onChange={(e) => setFormGrado(e.target.value)}
                    disabled={rol === "Profesora"}

                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none"

                  >

                    {formNivel === "Inicial" && (

                      <>

                        <option value="3 años">3 años</option>

                        <option value="4 años">4 años</option>

                        <option value="5 años">5 años</option>

                      </>

                    )}

                    {formNivel === "Primaria" && (

                      <>

                        <option value="1er Grado">1er Grado</option>

                        <option value="2do Grado">2do Grado</option>

                        <option value="3er Grado">3er Grado</option>

                        <option value="4to Grado">4to Grado</option>

                        <option value="5to Grado">5to Grado</option>

                        <option value="6to Grado">6to Grado</option>

                      </>

                    )}

                  </select>

                </div>

                <div>

                  <label className="block text-slate-500 mb-1.5 uppercase tracking-wide font-bold">Año Escolar</label>

                  <input

                    type="text"

                    required

                    value={formAnio}

                    onChange={(e) => setFormAnio(e.target.value)}

                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 focus:outline-none"

                  />

                </div>

              </div>



              {/* Items Editor */}

              <div className="space-y-3.5">

                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">

                  <span className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Útiles escolares requeridos</span>

                  <button

                    type="button"

                    onClick={handleAgregarItemForm}

                    className="flex items-center gap-1 text-emerald-600 hover:text-emerald-700 font-bold"

                  >

                    <PlusCircle className="w-4 h-4" />

                    Añadir Material

                  </button>

                </div>



                <div className="space-y-3 pr-2">

                  {itemsForm.map((item, idx) => (

                    <div key={idx} className="flex items-center gap-2 bg-slate-50 p-2.5 rounded-2xl border border-slate-100 sm:gap-3">

                      <div className="min-w-0 flex-1">

                        <UtilCombobox

                          utiles={materialesFormulario}

                          value={item.utilId}

                          onChange={(id) => handleCambiarItemForm(idx, "utilId", id)}

                        />

                      </div>

                      <div className="w-14 shrink-0 sm:w-24">

                        <input

                          type="number"

                          required

                          min={1}

                          value={item.cantidadRequerida}

                          onChange={(e) => handleCambiarItemForm(idx, "cantidadRequerida", e.target.value)}

                          placeholder="Cant."

                          className="w-full bg-white border border-slate-200 rounded-xl text-xs font-bold text-center py-1.5"

                        />

                      </div>

                      <button

                        type="button"

                        onClick={() => handleQuitarItemForm(idx)}

                        disabled={itemsForm.length === 1}

                        className="text-rose-500 hover:text-rose-700 p-2 disabled:opacity-40"

                      >

                        <Trash2 className="w-4 h-4" />

                      </button>

                    </div>

                  ))}

                </div>

              </div>



            </div>

              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-slate-100 p-3 sm:gap-3 sm:px-6 sm:pt-4 sm:pb-6">

                <button

                  type="button"

                  onClick={() => setMostrarModalCrear(false)}

                  className="px-4 py-2.5 border border-slate-200 text-slate-500 rounded-xl hover:bg-slate-50"

                >

                  Cancelar

                </button>

                <button

                  type="submit"

                  className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl hover:bg-emerald-700 flex items-center gap-2 font-bold"

                >

                  <Check className="w-4.5 h-4.5" />

                  Guardar Requerimientos

                </button>

              </div>

          </form>

        </div>

      )}



    </div>

  );

}
