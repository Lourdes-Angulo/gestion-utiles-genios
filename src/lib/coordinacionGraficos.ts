// Agrupa los gráficos que ya están visibles y medidos. Nunca espera por datos.
export function crearColaEntradas(
  solicitarFotograma: (ejecutar: FrameRequestCallback) => number = requestAnimationFrame,
  cancelarFotograma: (id: number) => void = cancelAnimationFrame,
) {
  const pendientes = new Set<() => void>();
  let fotograma: number | undefined;
  return (ejecutar: () => void) => {
    pendientes.add(ejecutar);
    if (fotograma === undefined) {
      fotograma = solicitarFotograma(() => {
        fotograma = undefined;
        const entradas = [...pendientes];
        pendientes.clear();
        entradas.forEach(entrada => entrada());
      });
    }
    return () => {
      pendientes.delete(ejecutar);
      if (pendientes.size === 0 && fotograma !== undefined) {
        cancelarFotograma(fotograma);
        fotograma = undefined;
      }
    };
  };
}

export type ColaEntradas = ReturnType<typeof crearColaEntradas>;


export function medirGruposInicio() {
  const inicio = performance.now();
  const grupos = new Set<string>();
  let primero: number | undefined;
  return (grupo: "stock" | "movimientos") => {
    if (!import.meta.env?.DEV || grupos.has(grupo)) return;
    grupos.add(grupo);
    const ahora = performance.now();
    primero ??= ahora;
    console.debug("[SIGUE rendimiento]", "Inicio · gráficos listos", grupo,
      Math.round(ahora - inicio), "ms desde montaje",
      Math.round(ahora - primero), "ms desde el primer grupo");
  };
}
