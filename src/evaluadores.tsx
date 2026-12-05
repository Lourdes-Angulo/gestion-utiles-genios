import { ClerkProvider, SignIn, useAuth, useClerk } from '@clerk/react';
import { esES } from '@clerk/localizations';
import { lazy, Suspense, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
// La demostración se descarga recién después de iniciar sesión (software verde).
const DemoJaime = lazy(() => import('./components/DemoJaime'));
import { leerPerfilDemo, type PerfilDemo } from './lib/accesosSistema';
import logoColegio from './logo-colegio.webp';
import './index.css';
import './evaluadores.css';

const clave = import.meta.env.VITE_SIGUE_CLERK_EVALUADORES_KEY;
const api = import.meta.env.VITE_SIGUE_EVALUADORES_API;

const idiomaEvaluadores = {
  ...esES,
  formFieldLabel__username: 'Código de evaluador',
  formFieldLabel__password: 'Contraseña',
  formButtonPrimary: 'Iniciar sesión',
  signIn: {
    ...esES.signIn,
    start: {
      ...esES.signIn?.start,
      title: 'Acceso de evaluadores',
      subtitle: 'Ingresa con tu código institucional y contraseña.',
    },
  },
};

function AccesoEvaluadores() {
  return (
    <section className="acceso-evaluadores w-full max-w-[27.5rem] rounded-2xl border border-t-[3px] border-slate-200 border-t-emerald-600 bg-white shadow-[0_16px_48px_-24px_#0f172a55]">
      <div className="px-5 pb-4 pt-5 sm:px-8 sm:pt-6">
        <header className="mb-2 flex flex-col items-center gap-2 text-center">
          <img src={logoColegio} alt="Escudo del colegio" className="size-[4.5rem] object-contain sm:size-20" />
          <p className="text-xs font-bold tracking-wide text-emerald-800 sm:text-sm">
            I.E.P. GENIOS DEL MILLENNIUM
          </p>
        </header>
        <SignIn
          routing="hash"
          forceRedirectUrl="/evaluadores.html"
          withSignUp={false}
          appearance={{
            options: { elevation: 'flush', autoFocus: false },
            variables: {
              colorPrimary: '#047857',
              fontFamily: 'inherit',
              borderRadius: '0.75rem',
            },
            elements: {
              rootBox: 'acceso-evaluadores__panel',
              cardBox: 'acceso-evaluadores__panel',
              card: 'acceso-evaluadores__panel',
              main: 'acceso-evaluadores__panel',
              footer: 'acceso-evaluadores__panel acceso-evaluadores__pie',
              logoBox: 'hidden!',
              header: { gap: '0.25rem', textAlign: 'center', alignItems: 'center' },
              headerTitle: 'text-xl font-extrabold tracking-tight text-slate-900',
              headerSubtitle: 'text-sm leading-snug text-slate-600',
              form: { gap: '0.75rem' },
              formFieldLabel: 'text-sm font-semibold text-slate-700',
              formFieldInput: {
                minHeight: '2.75rem', fontSize: '1rem', border: '1px solid #cbd5e1',
                backgroundColor: '#f8fafc', color: '#0f172a',
                '&:focus': { borderColor: '#059669', boxShadow: '0 0 0 3px #d1fae5' },
              },
              formButtonPrimary: {
                width: '100%', minHeight: '2.75rem', fontWeight: 700,
                background: '#047857', color: '#fff', boxShadow: 'none',
                '&:hover': { background: '#065f46' },
              },
              socialButtons: 'hidden!',
              dividerRow: 'hidden!',
              footerAction: 'hidden!',
            },
          }}
        />
      </div>
    </section>
  );
}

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
      <Suspense fallback={<div className="flex h-screen items-center justify-center text-sm text-slate-500">Cargando...</div>}>
        <DemoJaime onLogout={() => void cerrar()} perfil={verificada.perfil} />
      </Suspense>
    </>;
  }
  return <main className="grid min-h-dvh place-items-center bg-[#f5f7f8] bg-[radial-gradient(ellipse_at_top,#e4f3eb,transparent_55%)] px-4 py-6 font-sans antialiased">
    {!isLoaded ? <p role="status">Cargando acceso de evaluación…</p> : !isSignedIn
      ? <AccesoEvaluadores />
      : error ? <div className="space-y-4"><p role="alert">{error}</p>
        <button type="button" onClick={() => void signOut()}>Volver al acceso</button></div>
      : <p role="status">Verificando cuenta de evaluación…</p>}
  </main>;
}

createRoot(document.getElementById('root')!).render(
  clave && api && clave !== import.meta.env.VITE_CLERK_PUBLISHABLE_KEY
    ? <ClerkProvider publishableKey={clave} localization={idiomaEvaluadores}><Evaluadores /></ClerkProvider>
    : <p role="alert">El acceso de evaluación requiere una configuración separada.</p>,
);
