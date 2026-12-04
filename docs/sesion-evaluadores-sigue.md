# Despliegue de la sesión de evaluación

## Preparación

1. Mantén la aplicación Clerk institucional y su integración de Supabase intactas. Prepara una aplicación Clerk exclusiva para evaluadores. **El emisor de evaluación debe quedar fuera de Authentication → Third-Party Auth de Supabase institucional.** En Clerk habilita identificación por nombre de usuario y contraseña, deshabilita el registro público y configura los orígenes autorizados.
2. En esa aplicación añade `{"sigue_db_role":"{{user.public_metadata.sigue_db_role}}"}` al token de sesión. Establece `{"sigue_db_role":"sigue_demo"}` únicamente en las cuentas autorizadas. El API valida firma RS256 por JWKS del emisor fijado, origen `azp`, fechas, sesión, sujeto y mapeo exacto en el servidor.
3. Conserva el registro único de Jaime `ING-0001` en SIGUE. Una cuenta Clerk conserva su sujeto en una sola instancia. Para cambiar de emisor necesita una credencial de evaluación bajo ese emisor. Vincula el sujeto nuevo a la **misma fila** de SIGUE. Cuando el piloto funcione, retira el acceso antiguo de Jaime en la instancia compartida y revoca sus sesiones antiguas. Espera su caducidad y confirma que el acceso legado dejó de funcionar antes de distribuir las credenciales. Conserva la fila de SIGUE y el historial.

## Base de datos y Edge Function

1. Ensaya primero en un Supabase aislado. Tras aprobación, aplica únicamente `20261204_05_sesion_evaluadores_externa.sql` en SIGUE. Ejecuta `verificar_20261204_05_sesion_evaluadores_externa.sql`. El rol nuevo debe seguir NOLOGIN al terminar la migración. La comprobación de ACL debe permitir solo el backend.
2. Desde una conexión administrativa segura, usa `psql` y `\password sigue_evaluacion_backend` para fijar la contraseña sin escribirla en SQL Editor, shell history ni Git. Ejecuta `ALTER ROLE sigue_evaluacion_backend LOGIN;` únicamente después de verificar sus permisos. Configura la cadena del *pooler independiente para ese rol* con TLS validado. Usa el host y formato de usuario indicados por Connect en SIGUE, sustituyendo el usuario por el rol dedicado. No utilices la conexión de `postgres` ni una clave `service_role`.
3. Guarda estos secretos/configuraciones en SIGUE para la Edge Function. Evita valores reales en comandos con historial o archivos versionados.

   - `SIGUE_CLERK_EVALUADORES_EMISOR` origen exacto del emisor nuevo, HTTPS.
   - `SIGUE_CLERK_INSTITUCIONAL_EMISOR` origen exacto del emisor institucional.
   - `SIGUE_EVALUADORES_ORIGEN` origen HTTPS que servirá `evaluadores.html`, preferiblemente un origen dedicado.
   - `SIGUE_CLERK_EVALUADORES_SECRET` clave del backend del Clerk exclusivo.
   - `SIGUE_EVALUADORES_DB_URL` URL TLS con identidad del rol limitado.

4. Despliega únicamente `sesion-evaluadores`, con la validación del gateway desactivada **solo en esa función**, porque verifica los JWT del emisor separado en su propio código. Desde SIGUE, tras autorización, usa `supabase functions deploy sesion-evaluadores --project-ref <REF_SIGUE> --no-verify-jwt`. Prueba una petición sin token o con un token del emisor institucional: debe rechazarse.
5. Define en Vercel `VITE_SIGUE_CLERK_EVALUADORES_KEY` (publishable key de la aplicación dedicada), `VITE_SIGUE_EVALUADORES_API` (URL HTTPS de la Edge Function) y `VITE_SIGUE_EVALUADORES_URL` (URL completa de `evaluadores.html`). La entrada institucional deriva los códigos ING a esa página. La entrada de evaluación no inicializa el cliente institucional. Publica primero una vista previa y configura su origen exacto en Clerk y en la función de ensayo.

## Vinculación y comprobación

En SQL Editor vincula la identidad de evaluación en la fila existente. Utiliza un código por ejecución y confirma una fila actualizada.

```sql
UPDATE public.sigue_evaluadores_demo
SET emisor_externo = '<emisor HTTPS de evaluación>',
    sujeto_externo = '<ID exacto del usuario Clerk de evaluación>'
WHERE codigo = 'ING-0001'
  AND emisor_externo IS NULL AND sujeto_externo IS NULL
RETURNING codigo, nombre;
```

Con Jaime, verifica el panel ficticio de 2026, el nombre, el código, y que un token de esa sesión sea rechazado por REST, GraphQL, Storage privado y Realtime institucionales. Usa un control institucional autorizado y peticiones de lectura. Verifica en **Auditoría → Accesos al sistema** los eventos de inicio y cierre tras usar **Cerrar sesión**. La función confirma el estado activo para el inicio y la revocación de Clerk para el cierre. El servidor asigna la hora y deduplica por sesión. Cerrar una pestaña o la caducidad natural no generan un cierre verificado. Si falla la escritura tras revocar, el cierre no se acredita y debe investigarse. Una repetición con el mismo token vigente puede completar el registro.

Luego crea y vincula `ing-0002` Roxana, `ing-0003` Violeta, `ing-0004` Charlie e `ing-0005` Rosa con credenciales individuales. Verifica cada sesión antes de entregar el acceso. No crees perfiles en `usuarios` ni usuarios de Supabase Auth. Prueba además que Administrador, Directora, Secretaría, Profesora y Auxiliar conserven su sesión habitual y que solo Administrador y Directora lean el historial.

Para revertir, suspende los accesos de evaluación, retira la función y sus credenciales, restaura el frontend anterior si hiciera falta y aplica `reversion_20261204_05_sesion_evaluadores_externa.sql`. Se conservan los eventos y los vínculos externos quedan inertes. La comprobación de extremo a extremo con Clerk y Supabase reales sigue obligatoria antes de publicar.
