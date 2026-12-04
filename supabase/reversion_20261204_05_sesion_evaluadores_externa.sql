-- Antes, retire la Edge Function y la credencial dedicada. Conserve los
-- vínculos inertes y los eventos ya registrados, incluidos los cierres.
BEGIN;
SET LOCAL lock_timeout='2s';
ALTER ROLE sigue_evaluacion_backend NOLOGIN PASSWORD NULL;
DROP FUNCTION public.sigue_evento_evaluador_externo(text,text,text,text);
REVOKE USAGE ON SCHEMA public FROM sigue_evaluacion_backend;
DROP ROLE sigue_evaluacion_backend;
COMMIT;
