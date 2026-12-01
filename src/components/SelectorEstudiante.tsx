import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { ChevronDown } from "lucide-react";
import type { Estudiante } from "../types";

type OpcionEstudiante = Pick<Estudiante, "id" | "nombres" | "apellidos" | "nivel" | "grado"> &
  Partial<Pick<Estudiante, "codigo" | "dni">>;

type Props = {
  estudiantes: OpcionEstudiante[];
  value: string;
  onChange: (id: string) => void;
};

function normalizar(texto: string) {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export default function SelectorEstudiante({ estudiantes, value, onChange }: Props) {
  const id = useId();
  const listaId = `${id}-opciones`;
  const campo = useRef<HTMLInputElement>(null);
  const contenedor = useRef<HTMLDivElement>(null);
  const lista = useRef<HTMLUListElement>(null);
  const [abierto, setAbierto] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [activoId, setActivoId] = useState<string | null>(null);
  const seleccionado = estudiantes.find(est => est.id === value);
  const expandido = abierto && estudiantes.length > 0;
  const terminos = normalizar(busqueda).trim().split(/\s+/).filter(Boolean);
  const opciones = estudiantes.filter(est => {
    const texto = normalizar([est.nombres, est.apellidos, est.codigo, est.dni].join(" "));
    return terminos.every(termino => texto.includes(termino));
  });
  const indiceActivo = opciones.findIndex(est => est.id === activoId);
  const opcionId = (indice: number) => `${listaId}-${indice}`;

  useEffect(() => {
    if (!expandido && campo.current === document.activeElement) campo.current?.select();
  }, [expandido]);

  useEffect(() => {
    if (!expandido) return;
    function cerrarFuera(evento: PointerEvent) {
      if (evento.target instanceof Node && !contenedor.current?.contains(evento.target)) {
        setAbierto(false);
        setBusqueda("");
        setActivoId(null);
      }
    }
    document.addEventListener("pointerdown", cerrarFuera);
    return () => document.removeEventListener("pointerdown", cerrarFuera);
  }, [expandido]);

  function cerrar() {
    setAbierto(false);
    setBusqueda("");
    setActivoId(null);
  }

  function elegir(estudiante: OpcionEstudiante) {
    if (estudiante.id !== value) onChange(estudiante.id);
    cerrar();
  }

  function manejarTecla(evento: KeyboardEvent<HTMLInputElement>) {
    if (evento.nativeEvent.isComposing) return;
    if (evento.key === "Escape" && expandido) {
      evento.preventDefault();
      evento.stopPropagation();
      cerrar();
    } else if (evento.key === "Enter" && expandido) {
      evento.preventDefault();
      if (indiceActivo >= 0) elegir(opciones[indiceActivo]);
    } else if (evento.key === "ArrowDown" || evento.key === "ArrowUp") {
      evento.preventDefault();
      setAbierto(true);
      const abajo = evento.key === "ArrowDown";
      const siguiente = indiceActivo < 0
        ? (abajo ? 0 : opciones.length - 1)
        : Math.max(0, Math.min(opciones.length - 1, indiceActivo + (abajo ? 1 : -1)));
      setActivoId(opciones[siguiente]?.id ?? null);
      requestAnimationFrame(() => {
        lista.current?.children[siguiente]?.scrollIntoView({ block: "nearest" });
      });
    }
  }

  return <div
    ref={contenedor}
    className="space-y-1.5"
    onBlur={evento => {
      if (evento.relatedTarget instanceof Node && !evento.currentTarget.contains(evento.relatedTarget)) cerrar();
    }}
  >
    <label htmlFor={id} className="block uppercase tracking-wide text-slate-500">Seleccionar Estudiante</label>
    <div className="flex rounded-xl border border-slate-200 bg-slate-50 focus-within:border-emerald-500 focus-within:bg-white">
      <input
        ref={campo}
        id={id}
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expandido}
        aria-controls={listaId}
        aria-activedescendant={expandido && indiceActivo >= 0 ? opcionId(indiceActivo) : undefined}
        autoComplete="off"
        disabled={!estudiantes.length}
        placeholder="Buscar por nombre, apellido o código"
        value={expandido ? busqueda : seleccionado ? `${seleccionado.apellidos}, ${seleccionado.nombres}` : ""}
        onFocus={evento => { if (!expandido) evento.currentTarget.select(); }}
        onChange={evento => {
          setBusqueda(evento.target.value);
          setActivoId(null);
          setAbierto(true);
          if (lista.current) lista.current.scrollTop = 0;
        }}
        onKeyDown={manejarTecla}
        className="min-w-0 flex-1 rounded-l-xl bg-transparent p-3 text-base text-slate-700 outline-none disabled:opacity-60 sm:text-sm"
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label={expandido ? "Cerrar listado de estudiantes" : "Mostrar todos los estudiantes"}
        aria-controls={listaId}
        aria-expanded={expandido}
        disabled={!estudiantes.length}
        onMouseDown={evento => evento.preventDefault()}
        onClick={() => {
          if (expandido) cerrar();
          else {
            campo.current?.focus({ preventScroll: true });
            setAbierto(true);
          }
        }}
        className="shrink-0 rounded-r-xl px-3 text-emerald-700 hover:bg-emerald-50 disabled:opacity-60"
      >
        <ChevronDown aria-hidden="true" size={18} className={expandido ? "rotate-180" : undefined} />
      </button>
    </div>
    <ul
      ref={lista}
      id={listaId}
      role="listbox"
      aria-label="Estudiantes disponibles"
      hidden={!expandido || !opciones.length}
      onMouseDown={evento => evento.preventDefault()}
      className="max-h-[min(15rem,35dvh)] overflow-y-auto overscroll-contain rounded-xl border border-slate-200 bg-white shadow-sm"
    >
      {expandido && opciones.map((estudiante, indice) => (
        <li
          key={estudiante.id}
          id={opcionId(indice)}
          role="option"
          aria-selected={estudiante.id === value}
          onClick={() => elegir(estudiante)}
          className={`cursor-pointer px-3 py-2.5 hover:bg-emerald-50 ${indice === indiceActivo ? "bg-emerald-100" : ""}`}
        >
          <span className="block text-sm font-semibold text-slate-800">{estudiante.apellidos}, {estudiante.nombres}</span>
          <span className="text-xs text-slate-600">{estudiante.nivel} · {estudiante.grado}{estudiante.codigo ? ` · ${estudiante.codigo}` : ""}</span>
        </li>
      ))}
    </ul>
    {expandido && !opciones.length && <p role="status" className="rounded-xl border border-slate-200 bg-white p-3 text-slate-600">No se encontraron estudiantes</p>}
  </div>;
}
