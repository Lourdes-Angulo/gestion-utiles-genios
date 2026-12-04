export function estadoLecturasInicio(
  fuentes: readonly string[], pendientes: readonly string[], fallos: Readonly<Record<string, string>> = {},
) {
  const error = fuentes.map(tabla => fallos[tabla]).find(Boolean);
  if (error) return { listo: false, mensaje: "No se pudo completar la consulta.", error };
  if (fuentes.some(tabla => pendientes.includes(tabla))) {
    return { listo: false, mensaje: "Consultando datos…", error: undefined };
  }
  return { listo: true, mensaje: "", error: undefined };
}
