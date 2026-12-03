-- Consultas de solo lectura. Evaluar con una sesión institucional real.
-- SQL Editor usa normalmente postgres: en ese caso solo informa que se
-- requiere una sesión autenticada y omite los conteos sujetos a RLS.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

WITH identidad AS (
  SELECT current_user = 'authenticated' AND public.sigue_actor_anios() IS NOT NULL AS verificado,
         public.sigue_rol_anios() AS rol
),
alcance AS (
  -- Replica el SELECT directo de AppContext. Un conteo de cero es distinto
  -- de un error SQL y de una recepción descartada por un JOIN posterior.
  SELECT 'recepciones_directas' AS fuente, NULL::integer AS anio,
    NULL::text AS nivel, NULL::text AS grado, count(*) AS visibles
  FROM identidad i CROSS JOIN public.recepciones r
  WHERE i.verificado HAVING EXISTS (SELECT 1 FROM identidad WHERE verificado)
  UNION ALL
  SELECT 'matriculas', a.anio, m.nivel, m.grado, count(*)
  FROM identidad i, public.matriculas m JOIN public.anios_escolares a ON a.id = m.anio_id
  WHERE i.verificado GROUP BY a.anio, m.nivel, m.grado
  UNION ALL
  SELECT 'recepciones', a.anio, m.nivel, m.grado, count(*)
  FROM identidad i, public.recepciones r
  JOIN public.matriculas m ON m.id = r.matricula_id AND m.anio_id = r.anio_id
  JOIN public.anios_escolares a ON a.id = m.anio_id
  WHERE i.verificado GROUP BY a.anio, m.nivel, m.grado
  UNION ALL
  SELECT 'listas', a.anio, l.nivel, l.grado, count(*)
  FROM identidad i, public.listas_utiles l JOIN public.anios_escolares a ON a.anio::text = l."anioEscolar"::text
  WHERE i.verificado GROUP BY a.anio, l.nivel, l.grado
  UNION ALL
  SELECT 'fichas_completas_por_grado_de_ficha', NULL, e.nivel, e.grado, count(*)
  FROM identidad i, public.estudiantes e WHERE i.verificado GROUP BY e.nivel, e.grado
  UNION ALL
  SELECT 'catalogo_compartido', NULL, NULL, NULL, count(*)
  FROM identidad i CROSS JOIN public.utiles u WHERE i.verificado HAVING EXISTS (SELECT 1 FROM identidad WHERE verificado)
)
SELECT i.rol, CASE WHEN i.verificado THEN 'Sesión institucional'
  ELSE 'Conteos omitidos: use una sesión institucional real para comprobar RLS' END AS estado,
  a.fuente, a.anio, a.nivel, a.grado, a.visibles
FROM identidad i LEFT JOIN alcance a ON true
ORDER BY a.fuente, a.anio, a.nivel, a.grado;

ROLLBACK;
