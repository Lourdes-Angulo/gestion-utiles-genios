import { registrarAcceso, type EventoAcceso } from './lib/accesosSistema';
import { medirLectura } from './lib/rendimientoLecturas';
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useClerk } from "@clerk/react";
import { useSupabaseClerk } from "./lib/useSupabaseClerk";
import type { Session } from "@supabase/supabase-js";
import { AppProvider, useApp } from "./context/AppContext";
import { requiereCambioInstitucional } from "./lib/lecturasInstitucionales";
import { supabase } from "./lib/supabaseClient";
import Sidebar from "./components/Sidebar";
import Header from "./components/Header";
import Login from "./components/Login";
const ViewInicio = lazy(() => import("./components/ViewInicio"));
const ViewInicioPersonal = lazy(() => import("./components/ViewInicioPersonal"));
const ViewEstudiantes = lazy(() => import("./components/ViewEstudiantes"));
const ViewEstudiantesAsignados = lazy(() => import("./components/ViewEstudiantesAsignados"));
const ViewUtiles = lazy(() => import("./components/ViewUtiles"));
const ViewListasUtiles = lazy(() => import("./components/ViewListasUtiles"));
const ViewRecepcion = lazy(() => import("./components/ViewRecepcion"));
const ViewControlStock = lazy(() => import("./components/ViewControlStock"));
const ViewMovimientos = lazy(() => import("./components/ViewMovimientos"));
const ViewPrediccion = lazy(() => import("./components/ViewPrediccion"));
const ViewAlertas = lazy(() => import("./components/ViewAlertas"));
const ViewReportes = lazy(() => import("./components/ViewReportes"));
const ViewUsuarios = lazy(() => import("./components/ViewUsuarios"));
const ViewAuditoria = lazy(() => import("./components/ViewAuditoria"));
const ViewMiPerfil = lazy(() => import("./components/ViewMiPerfil"));
const ViewVerificarCorreo = lazy(() => import("./components/ViewVerificarCorreo"));
const ViewRestablecerContrasena = lazy(() => import("./components/ViewRestablecerContrasena"));
const ViewCambioObligatorio = lazy(() => import("./components/ViewCambioObligatorio"));
import { esRolSIGUE, puedeAbrir, type RolSIGUE } from "./lib/permisosRoles";
import { limpiarDemo } from './lib/demoAniosStorage';
const ViewAniosEscolares = lazy(() => import("./components/ViewAniosEscolares"));
const ConsultaPeriodo = lazy(() => import("./components/ConsultaPeriodo"));
import { useConsultaAnual } from './context/ConsultaAnualContext';
import { requiereConsultaAnual, vistasAnuales } from './lib/consultaAnual';

type Props = { onLogout: () => void; rol: RolSIGUE };
type PerfilValidado = { id: string; rol: RolSIGUE; requiereCambio: boolean };
// Cada pantalla se descarga recién cuando alguien la abre (software verde).
const Cargando = () => <div className="flex flex-1 items-center justify-center p-6 text-sm text-slate-500">Cargando...</div>;
const INACTIVIDAD_MS = 10 * 60 * 1000;
const ACTIVIDAD_KEY = "sigue:ultima_actividad";

function MainLayout({ onLogout, rol }: Props) {
  const { erroresLecturas, recargarDatos, lecturasInicialesPendientes, solicitarMovimientos } = useApp();
  const [estudianteRecepcionId, setEstudianteRecepcionId] = useState<string | null>(null);
  const claveVista = `sigue:vista:${rol}`;
  const [vistaSolicitada, setVistaSolicitada] = useState(() => {
    if (window.location.hash.startsWith("#/verificar-correo")) return "verificar_correo";
    return localStorage.getItem(claveVista) ?? "inicio";
  });

  useEffect(() => {
    if (puedeAbrir(rol, vistaSolicitada)) localStorage.setItem(claveVista, vistaSolicitada);
  }, [rol, vistaSolicitada, claveVista]);

  const vistaActiva = puedeAbrir(rol, vistaSolicitada) ? vistaSolicitada : "inicio";
  const [consultaEstudiantesAbierta, setConsultaEstudiantesAbierta] = useState(false);
  useEffect(() => {
    if (vistaActiva !== "reportes") setConsultaEstudiantesAbierta(false);
  }, [vistaActiva]);
  const consultaEstudiantes = {
    abierta: consultaEstudiantesAbierta,
    alternar: () => setConsultaEstudiantesAbierta(abierta => !abierta),
  };
  const { modo, seleccionado, errorPeriodos } = useConsultaAnual();
  const esPersonal = rol === "Profesora" || rol === "Auxiliar";
  useEffect(() => {
    if (modo !== "demo" && ["reportes", "movimientos", "control_stock", "prediccion"].includes(vistaActiva)) solicitarMovimientos();
  }, [modo, vistaActiva, solicitarMovimientos]);
  const consultaAnual = vistaActiva === "estudiantes" && esPersonal ? modo === "demo"
    : requiereConsultaAnual(vistaActiva, modo, seleccionado);
  const [vistasMontadas, setVistasMontadas] = useState<string[]>([]);
  useEffect(() => {
    if (!consultaAnual) setVistasMontadas(anteriores => anteriores.includes(vistaActiva) ? anteriores : [...anteriores, vistaActiva]);
  }, [vistaActiva, consultaAnual]);
  const vistasConFormulario = consultaAnual ? vistasMontadas : [...new Set([...vistasMontadas, vistaActiva])];
  const setVistaActiva = (vista: string) => {
    setEstudianteRecepcionId(null);
    setVistaSolicitada(puedeAbrir(rol, vista) ? vista : "inicio");
  };
  const abrirRecepcionEstudiante = (id: string) => {
    if (!puedeAbrir(rol, "recepcion")) return;
    setEstudianteRecepcionId(id);
    setVistaSolicitada("recepcion");
  };

  const dependencias: Record<string, string[]> = {
    inicio: [],
    estudiantes: ["años", "matriculas", "estudiantes", "asignaciones", "usuarios"],
    listas: ["años", "listas", "asignaciones", "usuarios", "utiles"],
    utiles: ["años", "utiles", "listas", "asignaciones", "usuarios"],
    recepcion: ["años", "matriculas", "listas", "recepciones", "estudiantes", "asignaciones", "usuarios"],
    control_stock: ["años", "utiles", "movimientos", "listas"],
    movimientos: ["años", "movimientos", "utiles"],
    prediccion: ["años", "movimientos", "utiles"],
    alertas: ["alertas", "utiles"],
    reportes: ["años", "matriculas", "listas", "recepciones", "estudiantes", "asignaciones", "usuarios", "movimientos", "utiles"],
    anios_escolares: ["años", "usuarios"],
    mi_perfil: ["usuarios"],
  };

  function renderVista(vista: string) {
    if (modo !== "demo" && dependencias[vista]?.some(tabla => lecturasInicialesPendientes.includes(tabla))) {
      return <p role="status" className="m-4 rounded-xl border border-emerald-100 bg-white p-4 text-sm text-emerald-900">Consultando datos del módulo…</p>;
    }
    switch (vista) {
      case "inicio":
        return rol === "Profesora" || rol === "Auxiliar"
          ? <ViewInicioPersonal rol={rol} setVistaActiva={setVistaActiva} />
          : <ViewInicio setVistaActiva={setVistaActiva} />;
      case "anios_escolares": return <ViewAniosEscolares />;
      case "estudiantes": return esPersonal
        ? <ViewEstudiantesAsignados />
        : <ViewEstudiantes onVerLista={abrirRecepcionEstudiante} />;
      case "utiles": return <ViewUtiles />;
      case "listas": return <ViewListasUtiles />;
      case "recepcion": return <ViewRecepcion estudianteSeleccionadoId={estudianteRecepcionId} onLimpiarSeleccion={() => setEstudianteRecepcionId(null)} />;
      case "control_stock": return <ViewControlStock />;
      case "movimientos": return <ViewMovimientos />;
      case "prediccion": return <ViewPrediccion />;
      case "alertas": return <ViewAlertas />;
      case "reportes": return <ViewReportes consultaEstudiantes={consultaEstudiantes} />;
      case "usuarios": return <ViewUsuarios />;
      case "auditoria": return <ViewAuditoria />;
      case "mi_perfil": return <ViewMiPerfil />;
      case "verificar_correo": return <ViewVerificarCorreo />;
      default: return <ViewInicio setVistaActiva={setVistaActiva} />;
    }
  }

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 font-sans antialiased text-slate-800">
      <Sidebar vistaActiva={vistaActiva} setVistaActiva={setVistaActiva} onLogout={onLogout} rol={rol} />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header vistaActiva={vistaActiva} setVistaActiva={setVistaActiva} />
        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {modo !== "demo" && erroresLecturas.length > 0 && (
            <div role="alert" className="shrink-0 space-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900">
              {erroresLecturas.map(aviso => <p key={aviso}>{aviso}</p>)}
              <button type="button" onClick={recargarDatos} className="font-semibold underline">Reintentar consulta</button>
            </div>
          )}
          {modo === 'demo' && !consultaAnual && vistaActiva !== 'anios_escolares' && <p className="shrink-0 bg-amber-50 px-4 py-2 text-xs text-amber-900">Consulta anual en modo demostración. Este módulo institucional está pendiente de integración con la simulación.</p>}
          {modo !== 'demo' && !seleccionado && vistasAnuales.includes(vistaActiva) && !lecturasInicialesPendientes.includes('años') && <p role="status" className="shrink-0 bg-amber-50 px-4 py-2 text-xs text-amber-900">{errorPeriodos || 'Integración anual pendiente. Registros operativos sin período verificado.'}</p>}
          {vistasConFormulario.filter(vista => puedeAbrir(rol, vista)).map(vista => <div key={vista} hidden={vista !== vistaActiva || consultaAnual} style={{ display: vista !== vistaActiva || consultaAnual ? 'none' : undefined }} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <Suspense fallback={<Cargando />}>{renderVista(vista)}</Suspense>
          </div>)}
          {consultaAnual && (modo !== "demo" && dependencias[vistaActiva]?.some(tabla => lecturasInicialesPendientes.includes(tabla))
            ? <p role="status" className="m-4 rounded-xl bg-white p-4 text-sm">Consultando el período escolar…</p>
            : <Suspense fallback={<Cargando />}><ConsultaPeriodo vista={vistaActiva} consultaEstudiantes={consultaEstudiantes} /></Suspense>)}
        </main>
      </div>
    </div>
  );
}

export default function App() {
  const clerk = useClerk();
  const { cliente: supabaseClerk, isLoaded: clerkCargado, isSignedIn, clerkUserId } = useSupabaseClerk();
  const [sesionSupabase, setSesionSupabase] = useState<Session | null>(null);
  const [supabaseInicializado, setSupabaseInicializado] = useState(false);
  const [rol, setRol] = useState<RolSIGUE | null>(null);
  const [perfilId, setPerfilId] = useState<string | null>(null);
  const [identidadValidada, setIdentidadValidada] = useState<string | null>(null);
  const [requiereCambio, setRequiereCambio] = useState(false);
  const [verificandoSesion, setVerificandoSesion] = useState(true);
  const [errorAcceso, setErrorAcceso] = useState("");
  const [reintento, setReintento] = useState(0);

  const esRutaRecuperacion = window.location.pathname === "/restablecer-contrasena";
  const esClerk = isSignedIn === true && !!clerkUserId;
  const identidadActual = esClerk ? `clerk:${clerkUserId}` : sesionSupabase ? `supabase:${sesionSupabase.user.id}` : null;

  const verificarSupabase = useCallback(async (session: Session): Promise<PerfilValidado> => {
    const { data: auth, error: authError } = await medirLectura("validación de sesión Supabase", () => supabase.auth.getUser());
    if (authError || !auth.user || auth.user.id !== session.user.id) {
      throw new Error("No se pudo validar tu sesión de Supabase.");
    }
    const { data, error } = await medirLectura("perfil Supabase", () => supabase.from("usuarios")
      .select("id, rol, estado, debe_cambiar_contrasena")
      .eq("authUserId", auth.user.id).maybeSingle());
    if (error) throw new Error("No se pudo consultar tu perfil: " + error.message);
    if (!data || data.estado !== "Activo" || !esRolSIGUE(data.rol)) {
      throw new Error("Tu perfil no está activo o no tiene permisos configurados.");
    }
    return { id: data.id, rol: data.rol, requiereCambio: requiereCambioInstitucional(data.debe_cambiar_contrasena) };
  }, []);

  const verificarClerk = useCallback(async (id: string): Promise<PerfilValidado> => {
    const { data, error } = await medirLectura("perfil Clerk", () => supabaseClerk.from("usuarios")
      .select("id, rol, estado, debe_cambiar_contrasena")
      .eq("clerk_user_id", id).maybeSingle());
    if (error) throw new Error("Supabase rechazó la consulta del perfil Clerk: " + error.message);
    if (!data || data.estado !== "Activo" || !esRolSIGUE(data.rol) || !["Profesora", "Auxiliar"].includes(data.rol)) {
      throw new Error("La cuenta de Clerk no tiene un perfil institucional activo de Profesora o Auxiliar.");
    }
    return { id: data.id, rol: data.rol, requiereCambio: requiereCambioInstitucional(data.debe_cambiar_contrasena) };
  }, [supabaseClerk]);

  // INITIAL_SESSION evita que la aplicación decida antes de leer la sesión guardada.
  useEffect(() => {
    let activo = true;
    const inicioRestauracion = performance.now();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((evento, session) => {
      queueMicrotask(() => {
        if (!activo) return;
        setSesionSupabase(session);
        if (evento === "INITIAL_SESSION") {
          if (import.meta.env.DEV) console.debug("[SIGUE rendimiento]", "restauración Supabase desde montaje", Math.round(performance.now() - inicioRestauracion), "ms");
          setSupabaseInicializado(true);
        }
      });
    });
    return () => { activo = false; subscription.unsubscribe(); };
  }, []);

  const limpiarEstado = useCallback(() => {
    limpiarDemo();
    setRol(null);
    setPerfilId(null);
    setIdentidadValidada(null);
    setRequiereCambio(false);
    setErrorAcceso("");
  }, []);

  const cerrarSesion = async (evento: EventoAcceso = "Solicitud de cierre") => {
    try {
      if (esClerk || sesionSupabase) {
        await registrarAcceso(esClerk ? supabaseClerk : supabase, evento).catch(() => undefined);
      }
      if (esClerk) await clerk.signOut();
      if (sesionSupabase) {
        const { error } = await supabase.auth.signOut();
        if (error) throw error;
      }
    } catch (e) {
      setErrorAcceso(e instanceof Error ? e.message : "No se pudo cerrar la sesión.");
      return;
    }
    localStorage.removeItem(ACTIVIDAD_KEY);
    for (const nombreRol of ["Administrador", "Directora", "Secretaria", "Profesora", "Auxiliar"]) {
      localStorage.removeItem(`sigue:vista:${nombreRol}`);
    }
    sessionStorage.removeItem("sigue:demo:vista");
    localStorage.removeItem("sesion_colegio_iniciada");
    localStorage.removeItem("sesion_colegio_usuario_id");
    limpiarEstado();
    setSesionSupabase(null);
  };

  useEffect(() => {
    if (!clerkCargado || !supabaseInicializado) return;
    let activo = true;
    setErrorAcceso("");

    // Cuando no hay sesión, mostrar directamente el formulario de acceso.
    if (!identidadActual) {
      limpiarEstado();
      setVerificandoSesion(false);
      return () => { activo = false; };
    }

    // No desmontar módulos ni formularios al actualizar tokens de la MISMA identidad.
    if (identidadValidada === identidadActual && rol && perfilId) {
      setVerificandoSesion(false);
      return () => { activo = false; };
    }

    setVerificandoSesion(true);
    const verificar = async () => {
      try {
        const perfil = esClerk && clerkUserId
          ? await verificarClerk(clerkUserId)
          : sesionSupabase
            ? await verificarSupabase(sesionSupabase)
            : null;
        if (!activo) return;
        if (!perfil) throw new Error("No se encontró una sesión institucional válida.");
        setRol(perfil.rol);
        setPerfilId(perfil.id);
        setIdentidadValidada(identidadActual);
        setRequiereCambio(perfil.requiereCambio);
        if (!perfil.requiereCambio) void registrarAcceso(esClerk ? supabaseClerk : supabase, "Inicio verificado").catch(() => undefined);
      } catch (e) {
        if (!activo) return;
        setIdentidadValidada(null);
        setRol(null);
        setPerfilId(null);
        setErrorAcceso(e instanceof Error ? e.message : "No se pudo verificar tu perfil.");
      } finally {
        if (activo) setVerificandoSesion(false);
      }
    };
    queueMicrotask(() => { if (activo) void verificar(); });
    return () => { activo = false; };
  }, [clerkCargado, supabaseInicializado, identidadActual, identidadValidada, rol, perfilId, esClerk, clerkUserId, supabaseClerk, sesionSupabase?.user.id, verificarClerk, verificarSupabase, limpiarEstado, reintento]);

  // Cerrar sesión tras 10 minutos de inactividad real, sin reiniciar al cambiar pestaña.
  useEffect(() => {
    if (!clerkCargado || !supabaseInicializado || (!esClerk && !sesionSupabase)) return;
    let cerrando = false;
    const ahora = Date.now();
    const anterior = Number(localStorage.getItem(ACTIVIDAD_KEY));
    if (!Number.isFinite(anterior) || anterior <= 0 || anterior > ahora) {
      localStorage.setItem(ACTIVIDAD_KEY, String(ahora));
    }
    let ultimoRegistro = 0;
    const comprobar = () => {
      if (cerrando) return;
      const ultimo = Number(localStorage.getItem(ACTIVIDAD_KEY));
      if (ultimo > 0 && Date.now() - ultimo >= INACTIVIDAD_MS) {
        cerrando = true;
        void cerrarSesion("Solicitud por inactividad");
      }
    };
    const marcarActividad = () => {
      if (cerrando) return;
      const actual = Date.now();
      const ultimo = Number(localStorage.getItem(ACTIVIDAD_KEY));
      if (ultimo > 0 && actual - ultimo >= INACTIVIDAD_MS) {
        comprobar();
        return;
      }
      if (actual - ultimoRegistro < 1000) return;
      ultimoRegistro = actual;
      localStorage.setItem(ACTIVIDAD_KEY, String(actual));
    };
    const eventos = ["pointerdown", "keydown", "scroll", "touchstart"] as const;
    eventos.forEach(evento => window.addEventListener(evento, marcarActividad, { passive: true }));
    const intervalo = window.setInterval(comprobar, 5000);
    comprobar();
    return () => {
      eventos.forEach(evento => window.removeEventListener(evento, marcarActividad));
      window.clearInterval(intervalo);
    };
    // Se vincula a cambios de identidad, no a renovaciones del token.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clerkCargado, supabaseInicializado, esClerk, !!sesionSupabase]);

  const comprobarCambio = async () => {
    const perfil = esClerk && clerkUserId
      ? await verificarClerk(clerkUserId)
      : sesionSupabase ? await verificarSupabase(sesionSupabase) : null;
    if (!perfil || perfil.requiereCambio) {
      throw new Error("El cambio de contraseña todavía no está confirmado en Supabase.");
    }
    setRol(perfil.rol);
    setPerfilId(perfil.id);
    setRequiereCambio(false);
    void registrarAcceso(esClerk ? supabaseClerk : supabase, "Inicio verificado").catch(() => undefined);
  };

  if (!clerkCargado || !supabaseInicializado || verificandoSesion) {
    return <div className="flex h-screen items-center justify-center bg-slate-50 text-slate-600">Verificando sesión y permisos...</div>;
  }

  const autenticado = esClerk || !!sesionSupabase;
  const cliente = esClerk ? supabaseClerk : supabase;
  const perfilVigente = identidadActual !== null && identidadValidada === identidadActual;
  const permitirDatos = autenticado && perfilVigente && !!rol && !requiereCambio;


  return (
    <AppProvider key={JSON.stringify([identidadActual, perfilId, rol])} cliente={cliente} habilitado={permitirDatos} idUsuario={perfilId} rolUsuario={rol}>
      <Suspense fallback={<Cargando />}>
      {esRutaRecuperacion ? <ViewRestablecerContrasena />
        : !autenticado ? <Login onLoginSuccess={() => { /* onAuthStateChange actualiza la sesión */ }} />
        : autenticado && perfilVigente && rol && requiereCambio
          ? <ViewCambioObligatorio proveedor={esClerk ? "clerk" : "supabase"} onCompletado={comprobarCambio} onLogout={() => cerrarSesion()} />
        : autenticado && perfilVigente && rol
          ? <MainLayout rol={rol} onLogout={() => cerrarSesion()} />
          : <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
              <div className="max-w-md space-y-4 rounded-2xl border bg-white p-6 text-center">
                <h2 className="font-bold text-slate-800">No se pudo validar la sesión</h2>
                <p className="text-sm text-rose-700">{errorAcceso || "No se pudo verificar tu perfil."}</p>
                <div className="flex justify-center gap-2">
                  <button type="button" className="rounded-xl bg-emerald-600 px-5 py-2 text-white" onClick={() => setReintento(n => n + 1)}>Reintentar</button>
                  <button type="button" className="rounded-xl bg-rose-50 px-5 py-2 text-rose-700" onClick={() => void cerrarSesion()}>Cerrar sesión</button>
                </div>
              </div>
            </div>}
      </Suspense>
    </AppProvider>
  );
}
