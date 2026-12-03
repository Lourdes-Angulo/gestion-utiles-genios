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
import { falloLecturaInstitucional, verificarActorLecturas } from '../lib/lecturasInstitucionales';
interface AppContextType {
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
  consultaRecepciones: { lista: boolean; error: string; recepcionesDisponibles?: boolean };
  erroresLecturas: string[];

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
const AppContext = createContext<AppContextType | undefined>(undefined);
const HABILITAR_RECONCILIACION_AUTOMATICA = false;

export const AppProvider = ({ children, cliente, habilitado = false, idUsuario, rolUsuario }: { children: ReactNode; cliente?: SupabaseClient; habilitado?: boolean; idUsuario?: string | null; rolUsuario?: RolSIGUE | null }) => {
  const supabase = cliente ?? supabaseOriginal;
  const [revision, setRevision] = useState(0);
  const [aniosEscolares, setAniosEscolares] = useState<AnioEscolar[]>([]);
  const [errorPeriodos, setErrorPeriodos] = useState('');
  const [matriculas, setMatriculas] = useState<Matricula[]>([]);
  const [asignacionesMateriales, setAsignacionesMateriales] = useState<AsignacionMateriales[]>([]);

  const [estudiantes, setEstudiantes] = useState<Estudiante[]>([]);

  const [utiles, setUtiles] = useState<UtilEscolar[]>([]);

  const [listas, setListas] = useState<ListaUtil[]>([]);

  const [recepcionesAnuales, setRecepciones] = useState<Recepcion[]>([]);
  const [consultaRecepciones, setConsultaRecepciones] = useState<AppContextType["consultaRecepciones"]>({ lista: false, error: "" });
  const [erroresLecturas, setErroresLecturas] = useState<string[]>([]);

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

  const [datosListos, setDatosListos] = useState(false);

  // La identidad visible proviene exclusivamente del perfil institucional autenticado.
  // Nunca usar INITIAL_USERS como perfil real (ni como fuente de autorización).
  const [usuarioActivo, setUsuarioActivo] = useState<Usuario>(INITIAL_USERS[0]);

  useEffect(() => {
    let vigente = true;
    if (!habilitado || !idUsuario || !rolUsuario) return;

    const cargarPerfilActual = async () => {
      const { data, error } = await supabase.from("usuarios")
        .select("*")
        .eq("id", idUsuario)
        .maybeSingle();
      if (!vigente) return;
      if (error || !data) {
        console.error("No se pudo cargar el perfil institucional autenticado:", error?.message ?? "Sin perfil");
        return;
      }
      if (data.rol !== rolUsuario || data.estado !== "Activo") {
        console.error("El perfil institucional no corresponde a la sesión activa.");
        return;
      }
      setUsuarioActivo(data as Usuario);
    };
    void cargarPerfilActual();
    return () => { vigente = false; };
  }, [supabase, habilitado, idUsuario, rolUsuario]);

  useEffect(() => {
    if (!idUsuario) return;
    const perfil = usuarios.find(u => u.id === idUsuario);
    if (perfil && perfil.estado === "Activo" && perfil.rol === rolUsuario) {
      setUsuarioActivo(perfil);
    }
  }, [usuarios, idUsuario, rolUsuario]);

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
    setUtiles([]);
    setMovimientos([]);
    setAlertas([]);
    setDatosListos(false);
    return;
    }
    let vigente = true;
    async function leerFilas(tabla: string, porFecha = false) {
      const filas = [];
      const tamano = 250;
      for (let inicio = 0; vigente; inicio += tamano) {
        const consulta = supabase.from(tabla).select("*");
        if (porFecha) consulta.order("fecha", { ascending: false });
        const { data, error } = await consulta.order("id").range(inicio, inicio + tamano - 1);
        if (error) return { data: null, error };
        filas.push(...data);
        if (data.length < tamano) break;
      }
      return { data: filas, error: null };
    }
    const cargarDatos = async () => {
      const { data: actor, error: errorActor } = await supabase.rpc("sigue_actor_anios");
      if (!vigente) return;
      const errorIdentidad = verificarActorLecturas(idUsuario, actor, errorActor);
      if (errorIdentidad) {
        setAniosEscolares([]);
        setAsignacionesMateriales([]);
        setMatriculas([]);
        setUtiles([]);
        setListas([]);
        setEstudiantes([]);
        setRecepciones([]);
        setMovimientos([]);
        setAlertas([]);
        setDatosListos(false);
        setErrorPeriodos(errorIdentidad);
        setConsultaRecepciones({ lista: true, error: errorIdentidad });
        setErroresLecturas([errorIdentidad]);
        return;
      }
      const { data: periodos, error: errorPeriodos } = await supabase.from('anios_escolares').select('*').order('anio', { ascending: false });
      if (!vigente) return;
      setErrorPeriodos(errorPeriodos
        ? ['42P01', 'PGRST205'].includes(errorPeriodos.code)
          ? 'Consulta anual pendiente. Falta aplicar las migraciones de años escolares.'
          : `No se pudieron consultar los años escolares. ${errorPeriodos.message}`
        : '');
      if (errorPeriodos) setAniosEscolares([]);
      if (errorPeriodos && !['42P01','PGRST205'].includes(errorPeriodos.code)) {
        const aviso = falloLecturaInstitucional("Años escolares", errorPeriodos);
        setConsultaRecepciones({ lista: true, error: aviso });
        setErroresLecturas([aviso]);
        console.error('No se pudieron validar los períodos escolares:', errorPeriodos.message);
        return;
      }
      const activo = (periodos as AnioEscolar[] | null)?.find(a => a.estado === 'Activo');
      const { data: inscripciones, error: errorMatriculas } = errorPeriodos
        ? { data: null, error: errorPeriodos } : await leerFilas('matriculas');
      const { data: evaluacionesStock } = activo ? await supabase.from('evaluaciones_stock').select('*').eq('anio_id', activo.id) : { data: null };
      const { data: asignaciones, error: errorAsignaciones } = idUsuario && (rolUsuario === 'Profesora' || rolUsuario === 'Auxiliar')
        ? await supabase.from('asignaciones_personal_anuales').select('anio_id,nivel,grado').eq('usuario_id', idUsuario)
        : { data: [], error: null };
      if (!vigente) return;
      if (errorAsignaciones) console.error('No se pudieron consultar las asignaciones anuales:', errorAsignaciones.message);
      setAsignacionesMateriales((asignaciones ?? []) as AsignacionMateriales[]);
      setAniosEscolares((periodos ?? []) as AnioEscolar[]);
      setMatriculas((inscripciones ?? []) as Matricula[]);
      if (!errorPeriodos && periodos?.length) setConfiguracionColegio(prev => ({ ...prev, anioEscolar: activo ? String(activo.anio) : '' }));

      // Útiles

      const { data: utilesData, error: utilesError } = await leerFilas("utiles");
      if (!vigente) return;

      if (utilesError) {
        setUtiles([]);

        console.error("Error cargando útiles desde Supabase:", utilesError.message);

      } else if (utilesData) {

        setUtiles(utilesData.map(u => {
          const evaluacion = (evaluacionesStock as EvaluacionStock[] | null)?.find(e => e.util_id === u.id);
          return { ...u, stockDisponible: evaluacion?.bueno ?? u.stockActual, stockComprometido: evaluacion?.comprometido ?? 0, stockNoApto: evaluacion ? evaluacion.deteriorado + evaluacion.vencido + evaluacion.inutilizable : 0 };
        }) as UtilEscolar[]);

      }
      // Estudiantes

      const { data: estudiantesData, error: estudiantesError } = await leerFilas("estudiantes");
      if (!vigente) return;

      if (estudiantesError) {
        setEstudiantes([]);

        console.error("Error cargando estudiantes desde Supabase:", estudiantesError.message);

      } else if (estudiantesData) {

        setEstudiantes(estudiantesData as Estudiante[]);

      }
      // Usuarios (perfiles: nombre, rol, permisos)

      const { data: usuariosData, error: usuariosError } = await supabase.from("usuarios").select("*").order("id");
      if (!vigente) return;

      if (usuariosError) {

        console.error("Error cargando usuarios desde Supabase:", usuariosError.message);

      } else if (usuariosData) {

        setUsuarios(usuariosData as Usuario[]);

      }
      // Listas de útiles

      const { data: listasData, error: listasError } = await leerFilas("listas_utiles");
      if (!vigente) return;

      if (listasError) {
        setListas([]);

        console.error("Error cargando listas desde Supabase:", listasError.message);

      } else if (listasData) {

        setListas(listasData as ListaUtil[]);

      }
      // Movimientos (ordenados por fecha, más reciente primero)

      const { data: movimientosData, error: movimientosError } = await leerFilas("movimientos", true);
      if (!vigente) return;

      if (movimientosError) {

        console.error("Error cargando movimientos desde Supabase:", movimientosError.message);

      } else if (movimientosData) {

        setMovimientos(movimientosData as Movimiento[]);

      }
      // Alertas

      const { data: alertasData, error: alertasError } = await supabase.from("alertas").select("*").order("id", { ascending: false });
      if (!vigente) return;

      if (alertasError) {

        console.error("Error cargando alertas desde Supabase:", alertasError.message);

      } else if (alertasData) {

        setAlertas(alertasData as Alerta[]);

      }
      // Recepciones

      const { data: recepcionesData, error: recepcionesError } = await leerFilas("recepciones");
      if (!vigente) return;

      if (recepcionesError) {
        setRecepciones([]);

        console.error("Error cargando recepciones desde Supabase:", recepcionesError.message);

      } else if (recepcionesData) {

        setRecepciones(recepcionesData as Recepcion[]);

      }
      // Todos los datos cargados: habilita el recálculo automático de alertas

      const erroresRecepcion = [
        falloLecturaInstitucional("Matrículas", errorMatriculas),
        falloLecturaInstitucional("Listas", listasError),
        falloLecturaInstitucional("Recepciones", recepcionesError),
      ].filter(Boolean);
      setConsultaRecepciones({ lista: true, error: erroresRecepcion.join(" · "), recepcionesDisponibles: !recepcionesError });
      setErroresLecturas([
        ...erroresRecepcion,
        falloLecturaInstitucional("Catálogo", utilesError),
        falloLecturaInstitucional("Estudiantes", estudiantesError),
        falloLecturaInstitucional("Asignaciones anuales", errorAsignaciones),
        !errorPeriodos && !periodos?.length ? "Supabase no devolvió años escolares visibles para esta sesión." : "",
      ].filter(Boolean));
      setDatosListos(true);

    };

    void cargarDatos().catch(error => {
      if (!vigente) return;
      const aviso = "No se completó la consulta institucional. Vuelve a cargar los datos.";
      setErroresLecturas([aviso]);
      setConsultaRecepciones({ lista: true, error: aviso });
      console.error(aviso, error);
    });
    return () => { vigente = false; };
  }, [supabase, habilitado, idUsuario, rolUsuario, revision]);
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

    for (const a of aResolver) {

      await supabase.from("alertas").update({ resuelta: true }).eq("id", a.id);

    }
    // Actualizar textos desactualizados en Supabase

    for (const item of aActualizar) {

      await supabase.from("alertas").update(item.nuevo).eq("id", item.id);

    }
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
        consultaRecepciones,
        erroresLecturas,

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
