BEGIN READ ONLY;
SELECT codigo, nombre, sujeto IS NOT NULL AS configurado
FROM public.sigue_evaluadores_demo ORDER BY codigo;
SELECT rolname, rolcanlogin, rolinherit, rolbypassrls FROM pg_roles WHERE rolname='sigue_demo';
SELECT has_column_privilege('authenticated','public.sigue_historial_accesos','id','SELECT') AS lectura_sujeta_a_rls,
       NOT has_column_privilege('authenticated','public.sigue_historial_accesos','sesion','SELECT') AS identificador_privado,
       NOT has_any_column_privilege('sigue_demo','public.sigue_historial_accesos','SELECT') AS demo_sin_lectura,
       NOT has_table_privilege('authenticated','public.sigue_historial_accesos','INSERT') AS sin_insercion_directa;
SELECT policyname,qual FROM pg_policies WHERE schemaname='public' AND tablename='sigue_historial_accesos';
SELECT a.rolname AS miembro, m.admin_option,
       coalesce((to_jsonb(m)->>'inherit_option')::boolean,a.rolinherit) AS hereda,
       coalesce((to_jsonb(m)->>'set_option')::boolean,true) AS permite_set
FROM pg_auth_members m JOIN pg_roles a ON a.oid=m.member
WHERE m.roleid='sigue_demo'::regrole;
SELECT c.relname,c.relrowsecurity,c.relacl
FROM pg_class c WHERE c.oid IN ('public.sigue_evaluadores_demo'::regclass,
 'public.sigue_historial_accesos'::regclass,'public.sigue_historial_accesos_id_seq'::regclass)
ORDER BY c.relname;
SELECT nspname,has_schema_privilege('sigue_demo',oid,'USAGE') AS uso_demo
FROM pg_namespace WHERE nspname IN ('public','graphql_public','storage','sigue_privado');
SELECT has_function_privilege('sigue_demo','public.sigue_identificar_evaluador()','EXECUTE') AS identificar,
       has_function_privilege('sigue_demo','public.sigue_registrar_evento_acceso(text)','EXECUTE') AS registrar,
       NOT has_function_privilege('sigue_demo','public.sigue_filtro_usuarios_accesos()','EXECUTE') AS filtro_reservado;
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
ROLLBACK;