/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */
import React, { createContext, useContext, useState, useEffect, ReactNode } from "react";

import { Estudiante, UtilEscolar, ListaUtil, Recepcion, Movimiento, Prediccion, Alerta, Usuario } from "../types";

import { supabase as supabaseOriginal } from "../lib/supabaseClient";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { RolSIGUE } from "../lib/permisosRoles";
import type { AsignacionMateriales } from "../lib/alcanceMateriales";

import { INITIAL_USERS } from "../data/mockData";
import type { AnioEscolar, Matricula, EvaluacionStock } from '../lib/aniosEscolares';
import { operarAnio } from '../lib/aniosEscolares';
import { ConsultaAnualProvider } from './ConsultaAnualContext';
import { leerFilasInstitucionales, medirLectura } from '../lib/rendimientoLecturas';
import { leerMovimientosRecientesInicio, leerResumenMovimientosInicio, type MovimientoReciente, type ResumenMovimientosInicio } from '../lib/movimientosInicio';
import { falloLecturaInstitucional, verificarActorLecturas } from '../lib/lecturasInstitucionales';
export interface AppContextType {
  soloLecturaDemo?: boolean;
  rolSesion: RolSIGUE | null;
  idSesion: string | null;
  cliente: SupabaseClient;
  aniosEscolares: AnioEscolar[];
  matriculas: Matricula[];
  asignacionesMateriales: AsignacionMateriales[];
  recargarDatos: () => void;

  estudiantes: Estudiante[];

  utiles: UtilEscolar[];

  listas: ListaUtil[];

  recepciones: Recepcion[];
  recepcionesAnuales: Recepcion[];
  movimientosAnuales: Movimiento[];
  resumenMovimientosInicio?: ResumenMovimientosInicio | null;
  movimientosRecientesInicio?: MovimientoReciente[];
  consultaRecepciones: { lista: boolean; error: string; recepcionesDisponibles?: boolean };
  erroresLecturas: string[];
  lecturasInicialesPendientes: string[];
  fallosPorLectura?: Record<string, string>;
  solicitarMovimientos: () => void;

  movimientos: Movimiento[];

  predicciones: Prediccion[];

  alertas: Alerta[];

  usuarios: Usuario[];

  usuarioActivo: Usuario;

  cambiarUsuarioActivo: (id: string) => void;
  // Acciones

  registrarEstudiante: (est: Omit<Estudiante, "id" | "codigo">) => Promise<void>;

  editarEstudiante: (est: Estudiante) => Promise<void>;

  desactivarEstudiante: (id: string) => void;
  registrarUtil: (util: Omit<UtilEscolar, "id">) => Promise<void>;

  editarUtil: (util: UtilEscolar) => Promise<void>;

  eliminarUtil: (id: string) => Promise<void>;
  guardarListaUtil: (lista: ListaUtil) => Promise<void>;

  eliminarListaUtil: (id: string) => void;
  registrarEntregaRecepcion: (recepId: string, entregados: { [utilId: string]: number }, observaciones: string, recibidoPor: string, entregadoPor?: string) => Promise<void>;

  registrarNuevaRecepcion: (recep: Omit<Recepcion, "id">) => Promise<Recepcion | null>;
  registrarNuevoMovimiento: (mov: Omit<Movimiento, "id" | "fecha">) => Promise<void>;

  resolverAlerta: (alertaId: string) => void;

  crearAlerta: (alerta: Omit<Alerta, "id" | "fecha" | "resuelta">) => void;
  configuracionColegio: {

    nombre: string;

    anioEscolar: string;

    direccion: string;

    telefono: string;

    director: string;

  };

  actualizarConfiguracion: (config: any) => void;

}
export const AppContext = createContext<AppContextType | undefined>(undefined);
const HABILITAR_RECONCILIACION_AUTOMATICA = false;

export const AppProvider = ({ children, cliente, habilitado = false, idUsuario, rolUsuario }: { children: ReactNode; cliente?: SupabaseClient; habilitado?: boolean; idUsuario?: string | null; rolUsuario?: RolSIGUE | null }) => {
  const supabase = cliente ?? supabaseOriginal;
  const [revision, setRevision] = useState(0);
  const [revisionAutorizada, setRevisionAutorizada] = useState(-1);
  const [movimientosSolicitados, setMovimientosSolicitados] = useState(false);
  const solicitarMovimientos = React.useCallback(() => setMovimientosSolicitados(true), []);
  const [aniosEscolares, setAniosEscolares] = useState<AnioEscolar[]>([]);
  const [errorPeriodos, setErrorPeriodos] = useState('');
  const [matriculas, setMatriculas] = useState<Matricula[]>([]);
  const [asignacionesMateriales, setAsignacionesMateriales] = useState<AsignacionMateriales[]>([]);

  const [estudiantes, setEstudiantes] = useState<Estudiante[]>([]);

  const [utiles, setUtiles] = useState<UtilEscolar[]>([]);

  const [listas, setListas] = useState<ListaUtil[]>([]);

  const [recepcionesAnuales, setRecepciones] = useState<Recepcion[]>([]);
  const [consultaRecepciones, setConsultaRecepciones] = useState<AppContextType["consultaRecepciones"]>({ lista: false, error: "" });
  const [fallosPorLectura, setFallosPorLectura] = useState<Record<string, string>>({});
  const [erroresLecturas, setErroresLecturas] = useState<string[]>([]);

  const [resumenMovimientosInicio, setResumenMovimientosInicio] = useState<ResumenMovimientosInicio | null>(null);
  const [movimientosRecientesInicio, setMovimientosRecientesInicio] = useState<MovimientoReciente[]>([]);
  const [movimientosAnuales, setMovimientos] = useState<Movimiento[]>([]);
  const periodoActivoId = aniosEscolares.find(a => a.estado === "Activo")?.id;
  const recepciones = React.useMemo(() => aniosEscolares.length
    ? recepcionesAnuales.filter(r => r.anio_id === periodoActivoId) : recepcionesAnuales,
    [aniosEscolares.length, periodoActivoId, recepcionesAnuales]);
  const movimientos = React.useMemo(() => aniosEscolares.length
    ? movimientosAnuales.filter(m => m.anio_id === periodoActivoId) : movimientosAnuales,
    [aniosEscolares.length, periodoActivoId, movimientosAnuales]);

  const [predicciones, setPredicciones] = useState<Prediccion[]>([]);

  const [alertas, setAlertas] = useState<Alerta[]>([]);

  const [usuarios, setUsuarios] = useState<Usuario[]>([]);

  const [lecturasInicialesPendientes, setLecturasInicialesPendientes] = useState<string[]>([
    "años", "matriculas", "asignaciones", "utiles", "estudiantes", "usuarios", "listas", "recepciones", "movimientos", "resumenInicio", "recientesInicio", "alertas",
  ]);
  const [datosListos, setDatosListos] = useState(false);

  // La identidad visible proviene exclusivamente del perfil institucional autenticado.
  // Nunca usar INITIAL_USERS como perfil real (ni como fuente de autorización).
  const [usuarioActivo, setUsuarioActivo] = useState<Usuario>(INITIAL_USERS[0]);

  const [configuracionColegio, setConfiguracionColegio] = useState({

    nombre: "I.E.P. Genios del Millennium",

    anioEscolar: "2026",

    direccion: "Av. Próceres de la Independencia 1420, San Juan de Lurigancho, Lima, Perú",

    telefono: "(01) 458-9021",

    director: "Dra. Marisol Vargas Diaz"

  });
  // Al iniciar la app, carga los datos desde Supabase (base de datos real)

  useEffect(() => {
    if (!habilitado) {
    setAniosEscolares([]);
    setMatriculas([]);
    setAsignacionesMateriales([]);
    setEstudiantes([]);
    setUsuarios([]);
    setListas([]);
    setRecepciones([]);
    setConsultaRecepciones({ lista: false, error: "" });
    setErroresLecturas([]);
    setFallosPorLectura({});
    setUtiles([]);
    setMovimientos([]);
    setResumenMovimientosInicio(null);
    setMovimientosRecientesInicio([]);
    setAlertas([]);
    setDatosListos(false);
    return;
    }
    const controlador = new AbortController();
    const { signal } = controlador;
    const esPersonal = rolUsuario === "Profesora" || rolUsuario === "Auxiliar";
    const marcarLista = (tabla: string) => setLecturasInicialesPendientes(prev => prev.filter(item => item !== tabla));
    function informar(etiqueta: string, error: { message: string } | null) {
      const aviso = falloLecturaInstitucional(etiqueta, error);
      if (aviso) setErroresLecturas(prev => [...new Set([...prev, aviso])]);
      return aviso;
    }
    const leerFilas = (tabla: string, porFecha = false) => leerFilasInstitucionales(supabase, tabla, signal, porFecha);
    async function cargar<T>(
      tabla: string, etiqueta: string,
      consulta: () => PromiseLike<{ data: T | null; error: { message: string } | null }>,
      aplicar: (data: T | null) => void,
    ) {
      let resultado: { data: T | null; error: { message: string } | null };
      try { resultado = await medirLectura(tabla, consulta); }
      catch { resultado = { data: null, error: { message: "La consulta no se completó." } }; }
      if (signal.aborted) return "";
      const aviso = informar(etiqueta, resultado.error);
      setFallosPorLectura(prev => {
        if (aviso) return prev[tabla] === aviso ? prev : { ...prev, [tabla]: aviso };
        if (!prev[tabla]) return prev;
        const siguiente = { ...prev };
        delete siguiente[tabla];
        return siguiente;
      });
      aplicar(resultado.data);
      marcarLista(tabla);
      return aviso;
    }
    const cargarDatos = async () => {
      const { data: actor, error: errorActor } = await medirLectura("actor institucional", () =>
        supabase.rpc("sigue_actor_anios").abortSignal(signal));
      if (signal.aborted) return;
      const errorIdentidad = verificarActorLecturas(idUsuario, actor, errorActor);
      if (errorIdentidad) throw new Error(errorIdentidad);
      const { data: periodos, error: errorPeriodos } = await medirLectura("años", () =>
        supabase.from("anios_escolares").select("*").order("anio", { ascending: false }).abortSignal(signal));
      if (signal.aborted) return;
      setErrorPeriodos(errorPeriodos
        ? ["42P01", "PGRST205"].includes(errorPeriodos.code)
          ? "Consulta anual pendiente. Falta aplicar las migraciones de años escolares."
          : `No se pudieron consultar los años escolares. ${errorPeriodos.message}`
        : "");
      if (errorPeriodos && !["42P01", "PGRST205"].includes(errorPeriodos.code)) throw new Error(errorPeriodos.message);

      setErroresLecturas(!errorPeriodos && !periodos?.length ? ["Supabase no devolvió años escolares visibles para esta sesión."] : []);
      const falloAnual = falloLecturaInstitucional("Años escolares", errorPeriodos);
      setFallosPorLectura(prev => {
        if (falloAnual) return { ...prev, "años": falloAnual };
        if (!prev["años"]) return prev;
        const siguiente = { ...prev };
        delete siguiente["años"];
        return siguiente;
      });
      const activo = (periodos as AnioEscolar[] | null)?.find(anio => anio.estado === "Activo");
      setAniosEscolares((periodos ?? []) as AnioEscolar[]);
      marcarLista("años");
      setRevisionAutorizada(revision);
      if (periodos?.length) setConfiguracionColegio(prev => ({ ...prev, anioEscolar: activo ? String(activo.anio) : "" }));

      const panelPrioritario = rolUsuario === "Administrador" || rolUsuario === "Secretaria";
      const sinPeriodo = { data: null, error: { message: "No se ha verificado un año escolar activo." } };
      const cargarResumen = () => cargar("resumenInicio", "Gráficos de movimientos",
          () => activo ? leerResumenMovimientosInicio(supabase, activo.id, signal) : Promise.resolve(sinPeriodo),
          setResumenMovimientosInicio);
      const cargarUtiles = () => cargar("utiles", "Catálogo y stock", async () => {
        const [catalogo, stock] = await Promise.all([
          medirLectura("útiles", () => leerFilas("utiles")),
          activo ? medirLectura("evaluaciones de stock", () =>
            panelPrioritario
              ? leerFilasInstitucionales(supabase, "evaluaciones_stock", signal, false, {
                  columnas: "util_id,bueno,comprometido,deteriorado,vencido,inutilizable", anioId: activo.id,
                })
              : supabase.from("evaluaciones_stock").select("*").eq("anio_id", activo.id).abortSignal(signal)) : { data: [], error: null },
        ]);
        if (catalogo.error || stock.error) return { data: null, error: catalogo.error ?? stock.error };
        const evaluaciones = new Map(((stock.data ?? []) as EvaluacionStock[]).map(e => [e.util_id, e]));
        return { error: null, data: (catalogo.data ?? []).map(u => {
          const e = evaluaciones.get(u.id);
          return { ...u, stockDisponible: e?.bueno ?? u.stockActual, stockComprometido: e?.comprometido ?? 0,
            stockNoApto: e ? e.deteriorado + e.vencido + e.inutilizable : 0 };
        }) };
      }, data => setUtiles((data ?? []) as UtilEscolar[]));

      if (panelPrioritario) void cargarResumen();
      const stockPrioritario = panelPrioritario ? cargarUtiles() : undefined;

      const matriculas = cargar("matriculas", "Matrículas",
        () => errorPeriodos ? Promise.resolve({ data: null, error: errorPeriodos }) : leerFilas("matriculas"),
        data => setMatriculas((data ?? []) as Matricula[]));
      const listas = cargar("listas", "Listas", () => leerFilas("listas_utiles"), data => setListas((data ?? []) as ListaUtil[]));
      const recepciones = cargar("recepciones", "Recepciones", () => leerFilas("recepciones"), data => setRecepciones((data ?? []) as Recepcion[]));
      const estudiantes = cargar("estudiantes", "Estudiantes", () => leerFilas("estudiantes"), data => setEstudiantes((data ?? []) as Estudiante[]));
      const perfiles = cargar("usuarios", "Perfil institucional", () => rolUsuario === "Administrador"
        ? leerFilas("usuarios")
        : supabase.from("usuarios").select("*").eq("id", idUsuario).abortSignal(signal), data => {
          const registros = (data ?? []) as Usuario[];
          const perfil = registros.find(u => u.id === idUsuario && u.estado === "Activo" && u.rol === rolUsuario);
          setUsuarios(registros);
          if (perfil) setUsuarioActivo(perfil);
        });
      const asignaciones = cargar("asignaciones", "Asignaciones anuales", () => esPersonal
        ? supabase.from("asignaciones_personal_anuales").select("anio_id,nivel,grado").eq("usuario_id", idUsuario).abortSignal(signal)
        : Promise.resolve({ data: [], error: null }), data => setAsignacionesMateriales((data ?? []) as AsignacionMateriales[]));
      const utiles = stockPrioritario ?? cargarUtiles();
      if (!esPersonal) {
        if (!panelPrioritario) void cargarResumen();
        void cargar("recientesInicio", "Movimientos recientes",
          () => activo ? leerMovimientosRecientesInicio(supabase, activo.id, signal) : Promise.resolve(sinPeriodo),
          filas => setMovimientosRecientesInicio((filas ?? []) as MovimientoReciente[]));
      }
      const alertas = cargar("alertas", "Alertas", () => supabase.from("alertas").select("*").order("id", { ascending: false }).abortSignal(signal),
        data => setAlertas((data ?? []) as Alerta[]));

      const errores = await Promise.all([matriculas, listas, recepciones, asignaciones, perfiles, estudiantes]);
      if (signal.aborted) return;
      setConsultaRecepciones({ lista: true, error: errores.filter(Boolean).join(" · "), recepcionesDisponibles: !errores[2] });
      const [errorStock, errorAlertas] = await Promise.all([utiles, alertas]);
      if (!signal.aborted) setDatosListos(!errorStock && !errorAlertas);
    };

    // React ejecuta la limpieza del primer montaje de desarrollo antes de esta microtarea.
    queueMicrotask(() => {
      if (signal.aborted) return;
      void cargarDatos().catch(error => {
        if (signal.aborted) return;
        const aviso = error instanceof Error ? error.message : "No se completó la consulta institucional.";
        setAniosEscolares([]);
        setMatriculas([]);
        setAsignacionesMateriales([]);
        setEstudiantes([]);
        setUsuarios([]);
        setRecepciones([]);
        setListas([]);
        setUtiles([]);
        setMovimientos([]);
        setResumenMovimientosInicio(null);
        setMovimientosRecientesInicio([]);
        setAlertas([]);
        setDatosListos(false);
        setErrorPeriodos(aviso);
        setErroresLecturas([aviso]);
        setFallosPorLectura(Object.fromEntries(
          ["años", "matriculas", "asignaciones", "utiles", "estudiantes", "usuarios", "listas", "recepciones", "movimientos", "resumenInicio", "recientesInicio", "alertas"].map(tabla => [tabla, aviso]),
        ));
        setConsultaRecepciones({ lista: true, error: aviso });
        setLecturasInicialesPendientes([]);
      });
    });
    return () => controlador.abort();
  }, [supabase, habilitado, idUsuario, rolUsuario, revision]);
  useEffect(() => {
    if (!habilitado || !movimientosSolicitados || revisionAutorizada !== revision) return;
    const controlador = new AbortController();
    setLecturasInicialesPendientes(prev => prev.includes("movimientos") ? prev : [...prev, "movimientos"]);
    queueMicrotask(() => {
      if (controlador.signal.aborted) return;
      void medirLectura("movimientos por solicitud", async () => {
        const { data, error } = await leerFilasInstitucionales(supabase, "movimientos", controlador.signal, true);
        if (error) throw new Error(falloLecturaInstitucional("Movimientos", error));
        if (!controlador.signal.aborted) setMovimientos((data ?? []) as Movimiento[]);
      }).catch(error => {
        if (controlador.signal.aborted) return;
        setMovimientos([]);
        setErroresLecturas(prev => [...new Set([...prev, error instanceof Error ? error.message : "No se pudieron consultar los movimientos."])]);
      }).finally(() => {
        if (!controlador.signal.aborted) setLecturasInicialesPendientes(prev => prev.filter(tabla => tabla !== "movimientos"));
      });
    });
    return () => controlador.abort();
  }, [habilitado, movimientosSolicitados, revision, revisionAutorizada, rolUsuario, supabase]);

  // Recalcula las alertas automáticamente según el stock real

  const reconciliarAlertas = async () => {

    const activas = alertas.filter(a => !a.resuelta);
    // Construye el texto de una alerta según el stock REAL y actual del útil

    const construirTexto = (u: UtilEscolar) => {

      const critico = u.stockActual < u.stockMinimo / 2; // menos de la mitad del mínimo

      return {

        tipo: (critico ? "proximo_agotarse" : "stock_bajo") as Alerta["tipo"],

        prioridad: (critico ? "Alta" : "Media") as Alerta["prioridad"],

        descripcion: u.stockActual === 0

          ? "El producto se encuentra sin stock."

          : `Stock actual (${u.stockActual}) menor al stock mínimo (${u.stockMinimo}).`,

        accionRecomendada: `Adquirir al menos ${Math.max(1, (u.stockMinimo + 5) - u.stockActual)} unidades.`

      };

    };
    // Alertas a resolver (útil recuperado, inactivo o inexistente)

    const aResolver = activas.filter(a => {

      const u = utiles.find(x => x.id === a.utilId);

      return !u || u.estado !== "Activo" || u.stockActual > u.stockMinimo;

    });

    const idsResolver = new Set(aResolver.map(a => a.id));
    // Alertas activas que siguen bajas pero con el texto desactualizado

    const aActualizar: { id: string; nuevo: ReturnType<typeof construirTexto> }[] = [];

    activas.forEach(a => {

      if (idsResolver.has(a.id)) return;

      const u = utiles.find(x => x.id === a.utilId);

      if (!u) return;

      const nuevo = construirTexto(u);

      if (

        a.descripcion !== nuevo.descripcion ||

        a.accionRecomendada !== nuevo.accionRecomendada ||

        a.tipo !== nuevo.tipo ||

        a.prioridad !== nuevo.prioridad

      ) {

        aActualizar.push({ id: a.id, nuevo });

      }

    });
    // Útiles bajos/sin stock que aún no tienen alerta activa -> crear

    const conAlerta = new Set(activas.map(a => a.utilId));

    const utilesBajos = utiles.filter(u =>

      u.estado === "Activo" &&

      u.stockActual <= u.stockMinimo &&

      !conAlerta.has(u.id)

    );
    if (aResolver.length === 0 && aActualizar.length === 0 && utilesBajos.length === 0) return;
    // Resolver en Supabase

    // Una sola consulta para todas las alertas resueltas, en lugar de una por alerta.
    if (aResolver.length > 0) {
      await supabase.from("alertas").update({ resuelta: true }).in("id", aResolver.map(a => a.id));
    }
    // Actualizar textos desactualizados en Supabase

    // Cada alerta lleva su propio texto, así que se envían en paralelo y no una tras otra.
    await Promise.all(aActualizar.map(item => supabase.from("alertas").update(item.nuevo).eq("id", item.id)));
    // Crear nuevas en Supabase

    const nuevas: Alerta[] = utilesBajos.map((u, i) => {

      const t = construirTexto(u);

      return {

        id: `AL-${Date.now()}-${i}`,

        tipo: t.tipo,

        prioridad: t.prioridad,

        fecha: new Date().toISOString().split("T")[0],

        utilId: u.id,

        utilNombre: u.nombre,

        descripcion: t.descripcion,

        accionRecomendada: t.accionRecomendada,

        resuelta: false

      };

    });

    if (nuevas.length > 0) {

      await supabase.from("alertas").insert(nuevas);

    }
    // Actualiza el estado local

    const mapaActualizar = new Map(aActualizar.map(x => [x.id, x.nuevo]));

    setAlertas(prev => [

      ...nuevas,

      ...prev.map(a => {

        if (idsResolver.has(a.id)) return { ...a, resuelta: true };

        const upd = mapaActualizar.get(a.id);

        return upd ? { ...a, ...upd } : a;

      })

    ]);

  };
  // Recalcula al cargar y cada vez que cambia el stock (útiles)

  useEffect(() => {

    // Desactivado durante integración Clerk: no realizar escrituras automáticas.
    if (!datosListos || !HABILITAR_RECONCILIACION_AUTOMATICA) return;
    void reconciliarAlertas();

    // eslint-disable-next-line react-hooks/exhaustive-deps

  }, [utiles, datosListos]);
  const cambiarUsuarioActivo = (id: string) => {

    const user = usuarios.find(u => u.id === id);

    if (user) setUsuarioActivo(user);

  };
  const registrarEstudiante = async (est: Omit<Estudiante, "id" | "codigo">) => {
    const dni = (est.dni ?? "").trim();
    if (!/^\d{8}$/.test(dni)) throw new Error("DNI inválido: debe tener 8 dígitos.");

    // Comprobación amistosa; RLS limita a qué alumnos puede consultar cada rol.
    // La garantía ante dos sesiones simultáneas la dará el índice único de PostgreSQL.
    const { data: coincidencias, error: errorDni } = await supabase.from("estudiantes")
      .select("id").eq("dni", dni).limit(1);
    if (errorDni) throw new Error("No se pudo verificar el DNI: " + errorDni.message);
    if (coincidencias?.length) throw new Error("Ya existe un estudiante registrado con este DNI.");

    // Un identificador nuevo para toda la institución, no según los alumnos visibles por RLS.
    const nuevoId = crypto.randomUUID();

    // El código de presentación es distinto de la clave primaria y no depende
    // del recuento filtrado por aula o nivel.
    const nuevoCodigo = `EST-${new Date().getFullYear()}-${nuevoId.slice(0, 8).toUpperCase()}`;

    const nuevoEst: Estudiante = {

      ...est,
      dni,

      id: nuevoId,

      codigo: nuevoCodigo

    };
    // Supabase guarda el alta y la matrícula activa en la misma transacción.

    const { error } = await supabase.from("estudiantes").insert(nuevoEst);

    if (error) {
      if (error.code === "23505") throw new Error("Ya existe un estudiante con este DNI. No se creó otro registro.");
      console.error("Error registrando estudiante:", error.message);
      throw new Error("No se pudo guardar el estudiante: " + error.message);
    }

    setEstudiantes(prev => [...prev, nuevoEst]);
    setRevision(v => v + 1);

  };
  const editarEstudiante = async (est: Estudiante) => {

    // 1. Actualiza el estudiante en Supabase

    const { error } = await supabase.from("estudiantes").update(est).eq("id", est.id);

    if (error) {

      console.error("Error editando estudiante:", error.message);

      throw new Error("No se pudo actualizar el estudiante: " + error.message);

    }

    setEstudiantes(prev => prev.map(e => e.id === est.id ? est : e));

  };
  const desactivarEstudiante = async (id: string) => {

    const target = estudiantes.find(e => e.id === id);

    if (!target) return;

    const nuevoEstado = target.estado === "Activo" ? "Inactivo" : "Activo";
    const { error } = await supabase.from("estudiantes").update({ estado: nuevoEstado }).eq("id", id);

    if (error) {

      console.error("Error cambiando estado del estudiante:", error.message);

      alert("No se pudo cambiar el estado del estudiante: " + error.message);

      return;

    }

    setEstudiantes(prev => prev.map(e => e.id === id ? { ...e, estado: nuevoEstado } : e));

  };
  const registrarUtil = async (util: Omit<UtilEscolar, "id">) => {

    const nuevoId = crypto.randomUUID();

    const nuevoUtil: UtilEscolar = {

      ...util,
      codigo: `UTI-${nuevoId.slice(0, 8).toUpperCase()}`,
      ...(rolUsuario === "Profesora" ? { stockActual: 0 } : {}),
      id: nuevoId

    };
    // Guarda el nuevo útil en Supabase

    const insercion = supabase.from("utiles").insert(nuevoUtil);
    // La política de lectura comprueba la autoría en la fila ya guardada.
    if (rolUsuario === "Profesora") {
      const { error } = await insercion;
      if (error) throw new Error("No se pudo guardar el útil en la base de datos: " + error.message);
    }
    const { data: utilCreado, error } = rolUsuario === "Profesora"
      ? await supabase.from("utiles").select("*").eq("id", nuevoId).single()
      : await insercion.select("*").single();

    if (error) {

      console.error("Error registrando útil:", error.message);

      if (rolUsuario === "Profesora") {
        throw new Error("El útil se guardó, pero no se pudo cargar para asociarlo a tu lista: " + error.message);
      }
      throw new Error("No se pudo guardar el útil en la base de datos: " + error.message);

    }
    if (!utilCreado) throw new Error("Supabase no confirmó la creación del producto.");
    setUtiles(prev => [...prev, utilCreado as UtilEscolar]);
    // Create automatic prediction entry

    const nuevaPred: Prediccion = {

      id: `P${String(predicciones.length + 1).padStart(3, "0")}`,

      utilId: nuevoId,

      utilNombre: util.nombre,

      stockActual: util.stockActual,

      consumoHistorico: [10, 15, 12, 18, 22, 25],

      demandaEstimada: Math.round(util.stockMinimo * 1.2),

      stockProyectado: util.stockActual - Math.round(util.stockMinimo * 0.8),

      fechaProbableAgotamiento: "2026-11-20",

      cantidadRecomendadaReposicion: util.stockMinimo * 2,

      nivelConfianza: 85

    };

    setPredicciones(prev => [...prev, nuevaPred]);
  };
  const editarUtil = async (util: UtilEscolar) => {

    // Actualiza el útil en Supabase

    const cambios = rolUsuario === "Profesora" ? {
      nombre: util.nombre, categoria: util.categoria,
      unidadMedida: util.unidadMedida, ubicación: util.ubicación,
      stockMinimo: util.stockMinimo
    } : Object.fromEntries(Object.entries(util).filter(([campo]) => !['stockDisponible','stockComprometido','stockNoApto'].includes(campo)));
    const { data: utilActualizado, error } = await supabase.from("utiles").update(cambios).eq("id", util.id).select("*").maybeSingle();

    if (error) {

      console.error("Error editando útil:", error.message);

      throw new Error("No se pudo actualizar el útil en la base de datos: " + error.message);

    }
    if (!utilActualizado) throw new Error("La actualización no afectó ningún útil. Comprueba los permisos.");
    setUtiles(prev => prev.map(u => u.id === util.id ? (utilActualizado as UtilEscolar) : u));
  };
  const eliminarUtil = async (id: string) => {
    if (!habilitado || !idUsuario || rolUsuario !== "Administrador") {
      throw new Error("Solo un Administrador autenticado puede eliminar útiles.");
    }
    const { data, error } = await supabase.rpc("sigue_eliminar_util", { p_util_id: id });
    if (error) {
      if (error.code === "PGRST202" || error.code === "42883") {
        throw new Error("La eliminación segura aún no está instalada en Supabase.");
      }
      if (error.code === "23503") throw new Error("El útil está vinculado a otro registro y no se puede eliminar.");
      if (error.code === "42501") throw new Error("Tu sesión no tiene permiso para eliminar este útil.");
      throw new Error("No se pudo eliminar el útil. " + error.message);
    }
    if (data !== id) throw new Error("Supabase no confirmó la eliminación del útil.");
    setUtiles(prev => prev.filter(util => util.id !== id));
    setPredicciones(prev => prev.filter(prediccion => prediccion.utilId !== id));
    setRevision(v => v + 1);
  };
  const guardarListaUtil = async (lista: ListaUtil): Promise<void> => {
    if (rolUsuario === "Auxiliar") throw new Error("Auxiliar no puede modificar listas.");
    if (rolUsuario === "Profesora") {
      const { data: perfil, error: perfilError } = await supabase.from("usuarios")
        .select("nivel_asignado,aula_asignada,estado")
        .eq("id", idUsuario ?? "").maybeSingle();
      if (perfilError || !perfil || perfil.estado !== "Activo" ||
          lista.nivel !== perfil.nivel_asignado || lista.grado !== perfil.aula_asignada) {
        throw new Error("Solo puedes gestionar la lista de tu aula asignada.");
      }
    }
    const existe = listas.find(l => l.grado === lista.grado && l.nivel === lista.nivel && l.anioEscolar === lista.anioEscolar);
    if (existe) {
      // El UPDATE debe devolver una fila: evita falsos éxitos si RLS no permite escribir.
      const { data, error } = await supabase.from("listas_utiles")
        .update({ items: lista.items })
        .eq("id", existe.id)
        .select("*")
        .maybeSingle();
      if (error) throw new Error("No se pudo actualizar la lista: " + error.message);
      if (!data) throw new Error("Supabase no actualizó la lista. Revisa los permisos RLS de UPDATE.");
      setListas(prev => prev.map(l => l.id === existe.id ? data as ListaUtil : l));
    } else {
      const nueva = { ...lista, id: lista.id || crypto.randomUUID() };
      const { data, error } = await supabase.from("listas_utiles")
        .insert(nueva).select("*").single();
      if (error) throw new Error("No se pudo crear la lista: " + error.message);
      setListas(prev => [...prev, data as ListaUtil]);
    }
  };
  const eliminarListaUtil = async (id: string) => {
    if (rolUsuario === "Profesora" || rolUsuario === "Auxiliar") throw new Error("No puedes eliminar listas completas.");

    const { error } = await supabase.from("listas_utiles").delete().eq("id", id);

    if (error) {

      console.error("Error eliminando lista:", error.message);

      alert("No se pudo eliminar la lista de la base de datos: " + error.message);

      return;

    }

    setListas(prev => prev.filter(l => l.id !== id));

  };
  const registrarEntregaRecepcion = async (
    recepId: string,
    entregados: { [utilId: string]: number },
    observaciones: string,
    _recibidoPor: string,
    entregadoPor = ""
  ): Promise<void> => {
    const anterior = recepciones.find(r => r.id === recepId);
    if (!anterior) throw new Error("La recepción ya no está disponible. Actualiza la página.");
    const { data, error } = await supabase.rpc(aniosEscolares.length ? "sigue_guardar_recepcion_anual" : "sigue_guardar_recepcion", {
      p_estudiante_id: anterior.estudianteId,
      p_cantidades: entregados,
      p_observaciones: observaciones,
      p_entregado_por: entregadoPor || anterior.entregadoPor || "",
      p_recepcion_id: recepId
    });
    if (error) throw new Error("No se pudo guardar la entrega: " + error.message);
    if (!data) throw new Error("Supabase no confirmó la recepción.");
    setRecepciones(prev => prev.map(r => r.id === recepId ? data as Recepcion : r));
    const { data: productos, error: errorProductos } = await supabase.from("utiles").select("*");
    if (!errorProductos && productos) setUtiles(productos as UtilEscolar[]);
    if (aniosEscolares.length) setRevision(v => v + 1);
  };
  const registrarNuevaRecepcion = async (recep: Omit<Recepcion, "id">): Promise<Recepcion | null> => {
    const cantidades = Object.fromEntries(recep.items.map(it => [it.utilId, it.cantidadEntregada]));
    const { data, error } = await supabase.rpc(aniosEscolares.length ? "sigue_guardar_recepcion_anual" : "sigue_guardar_recepcion", {
      p_estudiante_id: recep.estudianteId,
      p_cantidades: cantidades,
      p_observaciones: recep.observaciones || "",
      p_entregado_por: recep.entregadoPor || "",
      p_recepcion_id: null
    });
    if (error) throw new Error("No se pudo guardar la recepción: " + error.message);
    if (!data) throw new Error("Supabase no confirmó el registro de recepción.");
    const creada = data as Recepcion;
    setRecepciones(prev => [creada, ...prev]);
    const { data: productos, error: errorProductos } = await supabase.from("utiles").select("*");
    if (!errorProductos && productos) setUtiles(productos as UtilEscolar[]);
    if (aniosEscolares.length) setRevision(v => v + 1);
    return creada;
  };
  const registrarNuevoMovimiento = async (mov: Omit<Movimiento, "id" | "fecha">) => {
    if (aniosEscolares.length) {
      const activo = aniosEscolares.find(a => a.estado === 'Activo');
      if (!activo) throw new Error('Active un año escolar antes de registrar movimientos.');
      await operarAnio(supabase, 'movimiento', { anio_id: activo.id, util_id: mov.utilId, tipo: mov.tipo, cantidad: mov.cantidad, motivo: mov.motivo });
      setRevision(v => v + 1);
      return;
    }

    const hoyStr = new Date().toISOString().split("T")[0];

    const horaStr = new Date().toTimeString().split(" ")[0].substring(0, 5);

    const movConFecha = { ...mov, fecha: `${hoyStr} ${horaStr}` };
    // 1. Guarda el movimiento en Supabase (el ID lo genera la base)

    const { data, error } = await supabase.from("movimientos").insert(movConFecha).select().single();

    if (error) {

      console.error("Error registrando movimiento:", error.message);

      alert("No se pudo guardar el movimiento en la base de datos: " + error.message);

      return;

    }

    if (data) setMovimientos(prev => [data as Movimiento, ...prev]);
    // 2. Actualiza el stock del útil afectado (también en Supabase)

    const { error: uErr } = await supabase.from("utiles")

      .update({ stockActual: mov.stockResultante })

      .eq("id", mov.utilId);

    if (uErr) {

      console.error("Error actualizando stock del útil:", uErr.message);

    }

    setUtiles(prev => prev.map(u => u.id === mov.utilId

      ? { ...u, stockActual: mov.stockResultante }

      : u));

    if (data) setRevision(v => v + 1);
  };
  const resolverAlerta = async (alertaId: string) => {

    const { error } = await supabase.from("alertas").update({ resuelta: true }).eq("id", alertaId);

    if (error) {

      console.error("Error resolviendo alerta:", error.message);

      alert("No se pudo actualizar la alerta: " + error.message);

      return;

    }

    setAlertas(prev => prev.map(al => al.id === alertaId ? { ...al, resuelta: true } : al));

  };
  const crearAlerta = async (al: Omit<Alerta, "id" | "fecha" | "resuelta">) => {

    const hoyStr = new Date().toISOString().split("T")[0];

    const nuevoId = `AL${String(alertas.length + 1).padStart(3, "0")}`;

    const nuevaAlerta: Alerta = {

      ...al,

      id: nuevoId,

      fecha: hoyStr,

      resuelta: false

    };
    const { error } = await supabase.from("alertas").insert(nuevaAlerta);

    if (error) {

      console.error("Error creando alerta:", error.message);

      return;

    }

    setAlertas(prev => [nuevaAlerta, ...prev]);

  };
  const actualizarConfiguracion = (config: any) => {

    setConfiguracionColegio(prev => ({ ...prev, ...config }));

  };
  const alertasActuales = aniosEscolares.length ? [
    ...alertas.filter(a => a.resuelta || !['stock_bajo','proximo_agotarse'].includes(a.tipo)),
    ...utiles.filter(u => u.estado === 'Activo' && (u.stockDisponible ?? u.stockActual) <= u.stockMinimo).map((u): Alerta => {
      const disponible = u.stockDisponible ?? u.stockActual;
      return { id: `stock:${u.id}`, tipo: 'stock_bajo', prioridad: disponible === 0 ? 'Alta' : 'Media',
        fecha: new Date().toISOString().slice(0,10), utilId: u.id, utilNombre: u.nombre,
        descripcion: `${disponible} unidades aptas disponibles. Stock mínimo ${u.stockMinimo}.`,
        accionRecomendada: `Reponer ${Math.max(1,u.stockMinimo-disponible)} unidades aptas.`, resuelta: false };
    }),
  ] : alertas;
  return (

    <AppContext.Provider

      value={{
        cliente: supabase,
        aniosEscolares,
        matriculas,
        asignacionesMateriales,
        recargarDatos: () => setRevision(v => v + 1),

        estudiantes,

        utiles,

        listas,

        recepciones,
        recepcionesAnuales,
        movimientosAnuales,
        resumenMovimientosInicio,
        movimientosRecientesInicio,
        consultaRecepciones,
        erroresLecturas,
        lecturasInicialesPendientes,
        fallosPorLectura,
        solicitarMovimientos,

        movimientos,

        predicciones,

        alertas: alertasActuales,

        usuarios,

        rolSesion: habilitado ? rolUsuario ?? null : null,
        idSesion: habilitado ? idUsuario ?? null : null,
        usuarioActivo,

        cambiarUsuarioActivo,
        registrarEstudiante,

        editarEstudiante,

        desactivarEstudiante,
        registrarUtil,

        editarUtil,

        eliminarUtil,
        guardarListaUtil,

        eliminarListaUtil,
        registrarEntregaRecepcion,

        registrarNuevaRecepcion,
        registrarNuevoMovimiento,

        resolverAlerta,

        crearAlerta,
        configuracionColegio,

        actualizarConfiguracion

      }}

    >

      <ConsultaAnualProvider anios={aniosEscolares} rol={habilitado ? rolUsuario ?? null : null} errorPeriodos={errorPeriodos}>
        {children}
      </ConsultaAnualProvider>

    </AppContext.Provider>

  );

};
export const useApp = () => {

  const context = useContext(AppContext);

  if (context === undefined) {

    throw new Error("useApp must be used within an AppProvider");

  }

  return context;

};
