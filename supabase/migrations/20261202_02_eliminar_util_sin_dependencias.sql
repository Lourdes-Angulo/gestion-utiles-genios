BEGIN;

-- Solo el trigger lee dependencias históricas completas. El DELETE usa RLS.
CREATE FUNCTION public.sigue_validar_eliminacion_util()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF TG_LEVEL = 'STATEMENT' THEN
    PERFORM pg_advisory_xact_lock(741113);
    RETURN NULL;
  END IF;
  IF public.sigue_rol_anios() IS DISTINCT FROM 'Administrador' THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede eliminar útiles' USING ERRCODE = '42501';
  END IF;
  IF OLD."stockActual" IS DISTINCT FROM 0 THEN
    RAISE EXCEPTION 'El útil debe tener stock actual igual a cero';
  END IF;
  IF EXISTS (SELECT 1 FROM public.listas_utiles l
      WHERE l.items::jsonb @> jsonb_build_array(jsonb_build_object('utilId', OLD.id::text))) THEN
    RAISE EXCEPTION 'El útil está asociado a una lista escolar';
  END IF;
  IF EXISTS (SELECT 1 FROM public.recepciones r
      WHERE r.items::jsonb @> jsonb_build_array(jsonb_build_object('utilId', OLD.id::text))) THEN
    RAISE EXCEPTION 'El útil está asociado a una recepción';
  END IF;
  IF EXISTS (SELECT 1 FROM public.movimientos m WHERE m."utilId"::text = OLD.id::text) THEN
    RAISE EXCEPTION 'El útil tiene movimientos de inventario';
  END IF;
  IF EXISTS (SELECT 1 FROM public.evaluaciones_stock e WHERE e.util_id::text = OLD.id::text)
     OR EXISTS (SELECT 1 FROM public.detalle_cierre_stock d WHERE d.util_id::text = OLD.id::text)
     OR EXISTS (SELECT 1 FROM public.bajas_inventario b WHERE b.util_id::text = OLD.id::text) THEN
    RAISE EXCEPTION 'El útil tiene evaluaciones, cierres o bajas de inventario';
  END IF;
  IF to_regclass('public.alertas') IS NOT NULL THEN
    IF EXISTS (SELECT 1 FROM public.alertas a WHERE a."utilId"::text = OLD.id::text) THEN
      RAISE EXCEPTION 'El útil tiene alertas registradas';
    END IF;
  END IF;
  RETURN OLD;
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_validar_eliminacion_util() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER sigue_serializar_eliminacion_util
  BEFORE DELETE ON public.utiles FOR EACH STATEMENT EXECUTE FUNCTION public.sigue_validar_eliminacion_util();
CREATE TRIGGER sigue_validar_eliminacion_util
  BEFORE DELETE ON public.utiles FOR EACH ROW EXECUTE FUNCTION public.sigue_validar_eliminacion_util();

-- Si falta esta migración, la app falla sin ejecutar un DELETE sin protección.
CREATE FUNCTION public.sigue_eliminar_util(p_util_id text)
RETURNS text LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE
  id_util public.utiles.id%TYPE;
  eliminado text;
BEGIN
  IF public.sigue_rol_anios() IS DISTINCT FROM 'Administrador' THEN
    RAISE EXCEPTION 'Solo un Administrador activo puede eliminar útiles' USING ERRCODE = '42501';
  END IF;
  BEGIN
    id_util := p_util_id;
  EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
    RAISE EXCEPTION 'Identificador de útil inválido' USING ERRCODE = '22023';
  END;
  DELETE FROM public.utiles WHERE id = id_util RETURNING id::text INTO eliminado;
  IF eliminado IS NULL THEN
    RAISE EXCEPTION 'No se eliminó el útil. Puede que ya no exista o que tu sesión no tenga permiso';
  END IF;
  RETURN eliminado;
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_eliminar_util(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_eliminar_util(text) TO authenticated;

COMMIT;
