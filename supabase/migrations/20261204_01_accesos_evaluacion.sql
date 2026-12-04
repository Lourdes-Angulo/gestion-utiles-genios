BEGIN;

CREATE ROLE sigue_demo NOLOGIN NOINHERIT;
DO $$
BEGIN
  IF current_setting('server_version_num')::int >= 160000 THEN
    EXECUTE 'GRANT sigue_demo TO authenticator WITH ADMIN FALSE, INHERIT FALSE, SET TRUE';
  ELSE
    IF (SELECT rolinherit FROM pg_roles WHERE rolname='authenticator') THEN
      RAISE EXCEPTION 'En PostgreSQL anterior a 16, authenticator debe ser NOINHERIT';
    END IF;
    GRANT sigue_demo TO authenticator;
  END IF;
END
$$;
GRANT USAGE ON SCHEMA public TO sigue_demo;

CREATE TABLE public.sigue_evaluadores_demo (
  codigo text PRIMARY KEY CHECK (codigo IN ('ING-0001','ING-0002','ING-0003','ING-0004','ING-0005')),
  nombre text NOT NULL,
  emisor text,
  sujeto text,
  UNIQUE (emisor,sujeto),
  CHECK ((emisor IS NULL) = (sujeto IS NULL))
);
INSERT INTO public.sigue_evaluadores_demo(codigo,nombre) VALUES
  ('ING-0001','Jaime'),('ING-0002','Roxana'),('ING-0003','Violeta'),('ING-0004','Charlie'),('ING-0005','Rosa');

CREATE FUNCTION public.sigue_validar_enlace_demo()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.sujeto IS NOT NULL AND EXISTS (SELECT 1 FROM public.usuarios u WHERE u.clerk_user_id=NEW.sujeto) THEN
    RAISE EXCEPTION 'Un perfil institucional no puede vincularse a la demostración';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION public.sigue_validar_enlace_demo() FROM PUBLIC,anon,authenticated,sigue_demo;
CREATE TRIGGER sigue_enlace_demo_separado BEFORE INSERT OR UPDATE OF sujeto ON public.sigue_evaluadores_demo
  FOR EACH ROW EXECUTE FUNCTION public.sigue_validar_enlace_demo();

CREATE TABLE public.sigue_historial_accesos (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  codigo text,
  nombre text NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('Institucional','Demostración')),
  perfil text NOT NULL,
  evento text NOT NULL CHECK (evento IN ('Inicio verificado','Solicitud de cierre','Solicitud por inactividad')),
  resultado text NOT NULL CHECK (resultado IN ('Verificado','Solicitado')),
  ocurrido_en timestamptz NOT NULL DEFAULT clock_timestamp(),
  sesion text NOT NULL,
  UNIQUE (sesion,evento)
);
CREATE INDEX sigue_historial_accesos_fecha ON public.sigue_historial_accesos (ocurrido_en DESC,id DESC);

ALTER TABLE public.sigue_evaluadores_demo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sigue_historial_accesos ENABLE ROW LEVEL SECURITY;
-- Neutraliza las concesiones automáticas de Supabase solo en los objetos nuevos.
REVOKE ALL ON public.sigue_evaluadores_demo,public.sigue_historial_accesos FROM PUBLIC,anon,authenticated,service_role,sigue_demo;
REVOKE ALL ON SEQUENCE public.sigue_historial_accesos_id_seq FROM PUBLIC,anon,authenticated,service_role,sigue_demo;
GRANT SELECT (id,codigo,nombre,tipo,perfil,evento,resultado,ocurrido_en) ON public.sigue_historial_accesos TO authenticated;
CREATE POLICY sigue_auditores_acceso ON public.sigue_historial_accesos FOR SELECT TO authenticated
  USING ((SELECT public.sigue_rol_anios()) IN ('Administrador','Directora'));

CREATE FUNCTION public.sigue_identificar_evaluador()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT jsonb_build_object('codigo',e.codigo,'nombre',e.nombre,'aislado',coalesce(auth.jwt()->>'role'='sigue_demo',false))
  FROM public.sigue_evaluadores_demo e
  WHERE e.sujeto=auth.jwt()->>'sub' AND e.emisor=auth.jwt()->>'iss'
$$;

CREATE FUNCTION public.sigue_registrar_evento_acceso(p_evento text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
  token jsonb := auth.jwt();
  sujeto text := token->>'sub';
  emisor text := token->>'iss';
  id_sesion text := coalesce(token->>'session_id',token->>'sid');
  registro text;
  identidad public.sigue_evaluadores_demo;
  cuenta record;
  tipo_cuenta text;
  codigo_cuenta text;
  nombre_cuenta text;
  perfil_cuenta text;
BEGIN
  IF p_evento IS NULL OR p_evento NOT IN ('Inicio verificado','Solicitud de cierre','Solicitud por inactividad')
     OR nullif(sujeto,'') IS NULL OR nullif(emisor,'') IS NULL OR nullif(id_sesion,'') IS NULL THEN
    RAISE EXCEPTION 'Evento o sesión inválida' USING ERRCODE='42501';
  END IF;
  registro := encode(sha256(convert_to(jsonb_build_array(emisor,sujeto,id_sesion)::text,'UTF8')),'hex');
  SELECT * INTO identidad FROM public.sigue_evaluadores_demo e
    WHERE e.emisor=token->>'iss' AND e.sujeto=token->>'sub';
  IF FOUND THEN
    IF token->>'role' IS DISTINCT FROM 'sigue_demo' THEN
      RAISE EXCEPTION 'Sesión de evaluación sin aislamiento' USING ERRCODE='42501';
    END IF;
    tipo_cuenta := 'Demostración';
    codigo_cuenta := identidad.codigo;
    nombre_cuenta := identidad.nombre;
    perfil_cuenta := 'Evaluador';
  ELSE
    IF token->>'role' IS DISTINCT FROM 'authenticated' THEN
      RAISE EXCEPTION 'Sesión institucional requerida' USING ERRCODE='42501';
    END IF;
    SELECT codigo_institucional,nombre,rol INTO cuenta FROM public.usuarios WHERE id=public.sigue_actor_anios();
    IF NOT FOUND THEN RAISE EXCEPTION 'Sesión institucional no habilitada' USING ERRCODE='42501'; END IF;
    tipo_cuenta := 'Institucional';
    codigo_cuenta := cuenta.codigo_institucional;
    nombre_cuenta := cuenta.nombre;
    perfil_cuenta := cuenta.rol;
  END IF;

  -- La sesión firmada permite verificar acceso, no la revocación ni la causa
  -- de una salida. Las señales del cliente se guardan como solicitudes.
  INSERT INTO public.sigue_historial_accesos(codigo,nombre,tipo,perfil,evento,resultado,sesion)
  VALUES (codigo_cuenta,nombre_cuenta,tipo_cuenta,perfil_cuenta,p_evento,
          CASE WHEN p_evento='Inicio verificado' THEN 'Verificado' ELSE 'Solicitado' END,registro)
  ON CONFLICT(sesion,evento) DO NOTHING;
END
$$;
REVOKE ALL ON FUNCTION public.sigue_identificar_evaluador(),public.sigue_registrar_evento_acceso(text) FROM PUBLIC,anon,authenticated,sigue_demo;
GRANT EXECUTE ON FUNCTION public.sigue_identificar_evaluador(),public.sigue_registrar_evento_acceso(text) TO authenticated,sigue_demo;

-- Revisa permisos efectivos, incluidas las concesiones de PUBLIC.
-- Se inspecciona cualquier esquema no interno que el rol pueda usar, además de Storage.
DO $$
DECLARE objeto text;
BEGIN
  SELECT quote_ident(n.nspname) INTO objeto
  FROM pg_namespace n
  WHERE has_schema_privilege('sigue_demo',n.oid,'CREATE')
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'El rol demo tiene CREATE en el esquema %', objeto;
  END IF;

  SELECT format('%I.%I',n.nspname,t.relname) INTO objeto
  FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND (n.nspname IN ('public','storage') OR has_schema_privilege('sigue_demo',n.oid,'USAGE'))
    AND (
      (t.relkind IN ('r','p','v','m','f') AND (
        has_table_privilege('sigue_demo',t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        OR CASE WHEN current_setting('server_version_num')::int >= 170000
                THEN has_table_privilege('sigue_demo',t.oid,'MAINTAIN') ELSE false END
        OR has_any_column_privilege('sigue_demo',t.oid,'SELECT,INSERT,UPDATE,REFERENCES')
      ))
      OR (t.relkind='S' AND has_sequence_privilege('sigue_demo',t.oid,'SELECT,USAGE,UPDATE'))
    )
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'El rol demo tiene permisos sobre la relación %', objeto;
  END IF;

  SELECT p.oid::regprocedure::text INTO objeto
  FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema'
    AND has_schema_privilege('sigue_demo',n.oid,'USAGE')
    AND (p.prosecdef OR n.nspname IN ('public','graphql_public'))
    AND p.oid NOT IN ('public.sigue_identificar_evaluador()'::regprocedure,
                      'public.sigue_registrar_evento_acceso(text)'::regprocedure)
    -- PL/pgSQL exige un contexto de trigger; una llamada SQL normal falla.
    AND NOT (p.prokind='f' AND p.prorettype='pg_catalog.trigger'::regtype
             AND p.pronargs=0 AND p.prolang=(SELECT oid FROM pg_language WHERE lanname='plpgsql'))
    AND has_function_privilege('sigue_demo',p.oid,'EXECUTE')
  LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'RPC no autorizada ejecutable por sigue_demo: %', objeto;
  END IF;
END
$$;
CREATE FUNCTION public.sigue_filtro_usuarios_accesos()
RETURNS TABLE(codigo text,nombre text) LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $$
  SELECT DISTINCT ON (a.codigo) a.codigo,a.nombre
  FROM public.sigue_historial_accesos a WHERE a.codigo IS NOT NULL
  ORDER BY a.codigo,a.ocurrido_en DESC,a.id DESC LIMIT 200
$$;
REVOKE ALL ON FUNCTION public.sigue_filtro_usuarios_accesos() FROM PUBLIC,anon,authenticated,sigue_demo;
GRANT EXECUTE ON FUNCTION public.sigue_filtro_usuarios_accesos() TO authenticated;

COMMIT;