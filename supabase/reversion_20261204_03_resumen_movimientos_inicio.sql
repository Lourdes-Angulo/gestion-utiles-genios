BEGIN;
SET LOCAL lock_timeout = '2s';
DROP FUNCTION public.sigue_resumen_movimientos_inicio(uuid);
DROP INDEX public.movimientos_inicio_recientes_idx;
COMMIT;
