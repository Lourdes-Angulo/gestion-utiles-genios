-- Reversión operativa: restaura solo la rutina publicada el 2 de diciembre.
-- Antes de ejecutar, comprobar que no existan cambios posteriores de esta rutina.
-- La migración permanece en el historial. Si la reversión debe publicarse,
-- usar este SQL en una nueva migración compensatoria.
BEGIN;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid = to_regprocedure('public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text)')
      AND prosecdef
  ) THEN
    RAISE EXCEPTION 'La corrección de lecturas no está instalada';
  END IF;
END
$$;

CREATE OR REPLACE FUNCTION public.sigue_puede_leer_recepcion_matricula(p_anio uuid, p_matricula uuid, p_estudiante text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(public.sigue_rol_anios() IN ('Administrador','Directora','Secretaria'), false)
    OR EXISTS (
      SELECT 1 FROM public.matriculas m
      JOIN public.anios_escolares a ON a.id = m.anio_id
      WHERE m.id = p_matricula AND m.anio_id = p_anio AND m.estudiante_id = p_estudiante
        AND public.sigue_puede_leer_lista_materiales(a.anio::text, m.nivel, m.grado)
    )
$$;
REVOKE ALL ON FUNCTION public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text) TO authenticated;

COMMIT;
