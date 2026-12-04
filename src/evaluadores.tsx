import { ClerkProvider, SignIn, useAuth, useClerk } from '@clerk/react';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import DemoJaime from './components/DemoJaime';
import { leerPerfilDemo, type PerfilDemo } from './lib/accesosSistema';
import './index.css';

const clave = import.meta.env.VITE_SIGUE_CLERK_EVALUADORES_KEY;
const api = import.meta.env.VITE_SIGUE_EVALUADORES_API;

function Evaluadores() {
  const { isLoaded, isSignedIn, sessionId, getToken } = useAuth();
  const { signOut } = useClerk();
  const [verificada, setVerificada] = useState<{ id: string; perfil: PerfilDemo }>();
  const [error, setError] = useState('');
  const [cerrando, setCerrando] = useState(false);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !sessionId) return;
    const control = new AbortController();
    setError('');
    void (async () => {
      const token = await getToken();
      if (!token || control.signal.aborted) throw new Error();
      const respuesta = await fetch(api, {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'X-Sigue-Accion': 'inicio' },
        credentials: 'omit', signal: AbortSignal.any([control.signal, AbortSignal.timeout(12000)]),
      });
      if (!respuesta.ok) throw new Error();
      const perfil = leerPerfilDemo({ ...await respuesta.json(), aislado: true });
      if (!perfil || control.signal.aborted) throw new Error();
      setVerificada({ id: sessionId, perfil });
    })().catch(() => {
      if (!control.signal.aborted) setError('No se pudo verificar la cuenta de evaluación.');
    });
    return () => control.abort();
  }, [isLoaded, isSignedIn, sessionId, getToken]);

  async function cerrar() {
    if (cerrando) return;
    setCerrando(true);
    setError('');
    try {
      const token = await getToken();
      if (!token) throw new Error();
      const respuesta = await fetch(api, {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'X-Sigue-Accion': 'cierre' },
        credentials: 'omit', signal: AbortSignal.timeout(12000),
      });
      if (!respuesta.ok) throw new Error();
      setVerificada(undefined);
      try { await signOut(); } finally { window.location.replace('/evaluadores.html'); }
    } catch {
      setError('El servicio no confirmó el cierre. Vuelve a intentarlo o cierra la pestaña.');
    } finally { setCerrando(false); }
  }

  if (isSignedIn && sessionId && verificada?.id === sessionId) {
    return <>
      {error && <p role="alert" className="fixed inset-x-0 top-0 z-50 bg-rose-50 p-4 text-rose-900">{error}</p>}
      <DemoJaime onLogout={() => void cerrar()} perfil={verificada.perfil} />
    </>;
  }
  return <main className="grid min-h-screen place-items-center bg-slate-50 p-6">
    {!isLoaded ? <p role="status">Cargando acceso de evaluación…</p> : !isSignedIn
      ? <SignIn routing="hash" forceRedirectUrl="/evaluadores.html" />
      : error ? <div className="space-y-4"><p role="alert">{error}</p>
        <button type="button" onClick={() => void signOut()}>Volver al acceso</button></div>
      : <p role="status">Verificando cuenta de evaluación…</p>}
  </main>;
}

createRoot(document.getElementById('root')!).render(
  clave && api && clave !== import.meta.env.VITE_CLERK_PUBLISHABLE_KEY
    ? <ClerkProvider publishableKey={clave}><Evaluadores /></ClerkProvider>
    : <p role="alert">El acceso de evaluación requiere una configuración separada.</p>,
);
