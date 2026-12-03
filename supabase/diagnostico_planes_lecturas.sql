-- Consultas de diagnóstico. No ejecutan las lecturas de aplicación ni hacen DDL.
-- Para que el plan incluya RLS, usar una sesión institucional del rol afectado.
-- Ejecutar el inventario con el operador de base de datos si el rol no ve el catálogo.
BEGIN TRANSACTION READ ONLY;
SET LOCAL lock_timeout = '500ms';

SELECT schemaname, tablename, policyname, permissive, roles, qual
FROM pg_policies
WHERE schemaname = 'public' AND cmd IN ('SELECT', 'ALL') AND tablename IN
  ('utiles','listas_utiles','matriculas','estudiantes','recepciones','asignaciones_personal_anuales')
ORDER BY tablename, policyname;

SELECT t.relname AS tabla, i.relname AS indice, x.indisvalid AS valido, pg_get_indexdef(i.oid) AS definicion
FROM pg_index x JOIN pg_class t ON t.oid = x.indrelid
JOIN pg_class i ON i.oid = x.indexrelid JOIN pg_namespace n ON n.oid = t.relnamespace
WHERE n.nspname = 'public' AND t.relname IN
  ('utiles','listas_utiles','matriculas','estudiantes','recepciones','asignaciones_personal_anuales','usuarios','anios_escolares','evaluaciones_stock')
ORDER BY t.relname, i.relname;

SELECT n.nspname AS esquema, e.extversion
FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace
WHERE e.extname='pg_stat_statements';

-- EXPLAIN a secas: los tiempos y filas del plan son estimaciones, no latencias.
EXPLAIN (COSTS, VERBOSE) SELECT * FROM public.utiles ORDER BY id LIMIT 250;
EXPLAIN (COSTS, VERBOSE) SELECT * FROM public.evaluaciones_stock
  WHERE anio_id = (SELECT id FROM public.anios_escolares WHERE estado='Activo');
EXPLAIN (COSTS, VERBOSE) SELECT * FROM public.listas_utiles ORDER BY id LIMIT 250;
EXPLAIN (COSTS, VERBOSE) SELECT * FROM public.matriculas ORDER BY id LIMIT 250;
EXPLAIN (COSTS, VERBOSE) SELECT * FROM public.estudiantes ORDER BY id LIMIT 250;
EXPLAIN (COSTS, VERBOSE) SELECT * FROM public.recepciones ORDER BY id LIMIT 250;

ROLLBACK;

-- Solo si el operador confirma que pg_stat_statements está en extensions.
-- Consultar las estadísticas acumuladas sin mostrar texto SQL ni parámetros.
-- SELECT queryid, calls, round(mean_exec_time::numeric, 1) AS media_ms,
--        round(max_exec_time::numeric, 1) AS max_ms, rows, shared_blks_read
-- FROM extensions.pg_stat_statements
-- WHERE query ~* '(listas_utiles|matriculas|recepciones|estudiantes|evaluaciones_stock|utiles)'
-- ORDER BY total_exec_time DESC LIMIT 15;