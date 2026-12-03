BEGIN;

DO $$
BEGIN
  IF to_regprocedure('public.sigue_puede_leer_lista_materiales(text,text,text)') IS NULL THEN
    RAISE EXCEPTION 'Aplique primero 20261201_02_alcance_materiales.sql';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'matriculas'
      AND policyname = 'lectura' AND cmd = 'SELECT' AND 'authenticated'::name = ANY(roles)
  ) THEN
    RAISE EXCEPTION 'Revise la política de lectura existente de matrículas';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_class WHERE oid = 'public.estudiantes'::regclass AND relrowsecurity)
    OR NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'estudiantes'
      AND policyname = 'sigue_lectura_por_asignacion' AND permissive = 'PERMISSIVE' AND cmd = 'SELECT'
      AND ('authenticated'::name = ANY(roles) OR 'public'::name = ANY(roles))) THEN
    RAISE EXCEPTION 'Revise la RLS y la política base de lectura de estudiantes';
  END IF;
END;
$$;

-- Reutiliza el alcance anual de materiales. Las asignaciones históricas no
-- heredan el aula vigente. Las operaciones de recepción conservan su RPC.
ALTER POLICY lectura ON public.matriculas USING (
  EXISTS (
    SELECT 1 FROM public.anios_escolares a WHERE a.id = matriculas.anio_id
      AND public.sigue_puede_leer_lista_materiales(a.anio::text, matriculas.nivel, matriculas.grado)
  )
);

CREATE FUNCTION public.sigue_puede_leer_recepcion_matricula(p_anio uuid, p_matricula uuid, p_estudiante text)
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

ALTER TABLE public.recepciones ENABLE ROW LEVEL SECURITY;
-- La política permisiva habilita la lectura histórica autorizada aunque una
-- política previa consulte el perfil vigente. La restrictiva limita las demás.
CREATE POLICY sigue_lectura_recepcion_por_matricula ON public.recepciones
  FOR SELECT TO authenticated USING (
    public.sigue_puede_leer_recepcion_matricula(anio_id, matricula_id, "estudianteId"::text)
  );
CREATE POLICY sigue_limitar_recepcion_por_matricula ON public.recepciones
  AS RESTRICTIVE FOR SELECT TO authenticated USING (
    public.sigue_puede_leer_recepcion_matricula(anio_id, matricula_id, "estudianteId"::text)
  );

-- Las fichas completas siguen sujetas a sus políticas existentes. El alcance
-- de personal en el año activo se toma primero de la matrícula oficial.
CREATE FUNCTION public.sigue_puede_leer_ficha_actual(p_estudiante text, p_nivel text, p_grado text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT coalesce(public.sigue_rol_anios() IN ('Administrador','Directora','Secretaria'), false)
    OR EXISTS (
      SELECT 1 FROM public.anios_escolares a
      LEFT JOIN public.matriculas m ON m.anio_id = a.id AND m.estudiante_id = p_estudiante
      WHERE a.estado = 'Activo'
        AND public.sigue_puede_leer_lista_materiales(a.anio::text,
          coalesce(m.nivel, p_nivel), coalesce(m.grado, p_grado))
    )
$$;
REVOKE ALL ON FUNCTION public.sigue_puede_leer_ficha_actual(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_puede_leer_ficha_actual(text,text,text) TO authenticated;

CREATE POLICY sigue_limitar_ficha_actual ON public.estudiantes
  AS RESTRICTIVE FOR SELECT TO authenticated USING (
    public.sigue_puede_leer_ficha_actual(id::text, nivel, grado)
  );

-- El predicado real ya preserva el alcance de las fichas para los demás roles.
ALTER POLICY sigue_lectura_por_asignacion ON public.estudiantes
  USING (public.puede_acceder_aula(nivel, grado) OR public.sigue_rol_anios() = 'Directora');

-- El reporte histórico requiere el nombre, sin extender la RLS de la ficha
-- completa ni exponer documentos, apoderados u otros datos del perfil.
CREATE FUNCTION public.sigue_nombres_matriculas(p_anio_id uuid)
RETURNS TABLE(estudiante_id text, nombre text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT m.estudiante_id, nullif(btrim(concat_ws(' ', e.nombres, e.apellidos)), '')
  FROM public.matriculas m
  JOIN public.anios_escolares a ON a.id = m.anio_id
  JOIN public.estudiantes e ON e.id = m.estudiante_id
  WHERE m.anio_id = p_anio_id AND public.sigue_puede_leer_lista_materiales(a.anio::text, m.nivel, m.grado)
$$;
REVOKE ALL ON FUNCTION public.sigue_nombres_matriculas(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_nombres_matriculas(uuid) TO authenticated;

COMMIT;
