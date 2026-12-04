BEGIN READ ONLY;
SELECT c.relname AS tabla, c.relrowsecurity AS rls_activa, p.policyname,
       CASE WHEN c.relname='matriculas' THEN
         p.qual LIKE '%Auxiliar%' AND p.qual LIKE '%NULL::text%'
       ELSE p.qual LIKE '%sigue_puede_leer_ficha_actual%' END AS lectura_esperada
FROM pg_class c JOIN pg_policies p ON p.tablename=c.relname
WHERE c.relnamespace='public'::regnamespace AND p.schemaname='public'
  AND (p.tablename,p.policyname) IN (('matriculas','lectura'),('estudiantes','sigue_limitar_ficha_actual'));
SELECT p.prosecdef AS definer, p.provolatile='s' AS estable,
       has_function_privilege('authenticated',p.oid,'EXECUTE') AS authenticated_autorizado,
       NOT has_function_privilege('anon',p.oid,'EXECUTE') AS anon_denegado,
       CASE WHEN to_regrole('sigue_demo') IS NOT NULL
            THEN NOT has_function_privilege('sigue_demo',p.oid,'EXECUTE') END AS demo_denegado
FROM pg_proc p
WHERE p.oid=to_regprocedure('public.sigue_puede_leer_ficha_actual(text,text,text)');
ROLLBACK;
