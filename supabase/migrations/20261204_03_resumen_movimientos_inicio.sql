BEGIN;
SET LOCAL lock_timeout = '2s';

-- El historial sigue sujeto a RLS. Solo se agrega el año activo visible.
CREATE FUNCTION public.sigue_resumen_movimientos_inicio(p_anio_id uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  WITH periodo AS MATERIALIZED (
    SELECT a.id FROM public.anios_escolares a
    WHERE a.id = p_anio_id AND a.estado = 'Activo'
      AND (SELECT public.sigue_rol_anios()) IN ('Administrador','Directora','Secretaria')
  ), base AS MATERIALIZED (
    SELECT left(to_jsonb(m.fecha) #>> '{}', 7) AS mes, m.tipo, m.cantidad, m.fecha, m.id,
           m."utilId" AS util_id, coalesce(m."utilNombre",'') AS nombre
    FROM public.movimientos m
    WHERE m.anio_id = (SELECT id FROM periodo) AND m.tipo IN ('Entrada','Salida')
  ), mensual AS (
    SELECT coalesce(mes,'') AS mes,
      coalesce(sum(cantidad) FILTER (WHERE tipo='Entrada'),0) AS entradas,
      coalesce(sum(cantidad) FILTER (WHERE tipo='Salida'),0) AS salidas
    FROM base GROUP BY coalesce(mes,'')
  ), salidas AS (
    SELECT nombre, cantidad, fecha, id,
           row_number() OVER (ORDER BY fecha DESC,id) AS orden
    FROM base WHERE tipo='Salida'
  ), consumo AS (
    SELECT nombre AS name, coalesce(sum(cantidad),0) AS consumo, min(orden) AS orden
    FROM salidas GROUP BY nombre ORDER BY consumo DESC, orden LIMIT 5
  ), demanda AS (
    SELECT util_id AS id, coalesce(sum(cantidad),0) AS cantidad,
           count(DISTINCT coalesce(mes,'')) AS meses
    FROM base WHERE tipo='Salida' AND util_id IS NOT NULL GROUP BY util_id
  )
  SELECT CASE WHEN EXISTS (SELECT 1 FROM periodo) THEN jsonb_build_object(
    'meses', coalesce((SELECT jsonb_agg(mensual ORDER BY mes) FROM mensual),'[]'::jsonb),
    'consumo', coalesce((SELECT jsonb_agg(jsonb_build_object('name',c.name,'consumo',c.consumo) ORDER BY c.consumo DESC,c.orden) FROM consumo c),'[]'::jsonb),
    'demanda', coalesce((SELECT jsonb_agg(demanda ORDER BY id) FROM demanda),'[]'::jsonb)
  ) END
$$;

REVOKE ALL ON FUNCTION public.sigue_resumen_movimientos_inicio(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sigue_resumen_movimientos_inicio(uuid) TO authenticated;
DO $$
BEGIN
  IF to_regrole('sigue_demo') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION public.sigue_resumen_movimientos_inicio(uuid) FROM sigue_demo;
    IF has_function_privilege('sigue_demo','public.sigue_resumen_movimientos_inicio(uuid)','EXECUTE') THEN
      RAISE EXCEPTION 'El rol sigue_demo tiene acceso efectivo al resumen institucional';
    END IF;
  END IF;
END
$$;

-- Para la consulta separada del feed de cinco movimientos recientes.
CREATE INDEX movimientos_inicio_recientes_idx ON public.movimientos (anio_id, fecha DESC, id);

COMMIT;
