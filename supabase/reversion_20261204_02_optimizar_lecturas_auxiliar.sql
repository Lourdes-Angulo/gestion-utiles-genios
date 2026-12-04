BEGIN;
SET LOCAL lock_timeout = '2s';

CREATE OR REPLACE FUNCTION public.sigue_puede_leer_ficha_actual(p_estudiante text, p_nivel text, p_grado text)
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
ALTER POLICY lectura ON public.matriculas USING (
  EXISTS (
    SELECT 1 FROM public.anios_escolares a WHERE a.id=matriculas.anio_id AND
      CASE WHEN (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria') THEN true
        ELSE public.sigue_puede_leer_lista_materiales(a.anio::text,matriculas.nivel,matriculas.grado)
      END
  )
);

COMMIT;