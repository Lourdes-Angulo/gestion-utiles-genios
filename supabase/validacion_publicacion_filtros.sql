-- Ejecutar completo en SQL Editor antes de migrar y después de cada migración.
-- Devuelve definiciones y huellas; no devuelve fichas ni filas de estudiantes.
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;

WITH
objetivos(esquema, tabla) AS (VALUES
  ('public','utiles'), ('public','listas_utiles'), ('public','matriculas'),
  ('public','recepciones'), ('public','movimientos'), ('public','estudiantes'),
  ('public','asignaciones_personal_anuales'), ('public','anios_escolares'),
  ('public','usuarios'), ('public','evaluaciones_stock'),
  ('sigue_privado','autorizacion_stock_recepcion')
),
tablas AS (
  SELECT o.*, c.oid, c.relrowsecurity, c.relforcerowsecurity, c.relowner, c.relacl
  FROM objetivos o
  LEFT JOIN pg_namespace n ON n.nspname = o.esquema
  LEFT JOIN pg_class c ON c.relnamespace = n.oid AND c.relname = o.tabla
),
politicas AS (
  SELECT p.* FROM pg_policies p JOIN tablas t ON t.esquema = p.schemaname AND t.tabla = p.tablename
),
triggers AS (
  SELECT t.esquema, t.tabla, g.tgname, g.tgenabled, g.tgfoid, pg_get_triggerdef(g.oid, true) AS ddl
  FROM tablas t JOIN pg_trigger g ON g.tgrelid = t.oid WHERE NOT g.tgisinternal
),
funciones AS (
  SELECT p.oid, n.nspname, p.oid::regprocedure::text AS firma, p.prosecdef, p.proowner, p.proacl,
         pg_get_functiondef(p.oid) AS ddl
  FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.prokind = 'f' AND (
    p.oid IN (SELECT tgfoid FROM triggers)
    OR (n.nspname IN ('public','sigue_privado') AND (
      p.proname IN (
        'puede_acceder_aula','sigue_acceso_habilitado','sigue_tiene_rol',
        'sigue_actor_anios','sigue_rol_anios','sigue_usuario_autenticado_id',
        'sigue_guardar_recepcion','sigue_guardar_recepcion_anual',
        'sigue_puede_atender_matricula_activa','proteger_stock_utiles',
        'sigue_puede_leer_lista_materiales','sigue_anios_autorizados_material',
        'sigue_puede_leer_util_materiales','sigue_puede_asociar_alta_docente',
        'sigue_puede_leer_catalogo_materiales','sigue_puede_leer_recepcion_matricula',
        'sigue_puede_leer_ficha_actual','sigue_nombres_matriculas',
        'sigue_eliminar_util','sigue_validar_eliminacion_util'
      ) OR p.prosrc LIKE '%autorizacion_stock_recepcion%'
    ))
  )
),
anio_2026 AS (SELECT id, estado FROM public.anios_escolares WHERE anio = 2026),
integridad AS (
  SELECT
    (SELECT count(*) FROM public.matriculas m JOIN anio_2026 a ON a.id = m.anio_id) AS matriculas_2026,
    (SELECT count(*) FROM public.recepciones r JOIN anio_2026 a ON a.id = r.anio_id) AS recepciones_2026,
    (SELECT count(*) FROM public.recepciones) AS recepciones_totales,
    (SELECT count(*) FROM public.recepciones r WHERE r.anio_id IS NULL AND r.matricula_id IS NULL) AS sin_periodo_ni_matricula,
    (SELECT count(*) FROM public.recepciones r
      LEFT JOIN public.matriculas m ON m.id = r.matricula_id
      WHERE (r.anio_id IS NOT NULL OR r.matricula_id IS NOT NULL)
        AND (m.id IS NULL OR r.anio_id IS DISTINCT FROM m.anio_id
          OR r."estudianteId"::text IS DISTINCT FROM m.estudiante_id::text)) AS inconsistencias
),
resultados AS (
  SELECT '00_ejecucion' AS seccion, 'momento' AS objeto, jsonb_build_object(
    'utc', now() AT TIME ZONE 'UTC', 'bogota', now() AT TIME ZONE 'America/Bogota',
    'rol_sql', current_user, 'solo_lectura', current_setting('transaction_read_only'),
    'estado_2026', (SELECT estado FROM anio_2026)
  ) AS detalle
  UNION ALL
  SELECT '01_integridad', 'conteos', to_jsonb(i) FROM integridad i
  UNION ALL
  SELECT '01_etapas', 'objetos_de_filtros', jsonb_build_object(
    'materiales', to_regprocedure('public.sigue_puede_leer_catalogo_materiales(text)') IS NOT NULL,
    'recepciones', to_regprocedure('public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text)') IS NOT NULL,
    'eliminar_util', to_regprocedure('public.sigue_eliminar_util(text)') IS NOT NULL,
    'indice_materiales', to_regclass('public.listas_materiales_items_gin') IS NOT NULL
  )
  UNION ALL
  SELECT '02_huellas', 'filas_y_stock', jsonb_build_object(
    'matriculas', (SELECT md5(coalesce(string_agg(md5(to_jsonb(m)::text), ',' ORDER BY id), '')) FROM public.matriculas m),
    'recepciones', (SELECT md5(coalesce(string_agg(md5(to_jsonb(r)::text), ',' ORDER BY id), '')) FROM public.recepciones r),
    'movimientos', (SELECT md5(coalesce(string_agg(md5(to_jsonb(m)::text), ',' ORDER BY id), '')) FROM public.movimientos m),
    'catalogo_sin_nuevas_columnas', (SELECT md5(coalesce(string_agg(md5((to_jsonb(u) - ARRAY[
      'alta_docente_por','alta_docente_anio','alta_docente_nivel','alta_docente_grado'
    ])::text), ',' ORDER BY id), '')) FROM public.utiles u),
    'listas', (SELECT md5(coalesce(string_agg(md5(to_jsonb(l)::text), ',' ORDER BY id), '')) FROM public.listas_utiles l)
  )
  UNION ALL
  SELECT '03_tablas', esquema || '.' || tabla, jsonb_build_object(
    'existe', oid IS NOT NULL, 'rls', relrowsecurity, 'force_rls', relforcerowsecurity,
    'propietario', pg_get_userbyid(relowner), 'acl', relacl,
    'columnas', (SELECT jsonb_object_agg(a.attname, format_type(a.atttypid, a.atttypmod))
      FROM pg_attribute a WHERE a.attrelid = t.oid AND a.attnum > 0 AND NOT a.attisdropped)
  ) FROM tablas t
  UNION ALL
  SELECT '04_politicas', schemaname || '.' || tablename || '.' || policyname, to_jsonb(p)
    FROM politicas p
  UNION ALL
  SELECT '05_triggers', esquema || '.' || tabla || '.' || tgname,
    jsonb_build_object('habilitacion', tgenabled, 'ddl', ddl, 'huella', md5(ddl))
    FROM triggers
  UNION ALL
  SELECT '06_funciones', nspname || ' / ' || firma,
    jsonb_build_object('security_definer', prosecdef, 'propietario', pg_get_userbyid(proowner),
      'acl', proacl, 'ddl', ddl, 'huella', md5(ddl)) FROM funciones
  UNION ALL
  SELECT '07_reversion', schemaname || '.' || tablename || '.' || policyname,
    jsonb_build_object('restaurar_using', format('ALTER POLICY %I ON %I.%I USING (%s);',
      policyname, schemaname, tablename, coalesce(qual, 'true')))
  FROM politicas
  WHERE schemaname = 'public' AND (tablename, policyname) IN (
    ('listas_utiles','sigue_lectura_por_asignacion'), ('matriculas','lectura'),
    ('utiles','sigue_lectura_por_rol'), ('estudiantes','sigue_lectura_por_asignacion')
  )
  UNION ALL
  SELECT DISTINCT '08_dependencias_rls',
    t.esquema || '.' || t.tabla || '.' || p.polname::text || ' → ' || pg_describe_object(d.refclassid, d.refobjid, 0),
    jsonb_build_object('depende_de', pg_describe_object(d.refclassid, d.refobjid, 0),
      'tipo', CASE WHEN d.refclassid = 'pg_proc'::regclass THEN 'función' ELSE 'relación' END)
  FROM tablas t JOIN pg_policy p ON p.polrelid = t.oid
  JOIN pg_depend d ON d.classid = 'pg_policy'::regclass AND d.objid = p.oid
  WHERE (d.refclassid = 'pg_class'::regclass AND d.refobjid <> t.oid)
     OR d.refclassid = 'pg_proc'::regclass
)
SELECT seccion, objeto, detalle FROM resultados ORDER BY seccion, objeto;

ROLLBACK;
