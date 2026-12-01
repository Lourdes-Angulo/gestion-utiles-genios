BEGIN;

ALTER TABLE public.anios_escolares
  ADD COLUMN IF NOT EXISTS edicion_bloqueada boolean NOT NULL DEFAULT false;

-- Comparte el registro de operaciones e idempotencia de sigue_operar_anio.
ALTER FUNCTION public.sigue_operar_anio_interno(text,jsonb)
  RENAME TO sigue_operar_anio_base;
REVOKE ALL ON FUNCTION public.sigue_operar_anio_base(text,jsonb) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.sigue_operar_anio_interno(p_accion text, p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor text := public.sigue_actor_anios();
  periodo public.anios_escolares;
  alumno public.estudiantes;
  alumno_id text;
  nuevas integer := 0;
  omitidas integer := 0;
  errores jsonb := '[]'::jsonb;
BEGIN
  IF p_accion = 'continuidad' AND p_datos->>'situacion' = 'Continúa en el mismo grado' AND EXISTS (
    SELECT 1 FROM public.matriculas m
      WHERE m.anio_id = (p_datos->>'origen_id')::uuid AND m.estudiante_id = p_datos->>'estudiante_id'
        AND (m.nivel <> 'Primaria' OR m.grado NOT IN ('2do Grado', '3er Grado', '4to Grado', '5to Grado', '6to Grado'))
  ) THEN
    RAISE EXCEPTION 'La repetición se registra desde segundo grado de Primaria';
  END IF;
  IF p_accion = 'continuidad' AND p_datos->>'situacion' = 'Continúa en el mismo grado'
     AND coalesce(btrim(p_datos->>'observaciones'), '') = '' THEN
    RAISE EXCEPTION 'Registre el sustento de la repetición según el acta de evaluación';
  END IF;
  IF p_accion IS DISTINCT FROM 'matricular' OR p_datos->>'modo' IS DISTINCT FROM 'regularizar_2026' THEN
    RETURN public.sigue_operar_anio_base(p_accion, p_datos);
  END IF;
  IF actor IS NULL OR coalesce(public.sigue_rol_anios(), '') NOT IN ('Administrador', 'Directora') THEN
    RAISE EXCEPTION 'Sólo Administrador o Directora pueden regularizar matrículas';
  END IF;
  SELECT * INTO periodo FROM public.anios_escolares
    WHERE id = (p_datos->>'anio_id')::uuid AND anio = 2026 AND estado = 'Activo' FOR UPDATE;
  IF periodo.id IS NULL OR periodo.edicion_bloqueada THEN
    RAISE EXCEPTION '2026 debe estar activo y desbloqueado';
  END IF;
  IF p_datos->'confirmado' IS DISTINCT FROM 'true'::jsonb
     OR jsonb_typeof(p_datos->'estudiantes') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Se requiere confirmación y la lista revisada de estudiantes';
  END IF;
  FOR alumno_id IN SELECT DISTINCT value FROM jsonb_array_elements_text(p_datos->'estudiantes') ORDER BY value LOOP
    BEGIN
      SELECT * INTO alumno FROM public.estudiantes WHERE id = alumno_id FOR UPDATE;
      IF alumno.id IS NULL OR alumno.estado IS DISTINCT FROM 'Activo'
         OR EXISTS (SELECT 1 FROM public.matriculas WHERE anio_id = periodo.id AND estudiante_id = alumno_id) THEN
        omitidas := omitidas + 1;
        CONTINUE;
      END IF;
      IF EXISTS (SELECT 1 FROM public.continuidad_estudiantes WHERE destino_id = periodo.id AND estudiante_id = alumno_id) THEN
        RAISE EXCEPTION 'Debe revisarse desde continuidad';
      END IF;
      INSERT INTO public.matriculas(anio_id, estudiante_id, nivel, grado, creado_por)
        VALUES (periodo.id, alumno.id, alumno.nivel, alumno.grado, actor)
        ON CONFLICT (anio_id, estudiante_id) DO NOTHING;
      IF FOUND THEN
        nuevas := nuevas + 1;
      ELSE
        omitidas := omitidas + 1;
      END IF;
    EXCEPTION WHEN data_exception OR integrity_constraint_violation OR raise_exception THEN
      errores := errores || jsonb_build_array(jsonb_build_object('estudiante_id', alumno_id, 'mensaje', SQLERRM));
    END;
  END LOOP;
  RETURN jsonb_build_object('creadas', nuevas, 'omitidas', omitidas, 'errores', errores);
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_operar_anio_interno(text,jsonb) FROM PUBLIC, anon, authenticated;

-- Verifica el rol actual incluso al recuperar el resultado de un reintento.
ALTER FUNCTION public.sigue_operar_anio(text,jsonb) RENAME TO sigue_operar_anio_idempotente;
REVOKE ALL ON FUNCTION public.sigue_operar_anio_idempotente(text,jsonb) FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.sigue_operar_anio(p_accion text, p_datos jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_accion = 'matricular' AND p_datos->>'modo' = 'regularizar_2026'
     AND coalesce(public.sigue_rol_anios(), '') NOT IN ('Administrador', 'Directora') THEN
    RAISE EXCEPTION 'Sólo Administrador o Directora pueden regularizar matrículas';
  END IF;
  RETURN public.sigue_operar_anio_idempotente(p_accion, p_datos);
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_operar_anio(text,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_operar_anio(text,jsonb) TO authenticated;

CREATE FUNCTION public.sigue_previsualizar_regularizacion_2026()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE periodo uuid;
BEGIN
  IF coalesce(public.sigue_rol_anios(), '') NOT IN ('Administrador', 'Directora') THEN
    RAISE EXCEPTION 'Sólo Administrador o Directora pueden regularizar matrículas';
  END IF;
  SELECT id INTO periodo FROM public.anios_escolares
    WHERE anio = 2026 AND estado = 'Activo' AND NOT edicion_bloqueada;
  IF periodo IS NULL THEN RAISE EXCEPTION '2026 debe estar activo y desbloqueado'; END IF;
  RETURN jsonb_build_object('anio_id', periodo, 'estudiantes', (
    SELECT coalesce(jsonb_agg(e.id ORDER BY e.id), '[]'::jsonb)
    FROM public.estudiantes e WHERE e.estado = 'Activo' AND NOT EXISTS (
      SELECT 1 FROM public.matriculas m WHERE m.anio_id = periodo AND m.estudiante_id = e.id
    )
  ));
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_previsualizar_regularizacion_2026() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_previsualizar_regularizacion_2026() TO authenticated;

-- El INSERT del estudiante sigue pasando por sus políticas RLS. Cualquier fallo
-- en la matrícula revierte también el alta y sus registros de auditoría.
CREATE FUNCTION public.sigue_matricular_alta_estudiante()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor text := public.sigue_actor_anios();
  periodo public.anios_escolares;
BEGIN
  IF actor IS NULL OR coalesce(public.sigue_rol_anios(), '') NOT IN
    ('Administrador', 'Directora', 'Secretaria', 'Profesora', 'Auxiliar') THEN
    RAISE EXCEPTION 'Identidad institucional requerida para matricular';
  END IF;
  PERFORM pg_advisory_xact_lock(741113);
  SELECT * INTO periodo FROM public.anios_escolares WHERE estado = 'Activo' FOR UPDATE;
  IF periodo.id IS NULL OR periodo.edicion_bloqueada THEN
    RAISE EXCEPTION 'Se requiere un año escolar activo y desbloqueado para registrar al estudiante';
  END IF;
  INSERT INTO public.matriculas(anio_id, estudiante_id, nivel, grado, creado_por)
    VALUES (periodo.id, NEW.id, NEW.nivel, NEW.grado, actor);
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_matricular_alta_estudiante() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_sigue_matricular_alta_estudiante
  AFTER INSERT ON public.estudiantes FOR EACH ROW
  WHEN (NEW.estado = 'Activo') EXECUTE FUNCTION public.sigue_matricular_alta_estudiante();

COMMIT;
