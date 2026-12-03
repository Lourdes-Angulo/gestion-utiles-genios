-- Propuesta de diagnóstico. Ejecutar en una copia aislada y con una sesión
-- institucional representativa de cada rol. El rol postgres del SQL Editor
-- puede omitir RLS y no reproduce los planes de la aplicación.
-- Revisar tiempo total, buffers, escaneos y filas descartadas. Comparar
-- lecturas de primera página y repetir con el año seleccionado.
BEGIN TRANSACTION READ ONLY;
SET LOCAL statement_timeout = '15s';

EXPLAIN (ANALYZE, BUFFERS, TIMING OFF) SELECT * FROM public.listas_utiles ORDER BY id LIMIT 250;
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF) SELECT * FROM public.matriculas ORDER BY id LIMIT 250;
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF) SELECT * FROM public.recepciones ORDER BY id LIMIT 250;
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF) SELECT * FROM public.utiles ORDER BY id LIMIT 250;
EXPLAIN (ANALYZE, BUFFERS, TIMING OFF) SELECT * FROM public.movimientos ORDER BY fecha DESC, id LIMIT 250;

ROLLBACK;