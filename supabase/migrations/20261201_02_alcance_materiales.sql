BEGIN;

-- Las políticas restrictivas se combinan con las lecturas ya autorizadas.
-- Si falta la política base, abortar en lugar de crear una autorización nueva.
DO $$
DECLARE tabla text; politica text;
BEGIN
  FOR tabla, politica IN SELECT * FROM (VALUES
    ('utiles', 'sigue_lectura_por_rol'),
    ('listas_utiles', 'sigue_lectura_por_asignacion'),
    ('asignaciones_personal_anuales', 'lectura')
  ) AS base(tabla, politica) LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_class c WHERE c.oid = to_regclass('public.' || tabla) AND c.relrowsecurity
    ) OR NOT EXISTS (
      SELECT 1 FROM pg_policies p
      WHERE p.schemaname = 'public' AND p.tablename = tabla
        AND p.policyname = politica AND p.permissive = 'PERMISSIVE' AND p.cmd = 'SELECT'
        AND 'authenticated'::name = ANY(p.roles)
    ) THEN
      RAISE EXCEPTION 'Falta verificar la política base de lectura con RLS en public.%', tabla;
    END IF;
  END LOOP;
END;
$$;

CREATE FUNCTION public.sigue_puede_leer_lista_materiales(p_anio text, p_nivel text, p_grado text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.usuarios u
    LEFT JOIN public.anios_escolares a ON a.anio::text = p_anio
    LEFT JOIN public.asignaciones_personal_anuales ap ON ap.anio_id = a.id AND ap.usuario_id = u.id
    WHERE u.id = public.sigue_actor_anios() AND (
      u.rol IN ('Administrador', 'Directora', 'Secretaria') OR (
        p_nivel IN ('Inicial', 'Primaria') AND
        p_nivel = coalesce(ap.nivel, CASE WHEN a.estado = 'Activo' THEN u.nivel_asignado END) AND (
          u.rol = 'Auxiliar' OR (u.rol = 'Profesora' AND
            p_grado = coalesce(ap.grado, CASE WHEN a.estado = 'Activo' THEN u.aula_asignada END))
        )
      )
    )
  )
$$;
REVOKE ALL ON FUNCTION public.sigue_puede_leer_lista_materiales(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_puede_leer_lista_materiales(text,text,text) TO authenticated;

CREATE POLICY leer_asignacion_propia ON public.asignaciones_personal_anuales
  FOR SELECT TO authenticated USING (
    public.sigue_rol_anios() IN ('Profesora', 'Auxiliar') AND usuario_id = public.sigue_actor_anios()
  );

-- La condición vigente de aula no reconoce por sí sola las asignaciones de
-- otros períodos. Se añade únicamente la coincidencia anual del propio perfil.
-- La política restrictiva de esta migración exige el alcance del período.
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

-- En producción el predicado original excluye a Directora. Conservarlo
-- para los demás roles y sumar únicamente su lectura institucional.
ALTER POLICY sigue_lectura_por_rol ON public.utiles
  USING (public.sigue_acceso_habilitado() OR public.sigue_rol_anios() = 'Directora');

-- La autoría permite a la Profesora asociar un útil recién creado a su lista.
-- Los demás útiles se consultan exclusivamente por listas autorizadas.
ALTER TABLE public.utiles
  ADD COLUMN IF NOT EXISTS alta_docente_por text,
  ADD COLUMN IF NOT EXISTS alta_docente_anio uuid,
  ADD COLUMN IF NOT EXISTS alta_docente_nivel text,
  ADD COLUMN IF NOT EXISTS alta_docente_grado text;

-- Una reversión conservadora deja estos campos y sus valores.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_attribute a
    JOIN (VALUES ('alta_docente_por', 'text'::regtype), ('alta_docente_anio', 'uuid'::regtype),
      ('alta_docente_nivel', 'text'::regtype), ('alta_docente_grado', 'text'::regtype)) AS c(nombre, tipo)
      ON a.attname = c.nombre
    WHERE a.attrelid = 'public.utiles'::regclass AND NOT a.attisdropped AND a.atttypid <> c.tipo
  ) THEN
    RAISE EXCEPTION 'Hay columnas de autoría con tipos incompatibles en public.utiles';
  END IF;
END;
$$;

CREATE FUNCTION public.sigue_registrar_alta_docente()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    NEW.alta_docente_por := OLD.alta_docente_por;
    NEW.alta_docente_anio := OLD.alta_docente_anio;
    NEW.alta_docente_nivel := OLD.alta_docente_nivel;
    NEW.alta_docente_grado := OLD.alta_docente_grado;
  ELSE
    NEW.alta_docente_por := NULL;
    NEW.alta_docente_anio := NULL;
    NEW.alta_docente_nivel := NULL;
    NEW.alta_docente_grado := NULL;
    IF public.sigue_rol_anios() = 'Profesora' THEN
      SELECT u.id, a.id, coalesce(ap.nivel, u.nivel_asignado), coalesce(ap.grado, u.aula_asignada)
        INTO NEW.alta_docente_por, NEW.alta_docente_anio, NEW.alta_docente_nivel, NEW.alta_docente_grado
        FROM public.anios_escolares a
        JOIN public.usuarios u ON u.id = public.sigue_actor_anios()
        LEFT JOIN public.asignaciones_personal_anuales ap ON ap.anio_id = a.id AND ap.usuario_id = u.id
        WHERE a.estado = 'Activo';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_registrar_alta_docente() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER sigue_registrar_alta_docente
  BEFORE INSERT OR UPDATE OF alta_docente_por, alta_docente_anio, alta_docente_nivel, alta_docente_grado
  ON public.utiles FOR EACH ROW EXECUTE FUNCTION public.sigue_registrar_alta_docente();

CREATE FUNCTION public.sigue_anios_autorizados_material(p_util text)
RETURNS SETOF text LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT DISTINCT l."anioEscolar"::text
  FROM public.listas_utiles l
  WHERE l.items::jsonb @> jsonb_build_array(jsonb_build_object('utilId', p_util))
    AND public.sigue_puede_leer_lista_materiales(l."anioEscolar"::text, l.nivel, l.grado)
$$;
REVOKE ALL ON FUNCTION public.sigue_anios_autorizados_material(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_anios_autorizados_material(text) TO authenticated;

-- La consulta por año y la edición de listas nunca buscan en otro período.
CREATE FUNCTION public.sigue_puede_leer_util_materiales(p_util text, p_anio text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT p_anio IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.sigue_anios_autorizados_material(p_util) anio WHERE anio = p_anio
  )
$$;
REVOKE ALL ON FUNCTION public.sigue_puede_leer_util_materiales(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_puede_leer_util_materiales(text,text) TO authenticated;

CREATE FUNCTION public.sigue_puede_asociar_alta_docente(p_util text, p_anio text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS (
      SELECT 1 FROM public.utiles u
      JOIN public.anios_escolares a ON a.id = u.alta_docente_anio AND a.estado = 'Activo'
      WHERE u.id::text = p_util AND public.sigue_rol_anios() = 'Profesora'
        AND u.alta_docente_por = public.sigue_actor_anios()
        AND a.anio::text = p_anio
        AND public.sigue_puede_leer_lista_materiales(a.anio::text, u.alta_docente_nivel, u.alta_docente_grado)
        AND NOT EXISTS (
          SELECT 1 FROM public.listas_utiles l
          WHERE l.items::jsonb @> jsonb_build_array(jsonb_build_object('utilId', p_util))
        )
    )
$$;
REVOKE ALL ON FUNCTION public.sigue_puede_asociar_alta_docente(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_puede_asociar_alta_docente(text,text) TO authenticated;

-- El catálogo no tiene un año propio. La lectura directa se autoriza por la
-- unión de las listas accesibles del usuario; React recorta al año consultado.
CREATE FUNCTION public.sigue_puede_leer_catalogo_materiales(p_util text)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = '' AS $$
  SELECT coalesce(public.sigue_rol_anios() IN ('Administrador', 'Directora', 'Secretaria'), false)
    OR EXISTS (SELECT 1 FROM public.sigue_anios_autorizados_material(p_util))
    OR EXISTS (
      SELECT 1 FROM public.anios_escolares a WHERE a.estado = 'Activo'
        AND public.sigue_puede_asociar_alta_docente(p_util, a.anio::text)
    )
$$;
REVOKE ALL ON FUNCTION public.sigue_puede_leer_catalogo_materiales(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_puede_leer_catalogo_materiales(text) TO authenticated;

CREATE INDEX IF NOT EXISTS listas_materiales_items_gin ON public.listas_utiles USING gin ((items::jsonb) jsonb_path_ops);

CREATE POLICY alcance_listas_materiales ON public.listas_utiles AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.sigue_puede_leer_lista_materiales("anioEscolar"::text, nivel, grado));
CREATE POLICY alcance_utiles_materiales ON public.utiles AS RESTRICTIVE FOR SELECT TO authenticated
  USING (public.sigue_puede_leer_catalogo_materiales(id::text));

-- Mantiene las políticas de escritura y evita adquirir acceso agregando a una
-- lista el identificador de un producto que la Profesora no puede consultar.
CREATE FUNCTION public.sigue_validar_materiales_lista_docente()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE items_conservados jsonb := '[]'::jsonb;
BEGIN
  IF public.sigue_rol_anios() IS DISTINCT FROM 'Profesora' THEN RETURN NEW; END IF;
  IF NOT public.sigue_puede_leer_lista_materiales(NEW."anioEscolar"::text, NEW.nivel, NEW.grado) THEN
    RAISE EXCEPTION 'Lista fuera de su asignación';
  END IF;
  IF jsonb_typeof(NEW.items::jsonb) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Los materiales de la lista deben ser un arreglo';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF (OLD."anioEscolar", OLD.nivel, OLD.grado) IS NOT DISTINCT FROM (NEW."anioEscolar", NEW.nivel, NEW.grado)
       AND jsonb_typeof(OLD.items::jsonb) = 'array' THEN
      items_conservados := OLD.items::jsonb;
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(NEW.items::jsonb) item
    WHERE jsonb_typeof(item->'utilId') IS DISTINCT FROM 'string' OR (
      NOT (items_conservados @> jsonb_build_array(jsonb_build_object('utilId', item->>'utilId')))
      AND NOT EXISTS (
        SELECT 1 FROM public.utiles u WHERE u.id::text = item->>'utilId' AND (
          public.sigue_puede_leer_util_materiales(u.id::text, NEW."anioEscolar"::text)
          OR public.sigue_puede_asociar_alta_docente(u.id::text, NEW."anioEscolar"::text)
        )
      )
    )
  ) THEN
    RAISE EXCEPTION 'La lista contiene materiales fuera de su asignación';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_validar_materiales_lista_docente() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER sigue_validar_materiales_lista_docente
  BEFORE INSERT OR UPDATE ON public.listas_utiles FOR EACH ROW EXECUTE FUNCTION public.sigue_validar_materiales_lista_docente();

COMMIT;
