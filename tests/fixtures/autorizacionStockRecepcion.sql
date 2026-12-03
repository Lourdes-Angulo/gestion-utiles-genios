-- Modelo local del protocolo de autorización. No es el DDL de producción.
CREATE SCHEMA sigue_privado;
CREATE TABLE sigue_privado.autorizacion_stock_recepcion (
  transaccion bigint NOT NULL,
  actor text NOT NULL,
  PRIMARY KEY (transaccion, actor)
);
REVOKE ALL ON SCHEMA sigue_privado FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE sigue_privado.autorizacion_stock_recepcion FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.proteger_stock_utiles()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW."stockActual" IS DISTINCT FROM OLD."stockActual"
     AND public.sigue_rol_anios() IN ('Profesora', 'Auxiliar') AND NOT EXISTS (
       SELECT 1 FROM sigue_privado.autorizacion_stock_recepcion a
       WHERE a.transaccion = pg_catalog.txid_current() AND a.actor = public.sigue_actor_anios()
     ) THEN
    RAISE EXCEPTION 'Modelo local: falta autorización temporal de stock';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.proteger_stock_utiles() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER proteger_stock_utiles BEFORE UPDATE OF "stockActual" ON public.utiles
  FOR EACH ROW EXECUTE FUNCTION public.proteger_stock_utiles();

-- El cuerpo versionado sigue haciendo las validaciones y escrituras reales
-- del repositorio. Solo se simula el protocolo que falta en ese cuerpo.
ALTER FUNCTION public.sigue_guardar_recepcion_anual(text,jsonb,text,text,text)
  RENAME TO sigue_guardar_recepcion_anual_versionada;
REVOKE ALL ON FUNCTION public.sigue_guardar_recepcion_anual_versionada(text,jsonb,text,text,text)
  FROM PUBLIC, anon, authenticated;
CREATE FUNCTION public.sigue_guardar_recepcion_anual(
  p_estudiante_id text, p_cantidades jsonb, p_observaciones text DEFAULT '',
  p_entregado_por text DEFAULT '', p_recepcion_id text DEFAULT NULL
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  actor_id text := public.sigue_actor_anios();
  resultado jsonb;
BEGIN
  IF actor_id IS NULL THEN RAISE EXCEPTION 'Identidad institucional requerida'; END IF;
  INSERT INTO sigue_privado.autorizacion_stock_recepcion VALUES (pg_catalog.txid_current(), actor_id);
  resultado := public.sigue_guardar_recepcion_anual_versionada(
    p_estudiante_id, p_cantidades, p_observaciones, p_entregado_por, p_recepcion_id
  );
  DELETE FROM sigue_privado.autorizacion_stock_recepcion
  WHERE transaccion = pg_catalog.txid_current() AND actor = actor_id;
  RETURN resultado;
END;
$$;
REVOKE ALL ON FUNCTION public.sigue_guardar_recepcion_anual(text,jsonb,text,text,text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sigue_guardar_recepcion_anual(text,jsonb,text,text,text) TO authenticated;
