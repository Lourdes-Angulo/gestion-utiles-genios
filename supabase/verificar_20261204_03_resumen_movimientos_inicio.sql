BEGIN READ ONLY;
SELECT c.relrowsecurity AS movimientos_con_rls, NOT p.prosecdef AS permisos_del_invocador,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_autorizado,
       NOT has_function_privilege('anon',p.oid,'EXECUTE') AS anon_denegado,
       CASE WHEN to_regrole('sigue_demo') IS NOT NULL
            THEN NOT has_function_privilege('sigue_demo',p.oid,'EXECUTE') END AS demo_denegado
FROM pg_proc p CROSS JOIN pg_class c
WHERE p.oid=to_regprocedure('public.sigue_resumen_movimientos_inicio(uuid)')
  AND c.oid='public.movimientos'::regclass;
SELECT indexrelid::regclass AS indice, indisvalid AS valido
FROM pg_index WHERE indexrelid=to_regclass('public.movimientos_inicio_recientes_idx');
ROLLBACK;
