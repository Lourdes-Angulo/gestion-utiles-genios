-- Ejecutar manualmente como propietario del esquema. Fuera de migrations/.
-- 'ambas' revierte las etapas instaladas en orden inverso.
-- 'recepciones' conserva materiales. 'materiales' exige revertir Recepción primero.
BEGIN;
SET LOCAL sigue.reversion_filtros = 'ambas';
SET LOCAL lock_timeout = '5s';

DO $reversion$
DECLARE
  objetivo text := current_setting('sigue.reversion_filtros');
  etapa_recepciones boolean := to_regprocedure('public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text)') IS NOT NULL;
  etapa_materiales boolean := to_regprocedure('public.sigue_puede_leer_catalogo_materiales(text)') IS NOT NULL;
BEGIN
  IF objetivo NOT IN ('ambas', 'recepciones', 'materiales') THEN
    RAISE EXCEPTION 'Indique ambas, recepciones o materiales';
  END IF;
  IF objetivo = 'materiales' AND etapa_recepciones THEN
    RAISE EXCEPTION 'Revierta primero la etapa de Recepción';
  END IF;

  IF objetivo IN ('ambas', 'recepciones') AND etapa_recepciones THEN
    DROP POLICY sigue_limitar_recepcion_por_matricula ON public.recepciones;
    DROP POLICY sigue_lectura_recepcion_por_matricula ON public.recepciones;
    DROP POLICY sigue_limitar_ficha_actual ON public.estudiantes;

    -- Predicados originales de 04_politicas/07_reversion, diagnóstico 2026-12-03.
    ALTER POLICY sigue_lectura_por_asignacion ON public.estudiantes
      USING (public.puede_acceder_aula(nivel, grado));
    ALTER POLICY lectura ON public.matriculas USING (
      public.sigue_rol_anios() = ANY (ARRAY['Administrador'::text, 'Directora'::text, 'Secretaria'::text])
      OR EXISTS (
        SELECT 1 FROM public.usuarios u
        WHERE u.id = public.sigue_actor_anios() AND u.estado = 'Activo' AND u.debe_cambiar_contrasena = false
          AND ((u.rol = 'Profesora' AND u.nivel_asignado = matriculas.nivel AND u.aula_asignada = matriculas.grado)
            OR (u.rol = 'Auxiliar' AND u.nivel_asignado = matriculas.nivel))
      )
    );

    DROP FUNCTION public.sigue_nombres_matriculas(uuid);
    DROP FUNCTION public.sigue_puede_leer_ficha_actual(text,text,text);
    DROP FUNCTION public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text);
    -- RLS de recepciones ya estaba habilitada antes de publicar.
    RAISE NOTICE 'Etapa de Recepción revertida';
  END IF;

  IF objetivo IN ('ambas', 'materiales') AND etapa_materiales THEN
    DROP TRIGGER sigue_validar_materiales_lista_docente ON public.listas_utiles;
    DROP TRIGGER sigue_registrar_alta_docente ON public.utiles;
    DROP POLICY alcance_utiles_materiales ON public.utiles;
    DROP POLICY alcance_listas_materiales ON public.listas_utiles;
    DROP POLICY leer_asignacion_propia ON public.asignaciones_personal_anuales;

    ALTER POLICY sigue_lectura_por_rol ON public.utiles
      USING (public.sigue_acceso_habilitado());
    ALTER POLICY sigue_lectura_por_asignacion ON public.listas_utiles
      USING (public.puede_acceder_aula(nivel, grado));

    DROP FUNCTION public.sigue_validar_materiales_lista_docente();
    DROP FUNCTION public.sigue_registrar_alta_docente();
    DROP FUNCTION public.sigue_puede_leer_catalogo_materiales(text);
    DROP FUNCTION public.sigue_puede_asociar_alta_docente(text,text);
    DROP FUNCTION public.sigue_puede_leer_util_materiales(text,text);
    DROP FUNCTION public.sigue_anios_autorizados_material(text);
    DROP FUNCTION public.sigue_puede_leer_lista_materiales(text,text,text);

    -- Conservar valores de autoría que pudieron registrarse tras publicar.
    -- Conservar también el índice, que pudo existir antes de la migración.
    RAISE NOTICE 'Etapa de Materiales revertida. Se conservan columnas de autoría e índice';
  END IF;
END;
$reversion$;

COMMIT;
