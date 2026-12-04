import { ClerkProvider, SignIn, useAuth, useClerk } from '@clerk/react';
import { esES } from '@clerk/localizations';
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import DemoJaime from './components/DemoJaime';
import { leerPerfilDemo, type PerfilDemo } from './lib/accesosSistema';
import logoColegio from './logo-colegio.png';
import './index.css';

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
      subtitle: 'Ingresa con tu código y contraseña.',
    },
  },
};

function AccesoEvaluadores() {
  return (
    <section className="w-full max-w-md overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-xl">
      <div className="h-2 bg-emerald-600" aria-hidden="true" />
      <div className="px-5 pb-6 pt-7 sm:px-8 sm:pt-8">
        <img src={logoColegio} alt="Logotipo institucional" className="mx-auto mb-4 h-36 w-32 object-contain" />
        <p className="text-center text-xl font-black uppercase tracking-tight text-slate-800">
          I.E.P. Genios del Millennium
        </p>
        <SignIn
          routing="hash"
          forceRedirectUrl="/evaluadores.html"
          withSignUp={false}
          appearance={{
            variables: {
              colorPrimary: '#059669',
              fontFamily: 'inherit',
              borderRadius: '0.75rem',
            },
            elements: {
              rootBox: 'w-full',
              cardBox: 'w-full shadow-none',
              card: 'w-full bg-transparent px-0 pt-5 shadow-none',
              headerTitle: 'text-lg font-black text-slate-800',
              headerSubtitle: 'text-sm text-slate-600',
              formFieldLabel: 'text-sm font-bold text-slate-700',
              formFieldInput: 'min-h-12 border-slate-200 bg-slate-50',
              formButtonPrimary: 'min-h-12 bg-emerald-600 font-bold hover:bg-emerald-700',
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
      <DemoJaime onLogout={() => void cerrar()} perfil={verificada.perfil} />
    </>;
  }
  return <main className="grid min-h-dvh place-items-center bg-[#f0f4f8] p-4 font-sans antialiased">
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
