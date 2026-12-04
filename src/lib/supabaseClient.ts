
import {
  createClient,
  type Session,
} from "@supabase/supabase-js";

export const entradaEvaluadores = typeof document !== "undefined" && !!document.querySelector('meta[name="sigue-entrada"][content="evaluadores"]');
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;

if (!entradaEvaluadores && (!supabaseUrl || !supabaseAnonKey)) {
  throw new Error(
    "Faltan las variables de entorno de Supabase."
  );
}

export const supabase = entradaEvaluadores ? new Proxy({} as ReturnType<typeof createClient>, {
  get() { throw new Error("Cliente institucional deshabilitado en evaluación."); },
}) : createClient(
  supabaseUrl,
  supabaseAnonKey
);

// Estado temporal de recuperación, solo en memoria.
let sesionRecuperacion: Session | null = null;

const observadores = new Set<() => void>();

function notificarCambio() {
  observadores.forEach((avisar) => avisar());
}

// Escuchar desde el inicio, no cuando se abra la vista.
if (!entradaEvaluadores) supabase.auth.onAuthStateChange((evento, sesion) => {
  if (evento === "PASSWORD_RECOVERY") {
    sesionRecuperacion = sesion;
    notificarCambio();
  }

  if (evento === "SIGNED_OUT") {
    sesionRecuperacion = null;
    notificarCambio();
  }
});

export function obtenerSesionRecuperacion() {
  return sesionRecuperacion;
}

export function limpiarSesionRecuperacion() {
  sesionRecuperacion = null;
  notificarCambio();
}

export function escucharSesionRecuperacion(
  avisar: () => void
) {
  observadores.add(avisar);

  return () => {
    observadores.delete(avisar);
  };
}
