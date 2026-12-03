type FalloLectura = { code?: string; message: string };

export function requiereCambioInstitucional(valor: unknown): boolean {
  if (typeof valor !== "boolean") {
    throw new Error("El perfil institucional no tiene configurado el estado de cambio de contraseña. Comunícate con Administración.");
  }
  return valor;
}

export function falloLecturaInstitucional(origen: string, error: FalloLectura | null) {
  if (!error) return "";
  return `${origen}${error.code ? ` [${error.code}]` : ""}: ${error.message}`;
}

export function verificarActorLecturas(esperado: string | null | undefined, actor: unknown, error: FalloLectura | null) {
  return falloLecturaInstitucional("Identidad institucional", error)
    || (!esperado || actor !== esperado
      ? "Supabase no reconoce esta sesión como el perfil institucional activo de SIGUE."
      : "");
}
