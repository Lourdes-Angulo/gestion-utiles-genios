import { useState } from 'react';
import type { PerfilDemo } from '../lib/accesosSistema';
import { puedeAbrir } from '../lib/permisosRoles';
import { VistasDemoProvider } from './demo/demoContext';
import Header from './Header';
import Sidebar from './Sidebar';
import ViewInicio from './ViewInicio';
import ViewEstudiantes from './ViewEstudiantes';
import ViewUtiles from './ViewUtiles';
import ViewListasUtiles from './ViewListasUtiles';
import ViewRecepcion from './ViewRecepcion';
import ViewControlStock from './ViewControlStock';
import ViewMovimientos from './ViewMovimientos';
import ViewPrediccion from './ViewPrediccion';
import ViewAlertas from './ViewAlertas';
import ViewReportes from './ViewReportes';
import ViewUsuarios from './ViewUsuarios';
import ViewAuditoria from './ViewAuditoria';
import ViewAniosEscolares from './ViewAniosEscolares';
import { actividadesFicticias, usuariosFicticios } from './demo/registrosConsulta';
import ViewMiPerfil from './demo/ViewMiPerfil';

export default function DemoJaime({ onLogout, perfil }: { onLogout: () => void; perfil: PerfilDemo }) {
  const [vista, setVista] = useState('inicio');
  const [visitadas, setVisitadas] = useState(['inicio']);
  const abrir = (id: string) => {
    setVisitadas(anteriores => anteriores.includes(id) ? anteriores : [...anteriores, id]);
    setVista(id);
  };
  const [estudiante, setEstudiante] = useState<string | null>(null);
  const [consultarEstudiantes, setConsultarEstudiantes] = useState(false);
  const navegar = (siguiente: string) => {
    setEstudiante(null);
    setConsultarEstudiantes(false);
    abrir(puedeAbrir('Administrador', siguiente) ? siguiente : 'inicio');
  };
  function renderVista(idVista: string) {
    switch (idVista) {
      case 'estudiantes': return <ViewEstudiantes onVerLista={id => { setEstudiante(id); abrir('recepcion'); }} />;
      case 'utiles': return <ViewUtiles />;
      case 'listas': return <ViewListasUtiles />;
      case 'recepcion': return <ViewRecepcion estudianteSeleccionadoId={estudiante} onLimpiarSeleccion={() => setEstudiante(null)} />;
      case 'control_stock': return <ViewControlStock />;
      case 'movimientos': return <ViewMovimientos />;
      case 'prediccion': return <ViewPrediccion />;
      case 'alertas': return <ViewAlertas />;
      case 'reportes': return <ViewReportes consultaEstudiantes={{
        abierta: consultarEstudiantes, alternar: () => setConsultarEstudiantes(abierta => !abierta),
      }} />;
      case 'usuarios': return <ViewUsuarios usuariosDemo={usuariosFicticios} />;
      case 'auditoria': return <ViewAuditoria actividadesDemo={actividadesFicticias} />;
      case 'mi_perfil': return <ViewMiPerfil perfil={perfil} />;
      case 'anios_escolares': return <ViewAniosEscolares />;
      default: return <ViewInicio setVistaActiva={navegar} />;
    }
  }

  return <VistasDemoProvider perfil={perfil}>
    <div className="flex h-screen w-screen overflow-hidden bg-slate-50 font-sans antialiased text-slate-800">
      <Sidebar vistaActiva={vista} setVistaActiva={navegar} onLogout={onLogout} rol="Administrador" />
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <Header vistaActiva={vista} setVistaActiva={navegar} evaluador={perfil} />
        <main className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
          {visitadas.map(id => <div key={id} hidden={vista !== id}
            style={{ display: vista !== id ? 'none' : undefined }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {renderVista(id)}
          </div>)}
        </main>
      </div>
    </div>
  </VistasDemoProvider>;
}
