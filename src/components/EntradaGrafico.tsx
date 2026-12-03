import { useEffect, useRef, type ReactNode } from "react";

type Direccion = "suave" | "vertical" | "horizontal";
const fotogramas: Record<Direccion, Keyframe[]> = {
  suave: [{ opacity: 0.3, transform: "translateY(6px) scale(0.98)" }, { opacity: 1, transform: "none" }],
  vertical: [{ clipPath: "inset(100% 0 0 0)", opacity: 0.65 }, { clipPath: "inset(0)", opacity: 1 }],
  horizontal: [{ clipPath: "inset(0 100% 0 0)", opacity: 0.65 }, { clipPath: "inset(0)", opacity: 1 }],
};

export function EntradaGrafico({ children, className, listo = true, svg = true, direccion = "suave", id = "", historial }: {
  children: ReactNode;
  className?: string;
  listo?: boolean;
  svg?: boolean;
  direccion?: Direccion;
  id?: string;
  historial?: Set<string>;
}) {
  const contenedor = useRef<HTMLDivElement>(null);
  const local = useRef(new Set<string>());
  useEffect(() => {
    const nodo = contenedor.current;
    const registro = historial ?? local.current;
    if (!nodo || !listo || registro.has(id) || typeof IntersectionObserver === "undefined") return;

    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;
    let animacion: Animation | undefined;
    function iniciar() {
      if (!visible || !nodo || registro.has(id)) return;
      // ResponsiveContainer monta las series después de medir el contenedor.
      const serie = svg ? nodo.querySelector(".recharts-sector, .recharts-rectangle, .recharts-line-curve, .recharts-area-area") : null;
      const superficie = svg ? serie?.closest("svg") : nodo;
      if (!superficie || !superficie.getBoundingClientRect().width) return;
      registro.add(id);
      interseccion.disconnect();
      cambios?.disconnect();
      if (media.matches) return;
      animacion = superficie.animate(fotogramas[direccion], { duration: 620, easing: "ease-out" });
    }
    const interseccion = new IntersectionObserver(([entrada]) => {
      visible = entrada.isIntersecting;
      iniciar();
    });
    const cambios = svg ? new MutationObserver(iniciar) : undefined;
    const respetarPreferencia = () => { if (media.matches) animacion?.cancel(); };
    cambios?.observe(nodo, { childList: true, subtree: true });
    interseccion.observe(nodo);
    media.addEventListener("change", respetarPreferencia);
    return () => {
      interseccion.disconnect();
      cambios?.disconnect();
      media.removeEventListener("change", respetarPreferencia);
      animacion?.cancel();
    };
  }, [direccion, historial, id, listo, svg]);

  return <div ref={contenedor} className={className} data-entrada-grafico={id}>{children}</div>;
}
