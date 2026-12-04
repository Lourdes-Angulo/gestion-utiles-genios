BEGIN READ ONLY;
SELECT rolcanlogin, NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper
       AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication AS rol_restringido,
       NOT EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member=pg_roles.oid) AS sin_roles_heredados
FROM pg_roles WHERE rolname='sigue_evaluacion_backend';
SELECT has_function_privilege('sigue_evaluacion_backend',p.oid,'EXECUTE') AS backend_autorizado,
       NOT has_function_privilege('authenticated',p.oid,'EXECUTE')
       AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
       AND NOT has_function_privilege('sigue_demo',p.oid,'EXECUTE') AS clientes_denegados
FROM pg_proc p WHERE p.oid=to_regprocedure('public.sigue_evento_evaluador_externo(text,text,text,text)');
SELECT relname AS tabla,relrowsecurity AS rls_activa
FROM pg_class WHERE oid IN ('public.sigue_evaluadores_demo'::regclass,'public.sigue_historial_accesos'::regclass)
ORDER BY tabla;
SELECT convalidated AS restriccion_validada
FROM pg_constraint WHERE conrelid='public.sigue_historial_accesos'::regclass
  AND conname='sigue_historial_accesos_evento_check';

SELECT codigo,emisor_externo IS NOT NULL AND sujeto_externo IS NOT NULL AS vinculado
FROM public.sigue_evaluadores_demo ORDER BY codigo;
ROLLBACK;
