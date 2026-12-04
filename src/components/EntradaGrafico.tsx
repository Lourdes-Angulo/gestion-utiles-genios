import { useEffect, useRef, type ReactNode } from "react";

import type { ColaEntradas } from "../lib/coordinacionGraficos";

type Direccion = "suave" | "vertical" | "horizontal" | "circular";

function barridoCircular(): Keyframe[] {
  const pasos = 24;
  const puntos = 16;
  return Array.from({ length: pasos + 1 }, (_, paso) => {
    const arco = Array.from({ length: puntos + 1 }, (_, punto) => {
      const angulo = -Math.PI / 2 + 2 * Math.PI * paso / pasos * punto / puntos;
      return `${(50 + 100 * Math.cos(angulo)).toFixed(2)}% ${(50 + 100 * Math.sin(angulo)).toFixed(2)}%`;
    });
    return { clipPath: `polygon(50% 50%, ${arco.join(", ")})` };
  });
}

const fotogramas: Record<Direccion, Keyframe[]> = {
  suave: [{ opacity: 0.15, transform: "translateY(12px) scale(0.98)" }, { opacity: 1, transform: "none" }],
  vertical: [{ clipPath: "inset(100% 0 0 0)", opacity: 0.65 }, { clipPath: "inset(0% 0% 0% 0%)", opacity: 1 }],
  horizontal: [{ clipPath: "inset(0 100% 0 0)", opacity: 0.65 }, { clipPath: "inset(0% 0% 0% 0%)", opacity: 1 }],
  circular: barridoCircular(),
};

export function EntradaGrafico({ children, className, listo = true, svg = true, direccion = "suave", id = "", historial, cola }: {
  children: ReactNode;
  className?: string;
  listo?: boolean;
  svg?: boolean;
  direccion?: Direccion;
  id?: string;
  historial?: Set<string>;
  cola?: ColaEntradas;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const local = useRef(new Set<string>());
  useEffect(() => {
    const nodo = contenedor.current;
    const registro = historial ?? local.current;
    if (!nodo || !listo || registro.has(id) || typeof nodo.animate !== "function"
      || typeof IntersectionObserver === "undefined") return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let animacion: Animation | undefined;
    let cancelarEntrada: (() => void) | undefined;

    function medible() {
      if (!visible || !nodo || registro.has(id)) return false;
      // ResponsiveContainer puede crear o medir el SVG después del montaje.
      const superficie = svg ? nodo.querySelector("svg.recharts-surface") : nodo;
      const medidas = superficie?.getBoundingClientRect();
      return Boolean(medidas?.width && medidas.height);
    }

    function animar() {
      cancelarEntrada = undefined;
      if (!nodo || !medible()) return;
      if (!media.matches) {
        animacion = nodo.animate(fotogramas[direccion], { duration: 620, easing: "ease-out" });
      }
      registro.add(id);
      desconectar();
    }

    function iniciar() {
      if (cancelarEntrada || !medible()) return;
      if (cola && !media.matches) cancelarEntrada = cola(animar);
      else animar();
    }

    const interseccion = new IntersectionObserver(([entrada]) => {
      visible = entrada.isIntersecting;
      iniciar();
    });
    const cambios = svg ? new MutationObserver(iniciar) : undefined;
    const dimensiones = typeof ResizeObserver !== "undefined" ? new ResizeObserver(iniciar) : undefined;
    function desconectar() {
      interseccion.disconnect();
      cambios?.disconnect();
      dimensiones?.disconnect();
    }

    cambios?.observe(nodo, { childList: true, subtree: true, attributes: true, attributeFilter: ["width", "height", "viewBox"] });
    dimensiones?.observe(nodo);
    interseccion.observe(nodo);
    const respetarPreferencia = () => { if (media.matches) animacion?.cancel(); };
    media.addEventListener("change", respetarPreferencia);
    return () => {
      cancelarEntrada?.();
      desconectar();
      media.removeEventListener("change", respetarPreferencia);
      animacion?.cancel();
    };
  }, [cola, direccion, historial, id, listo, svg]);

  return <div ref={contenedor} className={className} data-entrada-grafico={id}>{children}</div>;
}
