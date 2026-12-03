-- Verificación posterior de catálogo. Sin lecturas de tablas institucionales.
BEGIN TRANSACTION READ ONLY;
SET LOCAL lock_timeout = '500ms';

WITH esperadas(tabla, politica) AS (VALUES
    ('utiles','alcance_utiles_materiales'),
    ('utiles','sigue_lectura_por_rol'),
    ('asignaciones_personal_anuales','leer_asignacion_propia'),
    ('listas_utiles','sigue_lectura_por_asignacion'),
    ('recepciones','sigue_lectura_recepcion_por_matricula'),
    ('recepciones','sigue_limitar_recepcion_por_matricula'),
    ('estudiantes','sigue_limitar_ficha_actual'),
    ('estudiantes','sigue_lectura_por_asignacion'),
    ('matriculas','lectura')
)
SELECT e.tabla,e.politica,
  p.cmd IS NOT DISTINCT FROM 'SELECT' AS lectura_instalada,
  coalesce(c.relrowsecurity,false) AS rls_activa,
  p.permissive AS tipo,p.roles,p.qual AS predicado
FROM esperadas e
LEFT JOIN pg_policies p ON p.schemaname='public' AND p.tablename=e.tabla AND p.policyname=e.politica
LEFT JOIN pg_class c ON c.oid=to_regclass('public.'||e.tabla)
ORDER BY e.tabla,e.politica;

SELECT NOT p.prosecdef AS usa_permisos_del_invocador,
  has_function_privilege('authenticated',p.oid,'EXECUTE') AS autenticado_autorizado,
  NOT has_function_privilege('anon',p.oid,'EXECUTE') AS anon_bloqueado
FROM pg_proc p WHERE p.oid=to_regprocedure('public.sigue_materiales_de_listas_visibles()');

ROLLBACK;
