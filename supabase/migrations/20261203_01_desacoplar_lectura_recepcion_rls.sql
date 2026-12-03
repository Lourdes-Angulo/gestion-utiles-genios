BEGIN;

-- Fallar antes de cambiar funciones si falta alguna publicación previa.
DO $$
BEGIN
  IF to_regprocedure('public.sigue_puede_leer_lista_materiales(text,text,text)') IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM pg_proc
      WHERE oid = to_regprocedure('public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text)')
        AND NOT prosecdef
    )
    OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.recepciones'::regclass AND relrowsecurity)
    OR NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.matriculas'::regclass AND relrowsecurity)
    OR (SELECT count(*) FROM pg_policies
        WHERE schemaname = 'public' AND tablename = 'recepciones' AND cmd = 'SELECT'
          AND 'authenticated'::name = ANY(roles)
          AND qual LIKE '%sigue_puede_leer_recepcion_matricula%'
          AND ((policyname = 'sigue_lectura_recepcion_por_matricula' AND permissive = 'PERMISSIVE')
            OR (policyname = 'sigue_limitar_recepcion_por_matricula' AND permissive = 'RESTRICTIVE'))) <> 2
  THEN
    RAISE EXCEPTION 'Faltan los prerrequisitos de los filtros de SIGUE, o la corrección ya está aplicada';
  END IF;
END
$$;

-- Autoriza por la matrícula real y el alcance institucional. La RLS de
-- matrículas sigue aplicándose a las consultas directas de esa tabla.
CREATE OR REPLACE FUNCTION public.sigue_puede_leer_recepcion_matricula(p_anio uuid, p_matricula uuid, p_estudiante text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE public.sigue_rol_anios()
    WHEN 'Administrador' THEN true
    WHEN 'Directora' THEN true
    WHEN 'Secretaria' THEN true
    WHEN 'Profesora' THEN autorizada
    WHEN 'Auxiliar' THEN autorizada
    ELSE false
  END
  FROM (SELECT EXISTS (
    SELECT 1 FROM public.matriculas m
    JOIN public.anios_escolares a ON a.id = m.anio_id
    WHERE m.id = p_matricula AND m.anio_id = p_anio AND m.estudiante_id = p_estudiante
      AND public.sigue_puede_leer_lista_materiales(a.anio::text, m.nivel, m.grado)
  ) AS autorizada) AS alcance
$$;
REVOKE ALL ON FUNCTION public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text) TO authenticated;

COMMIT;
