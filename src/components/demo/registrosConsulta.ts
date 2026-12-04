export const usuariosFicticios = ([
      {id:'demo-admin',nombre:'Administrador (Ejemplo)',correo:'admin@ejemplo.invalid',rol:'Administrador',estado:'Activo',authUserId:'demo-admin',dni:null,origen_nombre:'manual',codigo_institucional:'ADM-DEMO-001'},
      {id:'demo-prof',nombre:'Profesora (Ejemplo)',correo:'',rol:'Profesora',estado:'Activo',authUserId:'demo-prof',dni:null,origen_nombre:'manual',codigo_institucional:'DOC-DEMO-001',nivel_asignado:'Inicial',aula_asignada:'3 años'},
      {id:'demo-aux',nombre:'Auxiliar (Ejemplo)',correo:'',rol:'Auxiliar',estado:'Activo',authUserId:'demo-aux',dni:null,origen_nombre:'manual',codigo_institucional:'AUX-DEMO-001',nivel_asignado:'Inicial'},
      {id:'demo-sec',nombre:'Secretaría (Ejemplo)',correo:'',rol:'Secretaria',estado:'Activo',authUserId:'demo-sec',dni:null,origen_nombre:'manual',codigo_institucional:'SEC-DEMO-001'}
    ] as const).map(usuario => ({ ...usuario, correo_pendiente: null }));

export const actividadesFicticias = [
      {id:'demo-a1',usuario:'Administrador (Ejemplo)',accion:'Creación',modulo:'Útiles escolares',descripcion:'Se registró un material de ejemplo.',fecha:'2026-10-17T10:30:00'},
      {id:'demo-a2',usuario:'Profesora (Ejemplo)',accion:'Modificación',modulo:'Listas de útiles',descripcion:'Se modificó la cantidad requerida de ejemplo.',fecha:'2026-10-16T09:15:00'},
      {id:'demo-a3',usuario:'Secretaría (Ejemplo)',accion:'Creación',modulo:'Estudiantes',descripcion:'Se registró un estudiante ficticio.',fecha:'2026-10-15T15:05:00'},
      {id:'demo-a4',usuario:'Administrador (Ejemplo)',accion:'Eliminación',modulo:'Útiles escolares',descripcion:'Se retiró un registro ficticio.',fecha:'2026-10-14T08:20:00'}
    ] as const;
