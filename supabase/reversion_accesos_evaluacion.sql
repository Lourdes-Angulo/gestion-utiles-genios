-- Revertir primero el frontend. Reponer la configuración anterior de Clerk.
-- Conserva auditoría y mapeos como archivo privado y evita perder evidencia.
BEGIN;
REVOKE sigue_demo FROM authenticator;
DROP FUNCTION public.sigue_filtro_usuarios_accesos();
DROP FUNCTION public.sigue_registrar_evento_acceso(text);
DROP FUNCTION public.sigue_identificar_evaluador();
DROP TRIGGER sigue_enlace_demo_separado ON public.sigue_evaluadores_demo;
DROP FUNCTION public.sigue_validar_enlace_demo();
DROP POLICY sigue_auditores_acceso ON public.sigue_historial_accesos;
REVOKE SELECT (id,codigo,nombre,tipo,perfil,evento,resultado,ocurrido_en) ON public.sigue_historial_accesos FROM authenticated;
REVOKE USAGE ON SCHEMA public FROM sigue_demo;
DROP ROLE sigue_demo;
CREATE SCHEMA sigue_accesos_archivo;
REVOKE ALL ON SCHEMA sigue_accesos_archivo FROM PUBLIC,anon,authenticated;
ALTER TABLE public.sigue_historial_accesos SET SCHEMA sigue_accesos_archivo;
ALTER TABLE public.sigue_evaluadores_demo SET SCHEMA sigue_accesos_archivo;
COMMIT;