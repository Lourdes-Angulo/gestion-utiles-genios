BEGIN;
SET LOCAL lock_timeout = '2s';

-- El SECURITY DEFINER debe detectar sujetos ya registrados aunque RLS
-- limite la visibilidad al ejecutar otras consultas institucionales.
DO $$
BEGIN
  IF row_security_active('public.usuarios'::regclass)
     OR NOT has_column_privilege(current_user,'public.usuarios','clerk_user_id','SELECT') THEN
    RAISE EXCEPTION 'El propietario de la función debe poder verificar todos los sujetos institucionales';
  END IF;
  IF row_security_active('public.sigue_evaluadores_demo'::regclass)
     OR row_security_active('public.sigue_historial_accesos'::regclass) THEN
    RAISE EXCEPTION 'La RLS impediría a la función operar sus tablas de evaluación';
  END IF;
END
$$;

CREATE ROLE sigue_evaluacion_backend NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
ALTER ROLE sigue_evaluacion_backend SET statement_timeout = '4s';
GRANT USAGE ON SCHEMA public TO sigue_evaluacion_backend;

ALTER TABLE public.sigue_evaluadores_demo
  ADD COLUMN IF NOT EXISTS emisor_externo text,
  ADD COLUMN IF NOT EXISTS sujeto_externo text;
CREATE UNIQUE INDEX IF NOT EXISTS sigue_evaluadores_emisor_sujeto_externo
  ON public.sigue_evaluadores_demo(emisor_externo,sujeto_externo);

ALTER TABLE public.sigue_historial_accesos DROP CONSTRAINT sigue_historial_accesos_evento_check;
ALTER TABLE public.sigue_historial_accesos ADD CONSTRAINT sigue_historial_accesos_evento_check
  CHECK (evento IN ('Inicio verificado','Cierre verificado','Solicitud de cierre','Solicitud por inactividad')) NOT VALID;
ALTER TABLE public.sigue_historial_accesos VALIDATE CONSTRAINT sigue_historial_accesos_evento_check;

CREATE FUNCTION public.sigue_evento_evaluador_externo(p_emisor text,p_sujeto text,p_sesion text,p_accion text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE perfil record; huella text; evento_verificado text;
BEGIN
  IF p_accion IS NULL OR p_accion NOT IN ('identificar','inicio','cierre')
     OR p_emisor IS NULL OR p_emisor !~ '^https://[^/]+$'
     OR p_sujeto IS NULL OR p_sujeto !~ '^user_[A-Za-z0-9]+$'
     OR p_sesion IS NULL OR p_sesion !~ '^sess_[A-Za-z0-9]+$' THEN
    RETURN NULL;
  END IF;
  SELECT e.codigo,e.nombre INTO perfil FROM public.sigue_evaluadores_demo e
  WHERE e.emisor_externo=p_emisor AND e.sujeto_externo=p_sujeto
    AND e.emisor IS DISTINCT FROM p_emisor
    AND NOT EXISTS (SELECT 1 FROM public.usuarios u WHERE u.clerk_user_id=p_sujeto);
  IF NOT FOUND THEN RETURN NULL; END IF;

  IF p_accion <> 'identificar' THEN
    huella := encode(sha256(convert_to(jsonb_build_array(p_emisor,p_sujeto,p_sesion)::text,'UTF8')),'hex');
    evento_verificado := CASE p_accion WHEN 'inicio' THEN 'Inicio verificado' ELSE 'Cierre verificado' END;
    INSERT INTO public.sigue_historial_accesos(codigo,nombre,tipo,perfil,evento,resultado,sesion)
    VALUES(perfil.codigo,perfil.nombre,'Demostración','Evaluador',evento_verificado,'Verificado',huella)
    ON CONFLICT(sesion,evento) DO NOTHING;
  END IF;
  RETURN jsonb_build_object('codigo',perfil.codigo,'nombre',perfil.nombre);
END
$$;
REVOKE ALL ON FUNCTION public.sigue_evento_evaluador_externo(text,text,text,text)
  FROM PUBLIC,anon,authenticated,service_role,sigue_demo;
GRANT EXECUTE ON FUNCTION public.sigue_evento_evaluador_externo(text,text,text,text) TO sigue_evaluacion_backend;

-- Incluye permisos implícitos de PUBLIC. Aborta sin tocar el esquema si el
-- rol dedicado heredaría una superficie de aplicación inesperada.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND has_schema_privilege('sigue_evaluacion_backend',n.oid,'USAGE')
      AND ((c.relkind IN ('r','p','v','m','f') AND (
        has_table_privilege('sigue_evaluacion_backend',c.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR has_any_column_privilege('sigue_evaluacion_backend',c.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      )) OR (c.relkind='S' AND has_sequence_privilege('sigue_evaluacion_backend',c.oid,'SELECT,UPDATE,USAGE')))
  ) OR EXISTS (
    SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
      AND has_schema_privilege('sigue_evaluacion_backend',n.oid,'USAGE')
      AND has_function_privilege('sigue_evaluacion_backend',p.oid,'EXECUTE')
      AND (p.prosecdef OR n.nspname IN ('public','graphql_public'))
      AND p.oid <> 'public.sigue_evento_evaluador_externo(text,text,text,text)'::regprocedure
      AND NOT (
  p.prokind = 'f'
  AND p.prorettype = 'pg_catalog.trigger'::regtype
  AND p.pronargs = 0
  AND p.prolang = (
    SELECT oid
    FROM pg_language
    WHERE lanname = 'plpgsql'
  )
)
AND NOT (
  p.oid IS NOT DISTINCT FROM to_regprocedure('public.rls_auto_enable()')::oid
  AND p.prokind = 'f'
  AND p.prorettype = 'pg_catalog.event_trigger'::regtype
  AND p.pronargs = 0
)
  ) OR EXISTS (
    SELECT 1 FROM pg_namespace n WHERE has_schema_privilege('sigue_evaluacion_backend',n.oid,'CREATE')
  ) THEN RAISE EXCEPTION 'Permisos efectivos inesperados para el backend de evaluación'; END IF;
END
$$;
COMMIT;
