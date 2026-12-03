-- Reversión compensatoria de 20261203_02. Conserva el historial.
-- Comparar las políticas del despliegue con una copia previa y detenerse si
-- hubo cambios posteriores. DROP sin CASCADE protege dependencias nuevas.
BEGIN;
SET LOCAL lock_timeout = '2s';

DO $$
BEGIN
  IF to_regprocedure('public.sigue_materiales_de_listas_visibles()') IS NULL OR NOT EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='utiles'
      AND policyname='alcance_utiles_materiales' AND qual LIKE '%sigue_materiales_de_listas_visibles%'
  ) THEN
    RAISE EXCEPTION 'No se encontró la versión optimizada de SIGUE';
  END IF;
END
$$;

ALTER POLICY alcance_utiles_materiales ON public.utiles
  USING (public.sigue_puede_leer_catalogo_materiales(id::text));

ALTER POLICY sigue_lectura_por_rol ON public.utiles
  USING (public.sigue_acceso_habilitado() OR public.sigue_rol_anios() = 'Directora');

ALTER POLICY leer_asignacion_propia ON public.asignaciones_personal_anuales
  USING (
    public.sigue_rol_anios() IN ('Profesora', 'Auxiliar') AND usuario_id = public.sigue_actor_anios()
  );

ALTER POLICY sigue_lectura_por_asignacion ON public.listas_utiles
  USING (
    public.puede_acceder_aula(nivel, grado) OR public.sigue_rol_anios() = 'Directora' OR (
      public.sigue_rol_anios() IN ('Profesora', 'Auxiliar') AND EXISTS (
        SELECT 1 FROM public.asignaciones_personal_anuales ap
        JOIN public.anios_escolares a ON a.id = ap.anio_id
        WHERE ap.usuario_id = public.sigue_actor_anios()
          AND a.anio::text = listas_utiles."anioEscolar"::text
          AND ap.nivel = listas_utiles.nivel
          AND (public.sigue_rol_anios() = 'Auxiliar' OR ap.grado = listas_utiles.grado)
      )
    )
  );

ALTER POLICY sigue_lectura_recepcion_por_matricula ON public.recepciones
  USING (
    public.sigue_puede_leer_recepcion_matricula(anio_id, matricula_id, "estudianteId"::text)
  );

ALTER POLICY sigue_limitar_recepcion_por_matricula ON public.recepciones
  USING (
    public.sigue_puede_leer_recepcion_matricula(anio_id, matricula_id, "estudianteId"::text)
  );

ALTER POLICY sigue_limitar_ficha_actual ON public.estudiantes
  USING (
    public.sigue_puede_leer_ficha_actual(id::text, nivel, grado)
  );

ALTER POLICY sigue_lectura_por_asignacion ON public.estudiantes
  USING (public.puede_acceder_aula(nivel, grado) OR public.sigue_rol_anios() = 'Directora');

ALTER POLICY lectura ON public.matriculas
  USING (
  EXISTS (
    SELECT 1 FROM public.anios_escolares a WHERE a.id = matriculas.anio_id
      AND public.sigue_puede_leer_lista_materiales(a.anio::text, matriculas.nivel, matriculas.grado)
  )
);

DROP FUNCTION public.sigue_materiales_de_listas_visibles();
COMMIT;
