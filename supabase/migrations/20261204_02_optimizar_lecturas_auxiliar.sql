BEGIN;
SET LOCAL lock_timeout = '2s';

DO $$
BEGIN
  IF to_regprocedure('public.sigue_materiales_de_listas_visibles()') IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='matriculas'
        AND policyname='lectura' AND cmd='SELECT' AND permissive='PERMISSIVE'
        AND roles=ARRAY['authenticated']::name[]
        AND qual LIKE '%sigue_puede_leer_lista_materiales%'
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='estudiantes'
        AND policyname='sigue_limitar_ficha_actual' AND cmd='SELECT' AND permissive='RESTRICTIVE'
        AND roles=ARRAY['authenticated']::name[] AND qual LIKE '%sigue_puede_leer_ficha_actual%'
    )
    OR NOT EXISTS (
      SELECT 1 FROM pg_proc f JOIN pg_proc l ON l.proowner=f.proowner
      WHERE f.oid=to_regprocedure('public.sigue_puede_leer_ficha_actual(text,text,text)')
        AND l.oid=to_regprocedure('public.sigue_puede_leer_lista_materiales(text,text,text)')
        AND f.prosecdef AND l.prosecdef AND NOT l.proisstrict
    ) THEN
    RAISE EXCEPTION 'Verifique la optimización previa y los propietarios de las funciones';
  END IF;
END
$$;

-- La asignación anual se evalúa por año visible y nivel, no por matrícula.
-- El grado sigue siendo irrelevante únicamente para Auxiliar.
ALTER POLICY lectura ON public.matriculas USING (
  CASE WHEN (SELECT public.sigue_rol_anios())='Auxiliar' THEN
    (anio_id,nivel) IN (
      SELECT a.id, alcance.nivel
      FROM public.anios_escolares a
      CROSS JOIN (VALUES ('Inicial'::text),('Primaria'::text)) AS alcance(nivel)
      WHERE public.sigue_puede_leer_lista_materiales(a.anio::text,alcance.nivel,NULL::text)
    )
  ELSE EXISTS (
    SELECT 1 FROM public.anios_escolares a WHERE a.id=matriculas.anio_id AND
      CASE WHEN (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria') THEN true
        ELSE public.sigue_puede_leer_lista_materiales(a.anio::text,matriculas.nivel,matriculas.grado)
      END
  ) END
);

-- Conserva la matrícula del año activo como fuente prioritaria y el perfil
-- como respaldo, con los mismos privilegios de la función existente.
CREATE OR REPLACE FUNCTION public.sigue_puede_leer_ficha_actual(p_estudiante text, p_nivel text, p_grado text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.usuarios u
    WHERE u.id = (SELECT public.sigue_actor_anios())
      AND CASE WHEN u.rol IN ('Administrador','Directora','Secretaria') THEN true
        ELSE EXISTS (
          SELECT 1
          FROM public.anios_escolares a
          LEFT JOIN public.matriculas m ON m.anio_id=a.id AND m.estudiante_id=p_estudiante
          LEFT JOIN public.asignaciones_personal_anuales ap ON ap.anio_id=a.id AND ap.usuario_id=u.id
          WHERE a.estado='Activo'
            AND coalesce(m.nivel,p_nivel) IN ('Inicial','Primaria')
            AND coalesce(m.nivel,p_nivel)=coalesce(ap.nivel,u.nivel_asignado)
            AND (u.rol='Auxiliar' OR (
              u.rol='Profesora' AND coalesce(m.grado,p_grado)=coalesce(ap.grado,u.aula_asignada)
            ))
        )
      END
  )
$$;

COMMIT;
