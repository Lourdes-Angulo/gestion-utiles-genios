BEGIN;
SET LOCAL lock_timeout = '2s';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_proc
    WHERE oid=to_regprocedure('public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text)') AND prosecdef
  ) OR (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname='public' AND c.relrowsecurity AND c.relname IN
      ('utiles','listas_utiles','matriculas','estudiantes','recepciones','asignaciones_personal_anuales')) <> 6
    OR (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND cmd='SELECT'
    AND 'authenticated'::name = ANY(roles) AND (
      (tablename='recepciones' AND policyname='sigue_lectura_recepcion_por_matricula' AND permissive='PERMISSIVE' AND qual LIKE '%sigue_puede_leer_recepcion_matricula%')
      OR (tablename='recepciones' AND policyname='sigue_limitar_recepcion_por_matricula' AND permissive='RESTRICTIVE' AND qual LIKE '%sigue_puede_leer_recepcion_matricula%')
      OR (tablename='listas_utiles' AND policyname='alcance_listas_materiales' AND permissive='RESTRICTIVE')
      OR (tablename='utiles' AND policyname='alcance_utiles_materiales' AND permissive='RESTRICTIVE')
    )) <> 4 THEN
    RAISE EXCEPTION 'Verifique las políticas publicadas y el desacoplamiento de recepciones de SIGUE';
  END IF;
END
$$;

-- El subplan no depende de la fila de útiles. Conserva la RLS de listas
-- (SECURITY INVOKER) y devuelve los mismos identificadores de tipo cadena
-- que coincide el operador de contención de la política anterior.
CREATE FUNCTION public.sigue_materiales_de_listas_visibles()
RETURNS SETOF text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT DISTINCT elemento->>'utilId'
  FROM public.listas_utiles l
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(l.items::jsonb)='array' THEN l.items::jsonb ELSE '[]'::jsonb END
  ) AS elemento
  WHERE jsonb_typeof(elemento->'utilId')='string'
    AND public.sigue_puede_leer_lista_materiales(l."anioEscolar"::text,l.nivel,l.grado)
$$;
REVOKE ALL ON FUNCTION public.sigue_materiales_de_listas_visibles() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_materiales_de_listas_visibles() TO authenticated;

ALTER POLICY alcance_utiles_materiales ON public.utiles USING (
  CASE WHEN (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria') THEN true
  ELSE id::text IN (SELECT public.sigue_materiales_de_listas_visibles())
    OR CASE WHEN (SELECT public.sigue_rol_anios())='Profesora'
      AND alta_docente_por=(SELECT public.sigue_actor_anios()) THEN EXISTS (
        SELECT 1 FROM public.anios_escolares a WHERE a.estado='Activo'
          AND public.sigue_puede_asociar_alta_docente(utiles.id::text,a.anio::text)
      ) ELSE false END
  END
);

ALTER POLICY sigue_lectura_por_rol ON public.utiles USING (
  (SELECT public.sigue_acceso_habilitado()) OR (SELECT public.sigue_rol_anios())='Directora'
);
ALTER POLICY leer_asignacion_propia ON public.asignaciones_personal_anuales USING (
  (SELECT public.sigue_rol_anios()) IN ('Profesora','Auxiliar')
    AND usuario_id=(SELECT public.sigue_actor_anios())
);
ALTER POLICY sigue_lectura_por_asignacion ON public.listas_utiles USING (
  public.puede_acceder_aula(nivel,grado) OR (SELECT public.sigue_rol_anios())='Directora' OR (
    (SELECT public.sigue_rol_anios()) IN ('Profesora','Auxiliar') AND EXISTS (
      SELECT 1 FROM public.asignaciones_personal_anuales ap
      JOIN public.anios_escolares a ON a.id=ap.anio_id
      WHERE ap.usuario_id=(SELECT public.sigue_actor_anios())
        AND a.anio::text=listas_utiles."anioEscolar"::text AND ap.nivel=listas_utiles.nivel
        AND ((SELECT public.sigue_rol_anios())='Auxiliar' OR ap.grado=listas_utiles.grado)
    )
  )
);

-- La condición restrictiva original sigue filtrando toda lectura.
-- (autorizada OR otra_política) AND autorizada equivale a autorizada.
ALTER POLICY sigue_lectura_recepcion_por_matricula ON public.recepciones USING (
  (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria','Profesora','Auxiliar')
);
ALTER POLICY sigue_limitar_recepcion_por_matricula ON public.recepciones USING (
  CASE WHEN (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria') THEN true
    ELSE public.sigue_puede_leer_recepcion_matricula(anio_id,matricula_id,"estudianteId"::text)
  END
);
ALTER POLICY sigue_limitar_ficha_actual ON public.estudiantes USING (
  CASE WHEN (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria') THEN true
    ELSE public.sigue_puede_leer_ficha_actual(id::text,nivel,grado)
  END
);
ALTER POLICY sigue_lectura_por_asignacion ON public.estudiantes USING (
  public.puede_acceder_aula(nivel,grado) OR (SELECT public.sigue_rol_anios())='Directora'
);
ALTER POLICY lectura ON public.matriculas USING (
  EXISTS (
    SELECT 1 FROM public.anios_escolares a WHERE a.id=matriculas.anio_id AND
      CASE WHEN (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria') THEN true
        ELSE public.sigue_puede_leer_lista_materiales(a.anio::text,matriculas.nivel,matriculas.grado)
      END
  )
);

COMMIT;