import assert from 'node:assert/strict';
import { falloLecturaInstitucional, requiereCambioInstitucional, verificarActorLecturas } from '../src/lib/lecturasInstitucionales.ts';
import { resolverPeriodo } from '../src/lib/consultaAnual.ts';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { alcanceMateriales, asociacionesMateriales, listasDelAlcance, materialesVisibles, type NivelMateriales } from '../src/lib/alcanceMateriales.ts';
import type { RolSIGUE } from '../src/lib/permisosRoles.ts';
import type { ListaUtil, UtilEscolar } from '../src/types.ts';
import type { Estudiante, Movimiento, Recepcion } from '../src/types.ts';
import { filasRecepcion, filtrosIniciales, filasCsvRecepciones, filasPdfEntregas, movimientosDelReporte, permiteRegistrarRecepcion, resumenEntregas } from '../src/lib/alcanceRecepciones.ts';
import type { Matricula } from '../src/lib/aniosEscolares.ts';
import { grados, sugerirPromocion, validarEvaluacion } from '../src/lib/aniosEscolares.ts';

const adminSub = '00000000-0000-4000-8000-000000000001';
const secretariaSub = '00000000-0000-4000-8000-000000000002';
const directoraSub = '00000000-0000-4000-8000-000000000003';

test('El año activo usa la asignación vigente si no existe una anual y Secretaría conserva acceso general', () => {
  const activo = { id: 'actual', anio: 2026, estado: 'Activo' } as const;
  const cerrado = { id: 'anterior', anio: 2025, estado: 'Cerrado' } as const;
  const periodo = resolverPeriodo([cerrado, activo], '');
  assert.equal(periodo?.anio, 2026);
  const listas: ListaUtil[] = [
    { id: 'a', anioEscolar: '2026', nivel: 'Inicial', grado: '3 años', items: [] },
    { id: 'b', anioEscolar: '2026', nivel: 'Inicial', grado: '4 años', items: [] },
    { id: 'c', anioEscolar: '2026', nivel: 'Primaria', grado: '2do Grado', items: [] },
    { id: 'd', anioEscolar: '2025', nivel: 'Inicial', grado: '3 años', items: [] },
  ];
  const perfil = { nivel_asignado: 'Inicial', aula_asignada: '3 años' };
  for (const [rol, ids] of [
    ['Secretaria', ['a', 'b', 'c']], ['Profesora', ['a']], ['Auxiliar', ['a', 'b']],
  ] as const) {
    const alcance = alcanceMateriales(rol, periodo, [], rol === 'Secretaria' ? undefined : perfil);
    assert.deepEqual(listasDelAlcance(listas, '2026', rol, alcance).map(l => l.id), ids);
  }
  assert.equal(alcanceMateriales('Auxiliar', cerrado, [], perfil).asignado, false);
});

test('Una sesión sin identidad validada o una lectura rechazada no se confunden con datos vacíos', () => {
  assert.equal(verificarActorLecturas('perfil-sec', 'perfil-sec', null), '');
  assert.match(verificarActorLecturas('perfil-sec', null, null), /no reconoce esta sesión/);
  assert.match(verificarActorLecturas('perfil-sec', 'otro-perfil', null), /no reconoce esta sesión/);
  const rechazo = { code: '42501', message: 'permission denied' };
  assert.match(verificarActorLecturas('perfil-sec', null, rechazo), /Identidad institucional.*42501/);
  assert.match(falloLecturaInstitucional('Listas', rechazo), /^Listas \[42501\]/);
  assert.equal(falloLecturaInstitucional('Listas', null), '');
  assert.equal(requiereCambioInstitucional(false), false);
  assert.equal(requiereCambioInstitucional(true), true);
  assert.throws(() => requiereCambioInstitucional(null), /no tiene configurado el estado de cambio/);
});
const migracionMateriales = '20261201_02_alcance_materiales.sql';

async function prepararBase(aplicarMateriales = true) {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role authenticator login noinherit; create role service_role bypassrls;
    create schema auth; create schema storage;
    create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;
    grant usage on schema auth to authenticated;
    grant execute on function auth.jwt() to authenticated;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text);
    alter table storage.objects enable row level security;
    create table public.usuarios(id text primary key,nombre text,rol text,estado text,"authUserId" uuid,clerk_user_id text,debe_cambiar_contrasena boolean,nivel_asignado text,aula_asignada text);
    create function public.sigue_usuario_autenticado_id() returns text
    language sql stable security definer set search_path='' as $$
      select u.id from public.usuarios u
      where auth.jwt()->>'sub' in (u."authUserId"::text,u.clerk_user_id)
    $$;
    create table public.estudiantes(id text primary key,codigo text,nombres text,apellidos text,nivel text,grado text,estado text,"apoderadoId" text,"apoderadoNombre" text);
    create table public.utiles(id text primary key,nombre text,"stockActual" integer,"stockMinimo" integer);
    create table public.listas_utiles(id text primary key,"anioEscolar" text,nivel text,grado text,items jsonb);
    create table public.recepciones(id text primary key,"estudianteId" text,"estudianteNombre" text,"apoderadoId" text,"apoderadoNombre" text,grado text,nivel text,"fechaRecepcion" text,items jsonb,estado text,observaciones text,"recibidoPor" text,"entregadoPor" text,"numeroEntregas" integer);
    create table public.movimientos(id text primary key default gen_random_uuid()::text,tipo text,"utilId" text,"utilNombre" text,cantidad integer,fecha text,responsable text,motivo text,"stockAnterior" integer,"stockResultante" integer);
    create table public.auditoria(id uuid primary key default gen_random_uuid());
    insert into public.usuarios values
      ('admin','Administrador','Administrador','Activo','${adminSub}',null,false,null,null),
      ('secretaria','Secretaria','Secretaria','Activo','${secretariaSub}',null,false,null,null),
      ('directora','Directora','Directora','Activo','${directoraSub}',null,false,null,null),
      ('docente','Profesora','Profesora','Activo',null,'user_docente',false,'Inicial','3 años'),
      ('auxiliar','Auxiliar','Auxiliar','Activo',null,'user_auxiliar',false,'Inicial','4 años');
    insert into public.estudiantes select 'e'||n,'EST-'||n,'Alumno '||n,'Prueba','Inicial','3 años','Activo','ap1','Apoderado' from generate_series(1,9) n;
    update public.estudiantes set nivel='Primaria',grado='6to Grado' where id='e5';
    insert into public.utiles values ('u1','Cuadernos',20,5);
    insert into public.listas_utiles values ('l1','2026','Inicial','3 años','[{"utilId":"u1","utilNombre":"Cuadernos","cantidadRequerida":3}]');
    grant usage on schema public to authenticated;
    grant select,insert,update,delete on all tables in schema public to authenticated;
  `);
  const migraciones = (await readdir(new URL('../supabase/migrations/', import.meta.url)))
    .filter(f => f.startsWith('20261113') || [
      '20261114_06_bloqueo_edicion_anual.sql',
      '20261129_01_alcance_recepcion_anual.sql',
      '20261201_01_regularizar_matriculas.sql',
    ].includes(f)).sort();
  for (const archivo of migraciones) await db.exec(await readFile(new URL(`../supabase/migrations/${archivo}`, import.meta.url), 'utf8'));
  // Políticas SELECT informadas de producción. Los auxiliares SQL se modelan
  // localmente con el alcance del perfil vigente descrito para esas políticas.
  await db.exec(`alter table public.utiles enable row level security;
    alter table public.listas_utiles enable row level security;
    alter table public.estudiantes enable row level security;
    create policy prueba_alta_estudiante on public.estudiantes for insert to authenticated
      with check (public.sigue_rol_anios() in ('Administrador','Secretaria'));
    create policy prueba_edicion_estudiante on public.estudiantes for update to authenticated
      using (public.sigue_rol_anios()='Administrador') with check (public.sigue_rol_anios()='Administrador');
    create function public.sigue_acceso_habilitado() returns boolean language sql stable as
      $$ select public.sigue_rol_anios() in ('Administrador','Secretaria','Profesora','Auxiliar') $$;
    create function public.puede_acceder_aula(text,text) returns boolean language sql stable security definer as
      $$ select exists (select 1 from public.usuarios u where u.id=public.sigue_actor_anios() and (
        u.rol in ('Administrador','Secretaria') or
        (u.nivel_asignado=$1 and (u.rol='Auxiliar' or (u.rol='Profesora' and u.aula_asignada=$2)))
      )) $$;
    create policy sigue_lectura_por_rol on public.utiles for select to authenticated
      using (public.sigue_acceso_habilitado());
    create policy sigue_lectura_por_asignacion on public.listas_utiles for select to authenticated
      using (public.puede_acceder_aula(nivel,grado));
    create policy sigue_lectura_por_asignacion on public.estudiantes for select to authenticated
      using (public.puede_acceder_aula(nivel,grado));
    create policy prueba_restriccion_util on public.utiles as restrictive for select to authenticated
      using (id <> 'restringido');
    create policy prueba_restriccion_lista on public.listas_utiles as restrictive for select to authenticated
      using (id <> 'lista-restringida');
    create policy prueba_administracion_lista on public.listas_utiles for update to authenticated
    using (public.sigue_rol_anios()='Administrador') with check (public.sigue_rol_anios()='Administrador');
    create policy prueba_administracion_util on public.utiles for update to authenticated
    using (public.sigue_rol_anios()='Administrador') with check (public.sigue_rol_anios()='Administrador');
    create policy prueba_administracion_recepcion on public.recepciones for update to authenticated
    using (public.sigue_rol_anios()='Administrador') with check (public.sigue_rol_anios()='Administrador')`);
  if (aplicarMateriales) {
    await aplicarMigracionMateriales(db);
    await aplicarLecturaRecepciones(db);
  }
  return db;
}

async function aplicarMigracionMateriales(db: PGlite) {
  await db.exec(await readFile(new URL(`../supabase/migrations/${migracionMateriales}`, import.meta.url), 'utf8'));
}
async function aplicarLecturaRecepciones(db: PGlite) {
  await db.exec(await readFile(new URL('../supabase/migrations/20261202_01_lectura_recepciones_por_matricula.sql', import.meta.url), 'utf8'));
}

async function identidad(db: PGlite, sub: string) {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub, role: 'authenticated' })]);
  await db.exec('set role authenticated');
}

async function operar(db: PGlite, accion: string, datos: Record<string, unknown>, operacionId = crypto.randomUUID()) {
  const resultado = await db.query<{ resultado: { id?: string; repetida?: boolean } }>('select public.sigue_operar_anio($1,$2::jsonb) as resultado', [accion, JSON.stringify({ ...datos, operacion_id: operacionId })]);
  return resultado.rows[0].resultado;
}

async function escalar(db: PGlite, sql: string) {
  const resultado = await db.query<Record<string, unknown>>(sql);
  return Object.values(resultado.rows[0])[0];
}

test('Eliminar un útil exige Administrador, RLS, stock cero y ausencia de vínculos', async t => {
  const db = await prepararBase();
  t.after(() => db.close());
  await db.exec(`
    alter table public.utiles enable row level security;
    create policy prueba_lectura_util on public.utiles for select to authenticated
      using (public.sigue_actor_anios() is not null);
    create policy sigue_eliminar_admin on public.utiles for delete to authenticated
      using (public.sigue_rol_anios()='Administrador' and id <> 'sin-permiso');
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt()->>'sub')::uuid $$;
    alter table public.auditoria add column usuario_auth_id uuid, add column accion text,
      add column tabla_afectada text, add column registro_id text, add column fecha_hora timestamptz,
      add column campos_modificados text[], add column detalle jsonb;
    create table public.alertas(id text primary key, "utilId" text);
    insert into public.utiles(id,nombre,"stockActual","stockMinimo") values
      ('libre','Lapicero ficticio',0,0), ('sin-permiso','Oculto para DELETE',0,0),
      ('lista','Lista',0,0), ('recepcion','Recepción',0,0), ('movimiento','Movimiento',0,0), ('alerta','Alerta',0,0);
    insert into public.alertas values ('a1','alerta');
  `);
  await identidad(db, adminSub);
  const anio = (await operar(db,'crear',{ anio:2026,fecha_inicio:'2026-03-01',fecha_fin:'2026-12-20' })).id!;
  await operar(db,'matricular',{ anio_id:anio,estudiante_id:'e1',nivel:'Inicial',grado:'3 años' });
  await operar(db,'activar',{ anio_id:anio,confirmado:true });
  await db.exec('reset role');
  await db.exec(`
    insert into public.listas_utiles values ('l2','2026','Inicial','4 años','[{"utilId":"lista"}]');
    insert into public.recepciones(id,"estudianteId",items) values ('r1','e1','[{"utilId":"recepcion"}]');
    insert into public.movimientos(id,"utilId") values ('m1','movimiento');
  `);
  for (const archivo of ['20261011_funcion_auditoria.sql','20261202_02_eliminar_util_sin_dependencias.sql']) {
    await db.exec(await readFile(new URL(`../supabase/migrations/${archivo}`, import.meta.url), 'utf8'));
  }
  await db.exec(`create trigger prueba_auditoria_delete after delete on public.utiles
    for each row execute function public.registrar_auditoria()`);
  const borrar = (id: string) => db.query<{ id: string }>('select public.sigue_eliminar_util($1) as id', [id]);
  for (const sujeto of [directoraSub, secretariaSub, 'user_docente', 'user_auxiliar']) {
    await identidad(db, sujeto);
    await assert.rejects(borrar('libre'), /Administrador activo/);
  }
  await identidad(db, adminSub);
  for (const [id, error] of [
    ['u1', /stock actual igual a cero/], ['lista', /lista escolar/],
    ['recepcion', /asociado a una recepción/], ['movimiento', /movimientos de inventario/],
    ['alerta', /alertas registradas/], ['sin-permiso', /No se eliminó el útil/],
  ] as const) await assert.rejects(borrar(id), error);
  await assert.rejects(db.exec("delete from public.utiles where id='lista'"), /lista escolar/);
  assert.equal((await borrar('libre')).rows[0].id, 'libre');
  await assert.rejects(borrar('libre'), /No se eliminó el útil/);
  assert.equal(await escalar(db, "select count(*)::int from public.utiles where id='libre'"), 0);
  assert.equal(await escalar(db, `select count(*)::int from public.auditoria
    where registro_id='libre' and accion='DELETE' and usuario_auth_id='${adminSub}'`), 1);
});

test('La papelera del catálogo original pide confirmación y solo está disponible para Administrador', async () => {
  const archivo = await readFile(new URL('../src/components/ViewUtiles.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(archivo, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const require = createRequire(import.meta.url);
  const eliminados: string[] = [];
  const confirmaciones: string[] = [];
  let aceptar = false;
  const app = {
    rolSesion: 'Administrador', idSesion: 'admin',
    usuarioActivo: { id: 'admin' }, listas: [], asignacionesMateriales: [],
    utiles: [{ id: 'u1', nombre: 'Lapicero ficticio', stockActual: 0, stockMinimo: 0, categoria: 'Escritura',
      codigo: 'U1', ubicación: 'A1', unidadMedida: 'Unidad' }],
    eliminarUtil: async (id: string) => { eliminados.push(id); },
  };
  const dependencias: Record<string, unknown> = {
    react: { useState: (initial: unknown) => [initial, () => {}] },
    '../lib/useSupabaseClerk': { useSupabaseClerk: () => ({}) },
    '../lib/supabaseClient': { supabase: {} },
    '../context/AppContext': { useApp: () => app },
    '../context/ConsultaAnualContext': { useConsultaAnual: () => ({ seleccionado: null }) },
    '../lib/alcanceMateriales': { alcanceMateriales, asociacionesMateriales, listasDelAlcance, materialesVisibles },
    './SelectorUnidadMedida': { default: () => null },
  };
  const exports = { default: () => undefined as unknown };
  new Function('exports', 'require', 'window', outputText)(exports,
    (id: string) => id in dependencias ? dependencias[id] : require(id),
    { confirm: (mensaje: string) => { confirmaciones.push(mensaje); return aceptar; } });
  function botonEliminar(nodo: unknown): (() => void) | undefined {
    if (Array.isArray(nodo)) return nodo.map(botonEliminar).find(Boolean);
    if (!nodo || typeof nodo !== 'object' || !('props' in nodo)) return undefined;
    const props = nodo.props as { 'aria-label'?: string; onClick?: () => void; children?: unknown };
    return props['aria-label'] === 'Eliminar Lapicero ficticio' ? props.onClick : botonEliminar(props.children);
  }
  const boton = botonEliminar(exports.default());
  assert.ok(boton);
  boton();
  assert.match(confirmaciones[0], /Lapicero ficticio/);
  assert.deepEqual(eliminados, []);
  aceptar = true;
  boton();
  assert.deepEqual(eliminados, ['u1']);
  app.rolSesion = 'Secretaria';
  assert.equal(botonEliminar(exports.default()), undefined);
});

test('La RPC usa el tipo de la columna de útiles y admite una clave UUID', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(
    "create role anon; create role authenticated; " +
    "create function public.sigue_rol_anios() returns text language sql stable as $$ select 'Administrador'::text $$; " +
    "create table public.utiles(id uuid primary key, \"stockActual\" integer); " +
    "create table public.listas_utiles(items jsonb); create table public.recepciones(items jsonb); " +
    "create table public.movimientos(\"utilId\" text); " +
    "create table public.evaluaciones_stock(util_id uuid); " +
    "create table public.detalle_cierre_stock(util_id uuid); " +
    "create table public.bajas_inventario(util_id uuid); " +
    "insert into public.utiles values ('00000000-0000-4000-8000-000000000099',0);"
  );
  await db.exec(await readFile(new URL('../supabase/migrations/20261202_02_eliminar_util_sin_dependencias.sql', import.meta.url), 'utf8'));
  await assert.rejects(db.query("select public.sigue_eliminar_util('no-es-uuid')"), /Identificador de útil inválido/);
  assert.equal(await escalar(db, "select public.sigue_eliminar_util('00000000-0000-4000-8000-000000000099')"),
    '00000000-0000-4000-8000-000000000099');
});

test('Sugerencias individuales de todos los grados y evaluación física', () => {
  for (let i = 0; i < grados.length - 1; i++) assert.equal(sugerirPromocion(i < 3 ? 'Inicial' : 'Primaria', grados[i])?.grado, grados[i + 1]);
  assert.equal(sugerirPromocion('Primaria','6to Grado')?.egresa, true);
  assert.equal(sugerirPromocion('Inicial','Desconocido'), null);
  assert.equal(sugerirPromocion('Primaria','3 años'), null);
  assert.equal(validarEvaluacion(20,[15,3,0,2,0]), true);
  for (const cantidades of [[15,3,0,3,0],[-1,21,0,0,0],[1.5,18.5,0,0,0],[20,0,0,0]]) assert.equal(validarEvaluacion(20,cantidades), false);
});

test('Recepción mantiene los permisos de escritura del perfil vigente', () => {
  const perfil = { nivel_asignado: 'Inicial', aula_asignada: '3 años' };
  assert.equal(permiteRegistrarRecepcion('Auxiliar', perfil, 'Inicial', '5 años'), true);
  assert.equal(permiteRegistrarRecepcion('Auxiliar', perfil, 'Primaria', '2do Grado'), false);
  assert.equal(permiteRegistrarRecepcion('Profesora', perfil, 'Inicial', '3 años'), true);
  assert.equal(permiteRegistrarRecepcion('Profesora', perfil, 'Inicial', '4 años'), false);
  assert.equal(permiteRegistrarRecepcion('Profesora', undefined, 'Inicial', '3 años'), false);
  assert.equal(permiteRegistrarRecepcion('Secretaria', undefined, 'Primaria', '2do Grado'), true);
});

test('Los filtros de recepción conservan la matrícula histórica y comparten conteos y datos de exportación', () => {
  const periodo = { id: '2026', anio: 2026, estado: 'Cerrado' } as const;
  const matriculas: Matricula[] = [
    { id: 'mi3', anio_id: '2026', estudiante_id: 'a', nivel: 'Inicial', grado: '3 años' },
    { id: 'mi4', anio_id: '2026', estudiante_id: 'b', nivel: 'Inicial', grado: '4 años' },
    { id: 'mp2', anio_id: '2026', estudiante_id: 'c', nivel: 'Primaria', grado: '2do Grado' },
    { id: 'otra', anio_id: '2027', estudiante_id: 'a', nivel: 'Primaria', grado: '6to Grado' },
  ];
  const fichas = [{ id: 'a', nombres: 'Ana', apellidos: 'Díaz', nivel: 'Primaria', grado: '6to Grado', estado: 'Inactivo' }] as Estudiante[];
  const listas = matriculas.slice(0, 3).map(m => ({
    id: m.id, anioEscolar: '2026', nivel: m.nivel, grado: m.grado,
    items: [{ utilId: 'compartido', utilNombre: 'Papel', cantidadRequerida: 5 }],
  }));
  const recepciones = [
    { id: 'r1', matricula_id: 'mi3', anio_id: '2026', estudianteId: 'a', estudianteNombre: 'Ana Díaz', grado: '6to Grado',
      estado: 'Incompleto', items: [{ utilId: 'compartido', utilNombre: 'Papel', cantidadEsperada: 2, cantidadEntregada: 1 }] },
    { id: 'r2', matricula_id: 'otra', anio_id: '2027', estudianteId: 'a', estado: 'Completo', items: [] },
  ] as Recepcion[];
  function consultar(rol: RolSIGUE, nivel: NivelMateriales, grado: string, filtros = filtrosIniciales) {
    const alcance = alcanceMateriales(rol, periodo, [{ anio_id: periodo.id, nivel, grado }], {
      nivel_asignado: 'Primaria', aula_asignada: '6to Grado',
    });
    return filasRecepcion(periodo.id, rol, alcance, filtros, matriculas, recepciones, fichas, listas);
  }
  for (const rol of ['Administrador', 'Directora', 'Secretaria'] as const) {
    assert.deepEqual(resumenEntregas(consultar(rol, 'Inicial', '3 años')), { Completo: 0, Incompleto: 1, Pendiente: 2, 'Sin lista': 0 });
    const pendientes = consultar(rol, 'Inicial', '3 años', { nivel: 'Inicial', grado: '4 años', estado: 'Pendiente' });
    assert.deepEqual(pendientes.map(f => f.id), ['mi4']);
    assert.equal(pendientes[0].recepcion, undefined);
  }
  const profesora = consultar('Profesora', 'Inicial', '3 años');
  assert.deepEqual(filasCsvRecepciones(profesora, 2026), [['2026', 'Ana Díaz', 'Inicial', '3 años', 'Incompleto']]);
  assert.deepEqual(filasPdfEntregas(profesora), [['Ana Díaz', 'No registrado', 'Inicial', '3 años', 'Sin entrega', 'Incompleto']]);
  assert.equal(profesora[0].utiles[0].faltan, 1);
  assert.deepEqual(consultar('Auxiliar', 'Inicial', '3 años').map(f => f.id), ['mi3', 'mi4']);
  assert.deepEqual(consultar('Auxiliar', 'Primaria', '2do Grado').map(f => f.id), ['mp2']);
  const movimientos = [
    { id: 'm1', anio_id: '2026', tipo: 'Entrada', motivo: 'Recepción de útiles · matrícula mi3' },
    { id: 'm2', anio_id: '2026', tipo: 'Entrada', motivo: 'Recepción de útiles · matrícula mp2' },
    { id: 'm3', anio_id: '2026', tipo: 'Salida', motivo: 'Inventario institucional' },
    { id: 'm4', anio_id: '2027', tipo: 'Entrada', motivo: 'Recepción de útiles · matrícula mi3' },
  ] as Movimiento[];
  assert.deepEqual(movimientosDelReporte(movimientos, '2026', profesora, false).map(m => m.id), ['m1']);
  assert.deepEqual(movimientosDelReporte(movimientos, '2026', profesora, true).map(m => m.id), ['m1', 'm2', 'm3']);
});

test('Catálogo y listas filtran por rol, nivel y año sin duplicar materiales compartidos', () => {
  const activo = { id: 'actual', anio: 2026, estado: 'Activo' } as const;
  const cerrado = { id: 'anterior', anio: 2025, estado: 'Cerrado' } as const;
  const inicial = { nivel_asignado: 'Inicial', aula_asignada: '3 años' };
  const primaria = { nivel_asignado: 'Primaria', aula_asignada: '2do Grado' };
  const listas: ListaUtil[] = [];
  function agregar(anio: number, nivel: NivelMateriales, grado: string, ...ids: string[]) {
    listas.push({ id: `l${listas.length}`, nivel, grado, anioEscolar: String(anio),
      items: ids.map(utilId => ({ utilId, utilNombre: utilId, cantidadRequerida: 1 })) });
  }
  agregar(2026, 'Inicial', '3 años', 'compartido', 'i3');
  agregar(2026, 'Inicial', '4 años', 'i4');
  agregar(2026, 'Inicial', '5 años', 'compartido', 'i5');
  agregar(2026, 'Primaria', '2do Grado', 'compartido', 'p2');
  agregar(2026, 'Primaria', '6to Grado', 'p6');
  agregar(2025, 'Inicial', '4 años', 'histórico');
  const catalogo = ['compartido','i3','i4','i5','p2','p6','histórico','sin lista']
    .map(id => ({ id }) as UtilEscolar);
  function productos(rol: RolSIGUE, filtro: NivelMateriales | '' = '', periodo = activo as typeof activo | typeof cerrado,
    perfil = inicial, asignaciones: Parameters<typeof alcanceMateriales>[2] = []) {
    const alcance = alcanceMateriales(rol, periodo, asignaciones, perfil);
    const asociaciones = asociacionesMateriales(listasDelAlcance(listas, String(periodo.anio), rol, alcance, filtro));
    return materialesVisibles(catalogo, asociaciones, alcance.global && !filtro).map(u => u.id);
  }
  for (const rol of ['Administrador','Directora','Secretaria'] as const) {
    assert.deepEqual(productos(rol), catalogo.map(u => u.id));
    assert.deepEqual(productos(rol, 'Inicial'), ['compartido','i3','i4','i5']);
    assert.deepEqual(productos(rol, 'Primaria'), ['compartido','p2','p6']);
    assert.deepEqual(productos(rol, 'Inicial', cerrado), ['histórico']);
  }
  assert.deepEqual(productos('Profesora'), ['compartido','i3']);
  assert.deepEqual(productos('Profesora', '', activo, primaria), ['compartido','p2']);
  assert.deepEqual(productos('Auxiliar'), ['compartido','i3','i4','i5']);
  assert.deepEqual(productos('Auxiliar', '', activo, primaria), ['compartido','p2','p6']);
  assert.deepEqual(productos('Profesora', '', activo, inicial, [{ anio_id: activo.id, nivel: 'Primaria', grado: '2do Grado' }]), ['compartido','p2']);
  assert.deepEqual(productos('Profesora', '', cerrado), []);
  assert.deepEqual(productos('Auxiliar', '', cerrado), []);
  assert.deepEqual(productos('Profesora', '', cerrado, primaria, [{ anio_id: cerrado.id, nivel: 'Inicial', grado: '4 años' }]), ['histórico']);
});

test('PostgreSQL restringe la lectura directa y la vinculación de materiales por alcance', async t => {
  const db = await prepararBase(false);
  t.after(() => db.close());
  // Políticas de escritura de la base de prueba. La migración sólo agrega alcance de lectura.
  await db.exec(`
    create policy prueba_alta on public.utiles for insert to authenticated with check (public.sigue_rol_anios()='Profesora');
    create policy prueba_lista on public.listas_utiles for insert to authenticated with check (public.sigue_rol_anios()='Profesora');
    create policy prueba_edicion on public.listas_utiles for update to authenticated
      using (public.sigue_rol_anios()='Profesora') with check (public.sigue_rol_anios()='Profesora');
    insert into public.utiles(id,nombre,"stockActual","stockMinimo") values
      ('i4','Papel',0,0),('p2','Regla',0,0),('hist','Histórico',0,0),('libre','Sin lista',0,0);
    insert into public.listas_utiles values
      ('i4','2026','Inicial','4 años','[{"utilId":"i4"},{"utilId":"u1"}]'),
      ('p2','2026','Primaria','2do Grado','[{"utilId":"p2"},{"utilId":"u1"}]'),
      ('hist','2025','Inicial','5 años','[{"utilId":"hist"}]');
  `);
  await identidad(db, adminSub);
  const activo = (await operar(db, 'crear', { anio: 2026, fecha_inicio: '2026-03-01', fecha_fin: '2026-12-20' })).id!;
  await operar(db, 'activar', { anio_id: activo, confirmado: true });
  const anterior = (await operar(db, 'crear', { anio: 2025, fecha_inicio: '2025-03-01', fecha_fin: '2025-12-20' })).id!;
  await operar(db, 'asignar_personal', { anio_id: anterior, usuario_id: 'docente', nivel: 'Inicial', grado: '5 años' });
  await operar(db, 'asignar_personal', { anio_id: anterior, usuario_id: 'auxiliar', nivel: 'Primaria', grado: '2do Grado' });
  await db.exec('reset role');
  await db.exec("update public.anios_escolares set estado='Cerrado', cerrado_en=now(), cerrado_por='admin' where anio=2025");
  await identidad(db, 'user_docente');
  assert.equal(await escalar(db, "select count(*)::int from public.listas_utiles where id='hist'"), 0);
  assert.equal(await escalar(db, 'select count(*)::int from public.asignaciones_personal_anuales'), 0);
  await db.exec('reset role');
  await aplicarMigracionMateriales(db);
  const productos = () => escalar(db, 'select array_agg(id order by id) from public.utiles');
  const listas = () => escalar(db, 'select array_agg(id order by id) from public.listas_utiles');
  for (const sujeto of [adminSub, directoraSub, secretariaSub]) {
    await identidad(db, sujeto);
    assert.deepEqual(await productos(), ['hist','i4','libre','p2','u1']);
    assert.deepEqual(await listas(), ['hist','i4','l1','p2']);
  }
  await identidad(db, 'user_docente');
  assert.deepEqual(await productos(), ['hist','u1']);
  assert.deepEqual(await listas(), ['hist','l1']);
  assert.equal(await escalar(db, "select public.sigue_puede_leer_util_materiales('hist', null)"), false);
  assert.equal(await escalar(db, "select public.sigue_puede_leer_util_materiales('hist', '2026')"), false);
  assert.equal(await escalar(db, "select public.sigue_puede_leer_util_materiales('hist', '2025')"), true);
  assert.equal(await escalar(db, "select public.sigue_puede_leer_util_materiales('u1', '2026')"), true);
  assert.equal(await escalar(db, 'select count(*)::int from public.asignaciones_personal_anuales'), 1);
  assert.equal(await escalar(db, "select count(*)::int from public.asignaciones_personal_anuales where usuario_id='auxiliar'"), 0);
  await assert.rejects(db.exec("update public.listas_utiles set items='[]' where id='hist'"), /cerrado/);
  await assert.rejects(db.exec(`update public.listas_utiles set items='[{"utilId":"p2"}]' where id='l1'`), /fuera de su asignación/);
  await db.exec(`insert into public.utiles(id,nombre,"stockActual","stockMinimo",alta_docente_por)
    values ('nuevo','Material nuevo',0,0,'auxiliar')`);
  assert.equal(await escalar(db, "select alta_docente_por from public.utiles where id='nuevo'"), 'docente');
  await assert.rejects(db.exec(`insert into public.listas_utiles values
    ('fuera','2026','Primaria','1er Grado','[{"utilId":"nuevo"}]')`), /fuera de su asignación/);
  await db.exec(`update public.listas_utiles set items='[{"utilId":"u1"},{"utilId":"nuevo"}]' where id='l1'`);
  await identidad(db, 'user_auxiliar');
  assert.equal(await escalar(db, "select usuario_id from public.asignaciones_personal_anuales"), 'auxiliar');
  assert.deepEqual(await productos(), ['i4','nuevo','u1']);
  assert.deepEqual(await listas(), ['i4','l1']);
  await db.exec('reset role');
  await db.query("insert into public.asignaciones_personal_anuales(anio_id,usuario_id,nivel,grado,responsable) values($1,'auxiliar','Primaria','2do Grado','admin')", [activo]);
  await identidad(db, 'user_auxiliar');
  assert.deepEqual(await productos(), ['p2','u1']);
  assert.deepEqual(await listas(), ['p2']);
});

test('La migración conserva políticas previas y aborta si falta una política base', async t => {
  const db = await prepararBase(false);
  t.after(() => db.close());
  await db.exec('drop policy sigue_lectura_por_rol on public.utiles');
  await assert.rejects(aplicarMigracionMateriales(db), /política base de lectura con RLS en public.utiles/);
  await db.exec('rollback');
  assert.equal(await escalar(db, "select to_regprocedure('public.sigue_puede_leer_catalogo_materiales(text)')"), null);
});

test('El diagnóstico de publicación es de solo lectura y distingue las dos etapas', async t => {
  const db = await prepararBase(false);
  t.after(() => db.close());
  await db.exec(await readFile(new URL('./fixtures/autorizacionStockRecepcion.sql', import.meta.url), 'utf8'));
  const sql = await readFile(new URL('../supabase/validacion_publicacion_filtros.sql', import.meta.url), 'utf8');
  async function comprobar() {
    const resultados = await db.exec(sql);
    const filas = resultados.flatMap(r => r.rows) as { objeto: string; detalle: Record<string, unknown> }[];
    return new Map(filas.map(f => [f.objeto, f.detalle] as const));
  }
  const antes = await comprobar();
  assert.equal(antes.get('momento')?.solo_lectura, 'on');
  assert.equal(antes.get('sigue_privado.autorizacion_stock_recepcion')?.existe, true);
  assert.match(String(antes.get('public.listas_utiles.sigue_lectura_por_asignacion')?.restaurar_using), /ALTER POLICY/);
  await aplicarMigracionMateriales(db);
  const materiales = await comprobar();
  assert.ok(materiales.has('public.utiles.alcance_utiles_materiales'));
  assert.ok(!materiales.has('public.recepciones.sigue_limitar_recepcion_por_matricula'));
  await aplicarLecturaRecepciones(db);
  const recepciones = await comprobar();
  assert.ok(recepciones.has('public.recepciones.sigue_limitar_recepcion_por_matricula'));
  for (const objeto of ['filas_y_stock', 'public.utiles.proteger_stock_utiles']) {
    assert.ok(antes.has(objeto));
    assert.deepEqual(materiales.get(objeto), antes.get(objeto));
    assert.deepEqual(recepciones.get(objeto), antes.get(objeto));
  }
  const rpc = [...antes.keys()].find(k => k.startsWith('public / sigue_guardar_recepcion_anual('));
  assert.ok(rpc);
  assert.deepEqual(recepciones.get(rpc), antes.get(rpc));
});

test('La reversión restaura políticas y conserva datos, RPC de recepción y Eliminar', async t => {
  const db = await prepararBase(false);
  t.after(() => db.close());
  const ruta = (archivo: string) => new URL(`../supabase/${archivo}`, import.meta.url);
  const reversion = await readFile(ruta('reversion_publicacion_filtros.sql'), 'utf8');
  const volver = (etapa: 'ambas' | 'recepciones' | 'materiales') =>
    db.exec(reversion.replace("= 'ambas';", `= '${etapa}';`));
  await db.exec(`alter table public.recepciones enable row level security;
    create policy sigue_lectura_por_asignacion on public.recepciones for select to authenticated
      using (public.puede_acceder_aula(nivel,grado));`);
  const ddlProduccion = process.env.SIGUE_DDL_REVERSION_PRUEBA;
  if (ddlProduccion) {
    await db.exec(await readFile(ddlProduccion, 'utf8'));
  } else {
    // En CI se usa el modelo local. Durante la validación se puede cargar
    // el DDL exportado, sin depender del CSV ni conectarse a producción.
    const originales = reversion.match(/ALTER POLICY [\s\S]*?;/g);
    assert.equal(originales?.length, 4);
    await db.exec(originales!.join('\n'));
    await db.exec(await readFile(new URL('./fixtures/autorizacionStockRecepcion.sql', import.meta.url), 'utf8'));
    await db.exec(await readFile(ruta('migrations/20261202_02_eliminar_util_sin_dependencias.sql'), 'utf8'));
  }
  await identidad(db, adminSub);
  const anio = (await operar(db, 'crear', { anio: 2026, fecha_inicio: '2026-03-01', fecha_fin: '2026-12-20' })).id!;
  await operar(db, 'matricular', { anio_id: anio, estudiante_id: 'e1', nivel: 'Inicial', grado: '3 años' });
  await operar(db, 'activar', { anio_id: anio, confirmado: true });
  await db.query(`select public.sigue_guardar_recepcion_anual('e1','{"u1":1}'::jsonb)`);
  await db.exec('reset role');
  const politicas = () => escalar(db, `select jsonb_agg(to_jsonb(p) order by tablename, policyname)
    from pg_policies p where schemaname='public'`);
  const funcionesProtegidas = () => escalar(db, `select jsonb_agg(jsonb_build_array(pg_get_functiondef(p.oid),p.proacl) order by p.proname)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
      and p.proname in ('sigue_guardar_recepcion_anual','proteger_stock_utiles','sigue_eliminar_util','sigue_validar_eliminacion_util')`);
  const triggers = () => escalar(db, `select jsonb_agg(jsonb_build_array(pg_get_triggerdef(t.oid), t.tgenabled) order by t.tgrelid, t.tgname)
    from pg_trigger t where not t.tgisinternal`);
  const fichas = () => escalar(db, `select jsonb_build_array(
    (select jsonb_agg(to_jsonb(e) order by id) from public.estudiantes e),
    (select jsonb_agg(to_jsonb(m) order by id) from public.matriculas m),
    (select jsonb_agg(to_jsonb(r) order by id) from public.recepciones r),
    (select jsonb_agg(to_jsonb(m) order by id) from public.movimientos m),
    (select jsonb_object_agg(id,"stockActual") from public.utiles))`);
  const base = [await politicas(), await funcionesProtegidas(), await triggers(), await fichas()];
  await aplicarMigracionMateriales(db);
  const politicasMateriales = await politicas();
  await aplicarLecturaRecepciones(db);
  await assert.rejects(volver('materiales'), /Revierta primero/);
  await db.exec('rollback');
  await db.exec(`alter table public.utiles disable trigger sigue_registrar_alta_docente;
    update public.utiles set alta_docente_por='docente' where id='u1';
    alter table public.utiles enable trigger sigue_registrar_alta_docente;`);
  await volver('recepciones');
  assert.deepEqual(await politicas(), politicasMateriales);
  await volver('materiales');
  assert.deepEqual([await politicas(), await funcionesProtegidas(), await triggers(), await fichas()], base);
  assert.equal(await escalar(db, "select alta_docente_por from public.utiles where id='u1'"), 'docente');
  assert.equal(await escalar(db, "select to_regprocedure('public.sigue_nombres_matriculas(uuid)')"), null);
  assert.equal(await escalar(db, "select to_regprocedure('public.sigue_puede_leer_catalogo_materiales(text)')"), null);
  const verificacion = await readFile(ruta('verificar_acceso_publicacion_filtros.sql'), 'utf8');
  const sinSesion = (await db.exec(verificacion)).flatMap(r => r.rows) as { fuente: string | null }[];
  assert.deepEqual(sinSesion.map(r => r.fuente), [null]);
  await identidad(db, 'user_auxiliar');
  const conSesion = (await db.exec(verificacion)).flatMap(r => r.rows) as { fuente: string; grado: string }[];
  assert.ok(conSesion.some(r => r.fuente === 'recepciones' && r.grado === '3 años'));
  await db.exec('reset role');
  await aplicarMigracionMateriales(db);
  await aplicarLecturaRecepciones(db);
  await volver('ambas');
  assert.deepEqual([await politicas(), await funcionesProtegidas(), await triggers(), await fichas()], base);
});

test('Una Profesora crea la primera lista y la edita sin cambiar stock ni ampliar acceso', async t => {
  const db = await prepararBase();
  t.after(() => db.close());
  await db.exec(`
    create policy prueba_alta_docente on public.utiles for insert to authenticated with check (public.sigue_rol_anios()='Profesora');
    create policy prueba_creacion_docente on public.listas_utiles for insert to authenticated with check (public.sigue_rol_anios()='Profesora');
    create policy prueba_edicion_docente on public.listas_utiles for update to authenticated
      using (public.sigue_rol_anios()='Profesora') with check (public.sigue_rol_anios()='Profesora');
    insert into public.utiles values ('p2','Regla',0,0), ('solo-lista-restringida','Oculto',0,0), ('restringido','Oculto',0,0);
    insert into public.listas_utiles values
      ('lista-restringida','2026','Inicial','4 años','[{"utilId":"solo-lista-restringida"}]'),
      ('p2','2026','Primaria','2do Grado','[{"utilId":"p2"}]');
  `);
  await identidad(db, adminSub);
  const anio = (await operar(db, 'crear', { anio: 2026, fecha_inicio: '2026-03-01', fecha_fin: '2026-12-20' })).id!;
  await operar(db, 'activar', { anio_id: anio, confirmado: true });
  await db.exec('reset role');
  await db.exec("update public.usuarios set aula_asignada='5 años' where id='docente'");
  await identidad(db, 'user_auxiliar');
  assert.equal(await escalar(db, "select count(*)::int from public.utiles where id='solo-lista-restringida'"), 0);
  await identidad(db, directoraSub);
  assert.equal(await escalar(db, "select count(*)::int from public.utiles where id='restringido'"), 0);

  await identidad(db, 'user_docente');
  await db.exec(`insert into public.utiles(id,nombre,"stockActual","stockMinimo",alta_docente_nivel,alta_docente_grado)
    values ('nuevo','Útil nuevo',0,0,'Primaria','2do Grado')`);
  assert.equal(await escalar(db, "select alta_docente_grado from public.utiles where id='nuevo'"), '5 años');
  await assert.rejects(db.exec(`insert into public.listas_utiles values ('i5','2026','Inicial','5 años','[{"utilId":"p2"}]')`), /materiales fuera/);
  await assert.rejects(db.exec(`insert into public.listas_utiles values ('i5','2026','Inicial','5 años',null)`), /deben ser un arreglo/);
  assert.equal(await escalar(db, `insert into public.listas_utiles values
    ('i5','2026','Inicial','5 años','[{"utilId":"nuevo","cantidadRequerida":1}]') returning id`), 'i5');
  assert.equal(await escalar(db, `update public.listas_utiles
    set items='[{"utilId":"nuevo","cantidadRequerida":2}]' where id='i5' returning id`), 'i5');
  await assert.rejects(db.exec(`update public.listas_utiles set items='[{"utilId":"inexistente"}]' where id='i5'`), /materiales fuera/);
  await assert.rejects(db.exec(`update public.listas_utiles set grado='1er Grado',nivel='Primaria' where id='i5'`), /Lista fuera/);
  assert.equal(await escalar(db, `with cambios as (update public.utiles set "stockActual"=50 where id='nuevo' returning id)
    select count(*)::int from cambios`), 0);
  await db.exec(`insert into public.utiles(id,nombre,"stockActual","stockMinimo") values ('borrador','Borrador',0,0)`);
  await db.exec('reset role');
  await db.exec("update public.usuarios set aula_asignada='3 años' where id='docente'");
  await identidad(db, 'user_docente');
  assert.equal(await escalar(db, "select count(*)::int from public.utiles where id='borrador'"), 0);
});

test('Recepción conserva su lista registrada, movimientos y stock aunque cambie el catálogo visible', async t => {
  const db = await prepararBase(false);
  t.after(() => db.close());
  const definicionRecepcion = "select pg_get_functiondef('public.sigue_guardar_recepcion_anual(text,jsonb,text,text,text)'::regprocedure)";
  const antes = await escalar(db, definicionRecepcion);
  await aplicarMigracionMateriales(db);
  await aplicarLecturaRecepciones(db);
  assert.equal(await escalar(db, definicionRecepcion), antes);

  await identidad(db, adminSub);
  const anio = (await operar(db, 'crear', { anio: 2026, fecha_inicio: '2026-03-01', fecha_fin: '2026-12-20' })).id!;
  await operar(db, 'matricular', { anio_id: anio, estudiante_id: 'e1', nivel: 'Inicial', grado: '3 años' });
  await operar(db, 'matricular', { anio_id: anio, estudiante_id: 'e2', nivel: 'Primaria', grado: '2do Grado' });
  await operar(db, 'activar', { anio_id: anio, confirmado: true });
  const recibir = (estudiante: string, cantidades: string) =>
    db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', [estudiante, cantidades]);

  await identidad(db, 'user_docente');
  await recibir('e1', '{"u1":1}');
  await assert.rejects(recibir('e2', '{"u1":1}'), /fuera de su nivel o aula/);
  await identidad(db, adminSub);
  await db.exec("update public.listas_utiles set items='[]' where id='l1'");
  await identidad(db, 'user_auxiliar');
  assert.equal(await escalar(db, "select count(*)::int from public.utiles where id='u1'"), 0);
  await recibir('e1', '{"u1":3}');
  await recibir('e1', '{"u1":3}');
  await assert.rejects(recibir('e1', '{"u1":4}'), /fuera de rango/);

  await identidad(db, secretariaSub);
  assert.equal(await escalar(db, 'select "stockActual" from public.utiles where id=\'u1\''), 23);
  assert.equal(await escalar(db, "select estado from public.recepciones where \"estudianteId\"='e1'"), 'Completo');
  assert.equal(await escalar(db, 'select count(*)::int from public.movimientos'), 2);
  assert.equal(await escalar(db, 'select sum(cantidad)::int from public.movimientos'), 3);
});

test('Validación aislada de todos los grados con autorización temporal de stock', async t => {
  const db = await prepararBase(false);
  t.after(() => db.close());
  const ddlLocal = process.env.SIGUE_DDL_RECEPCION_PRUEBA;
  await db.exec(await readFile(ddlLocal ?? new URL('./fixtures/autorizacionStockRecepcion.sql', import.meta.url), 'utf8'));
  const definicionesRecepcion = () => escalar(db, `select jsonb_agg(pg_get_functiondef(p.oid) order by p.proname)
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname='public' and p.proname in ('sigue_guardar_recepcion_anual','proteger_stock_utiles')`);
  await db.exec(`
    alter table public.estudiantes enable row level security;
    create policy prueba_lectura_estudiante on public.estudiantes for select to authenticated
      using (public.puede_acceder_aula(nivel,grado));
    alter table public.recepciones enable row level security;
    create policy prueba_recepciones_por_aula on public.recepciones for select to authenticated
      using (public.puede_acceder_aula(nivel,grado));
  `);
  await identidad(db, adminSub);
  const anio = (await operar(db,'crear',{ anio:2026, fecha_inicio:'2026-03-01', fecha_fin:'2026-12-20' })).id!;
  for (const [i, grado] of grados.entries()) {
    await operar(db,'matricular',{ anio_id:anio, estudiante_id:`e${i + 1}`, nivel:i < 3 ? 'Inicial' : 'Primaria', grado });
  }
  await operar(db,'activar',{ anio_id:anio, confirmado:true });
  await db.exec('reset role');
  for (const [i, grado] of grados.entries()) {
    const producto = `u${i + 1}`;
    await db.query('update public.estudiantes set nivel=$1,grado=$2 where id=$3', [i < 3 ? 'Inicial' : 'Primaria', grado, `e${i + 1}`]);
    if (i === 0) continue;
    await db.query('insert into public.utiles values ($1,$2,20,5)', [producto, `Útil ficticio ${i + 1}`]);
    await db.query("insert into public.listas_utiles values ($1,'2026',$2,$3,$4::jsonb)",
      [`l${i + 1}`, i < 3 ? 'Inicial' : 'Primaria', grado, JSON.stringify([{ utilId: producto, cantidadRequerida: 3 }])]);
  }
  const instantanea = () => escalar(db, `select jsonb_build_object(
    'matriculas',(select jsonb_agg(to_jsonb(m) order by id) from public.matriculas m),
    'recepciones',(select jsonb_agg(to_jsonb(r) order by id) from public.recepciones r),
    'movimientos',(select jsonb_agg(to_jsonb(m) order by id) from public.movimientos m),
    'stock',(select jsonb_object_agg(id,"stockActual") from public.utiles))`);
  await identidad(db, adminSub);
  await db.query("select public.sigue_guardar_recepcion_anual('e1','{\"u1\":0}'::jsonb)");
  await db.exec('reset role');
  const antes = await instantanea();
  const ddlAntes = await definicionesRecepcion();
  await aplicarMigracionMateriales(db);
  await aplicarLecturaRecepciones(db);
  assert.deepEqual(await instantanea(), antes);
  assert.deepEqual(await definicionesRecepcion(), ddlAntes);

  const recibir = (i: number, cantidad: number) => db.query(
    'select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', [`e${i}`, JSON.stringify({ [`u${i}`]: cantidad })]);
  for (const [nivel, desde, hasta, ajeno] of [['Inicial',1,3,4], ['Primaria',4,9,1]] as const) {
    await db.exec('reset role');
    await db.query("update public.usuarios set nivel_asignado=$1,aula_asignada=null where id='auxiliar'", [nivel]);
    await identidad(db, 'user_auxiliar');
    assert.equal(await escalar(db, 'select count(*)::int from public.utiles'), hasta - desde + 1);
    assert.equal(await escalar(db, 'select count(*)::int from public.listas_utiles'), hasta - desde + 1);
    await assert.rejects(recibir(ajeno, 1), /fuera de[l ]+(su )?nivel o aula/);
    for (let i = desde; i <= hasta; i++) await recibir(i, 1);
    assert.equal(await escalar(db, 'select count(*)::int from public.recepciones'), hasta - desde + 1);
  }
  await assert.rejects(db.exec('select * from sigue_privado.autorizacion_stock_recepcion'), /permission denied/);
  await db.exec('reset role');
  // El dueño de la base de prueba evita RLS para comprobar el trigger con el JWT anterior.
  await assert.rejects(db.exec('update public.utiles set "stockActual"=99 where id=\'u4\''), /falta autorización temporal|Solo una recepción validada/);
  assert.equal(await escalar(db, 'select count(*)::int from sigue_privado.autorizacion_stock_recepcion'), 0);
  await identidad(db, 'user_auxiliar');
  await recibir(4, 1);
  await assert.rejects(recibir(4, 4), /fuera de rango/);
  await identidad(db, 'user_docente');
  for (const tabla of ['estudiantes','utiles','listas_utiles','recepciones']) {
    assert.equal(await escalar(db, `select count(*)::int from public.${tabla}`), 1);
  }
  for (const sujeto of [adminSub, directoraSub, secretariaSub]) {
    await identidad(db, sujeto);
    for (const tabla of ['utiles','listas_utiles','recepciones','movimientos']) {
      assert.equal(await escalar(db, `select count(*)::int from public.${tabla}`), 9);
    }
    assert.equal(await escalar(db, 'select sum("stockActual")::int from public.utiles'), 189);
  }
  await db.exec('reset role');
  assert.equal(await escalar(db, 'select count(*)::int from sigue_privado.autorizacion_stock_recepcion'), 0);
});

test('RLS de recepciones limita lecturas directas por matrícula y permite el alcance histórico', async t => {
  const db = await prepararBase(false);
  t.after(() => db.close());
  await db.exec(`
    alter table public.recepciones enable row level security;
    create policy previa_amplia on public.recepciones for select to authenticated using (true);
    insert into public.listas_utiles values
      ('primaria','2026','Primaria','2do Grado','[{"utilId":"u1","utilNombre":"Cuadernos","cantidadRequerida":3}]');
  `);
  await identidad(db, adminSub);
  const activo = (await operar(db, 'crear', { anio: 2026, fecha_inicio: '2026-03-01', fecha_fin: '2026-12-20' })).id!;
  await operar(db, 'matricular', { anio_id: activo, estudiante_id: 'e1', nivel: 'Inicial', grado: '3 años' });
  await operar(db, 'matricular', { anio_id: activo, estudiante_id: 'e2', nivel: 'Primaria', grado: '2do Grado' });
  await operar(db, 'activar', { anio_id: activo, confirmado: true });
  for (const estudiante of ['e1', 'e2']) {
    await db.query("select public.sigue_guardar_recepcion_anual($1,'{\"u1\":1}'::jsonb)", [estudiante]);
  }
  const historico = (await operar(db, 'crear', { anio: 2025, fecha_inicio: '2025-03-01', fecha_fin: '2025-12-20' })).id!;
  await operar(db, 'matricular', { anio_id: historico, estudiante_id: 'e3', nivel: 'Inicial', grado: '5 años' });
  await operar(db, 'asignar_personal', { anio_id: historico, usuario_id: 'docente', nivel: 'Inicial', grado: '5 años' });
  await db.exec('reset role');
  // Reconstruye la recepción de prueba mientras su período está activo.
  await db.exec(`
    update public.anios_escolares set estado='En preparación' where anio=2026;
    update public.anios_escolares set estado='Activo' where anio=2025;
    insert into public.recepciones(id,"estudianteId",matricula_id,anio_id,items)
      select 'historica','e3',m.id,m.anio_id,'[]'::jsonb from public.matriculas m where m.estudiante_id='e3';
    update public.anios_escolares set estado='Cerrado', cerrado_en=now(), cerrado_por='admin' where anio=2025;
    update public.anios_escolares set estado='Activo' where anio=2026;
  `);
  await aplicarMigracionMateriales(db);
  await aplicarLecturaRecepciones(db);
  const visibles = () => escalar(db, 'select array_agg("estudianteId" order by "estudianteId") from public.recepciones');
  for (const sujeto of [adminSub, secretariaSub, directoraSub]) {
    await identidad(db, sujeto);
    assert.deepEqual(await visibles(), ['e1','e2','e3']);
  }
  await identidad(db, 'user_docente');
  assert.deepEqual(await visibles(), ['e1','e3']);
  assert.equal(await escalar(db, "select count(*)::int from public.estudiantes where id='e2'"), 0);
  assert.equal((await db.query<{ estudiante_id: string }>('select estudiante_id from public.sigue_nombres_matriculas($1)', [historico])).rows[0]?.estudiante_id, 'e3');
  await identidad(db, 'user_auxiliar');
  assert.deepEqual(await visibles(), ['e1']);
  await db.exec('reset role');
  await db.exec("update public.usuarios set nivel_asignado='Primaria',aula_asignada=null where id='auxiliar'");
  await identidad(db, 'user_auxiliar');
  assert.deepEqual(await visibles(), ['e2']);
  assert.equal((await db.query('select * from public.sigue_nombres_matriculas($1)', [historico])).rows.length, 0);
  await assert.rejects(db.query("select public.sigue_guardar_recepcion_anual('e1','{}')"), /fuera de su nivel o aula/);

  // Reproduce por separado el caso en el que la lectura directa de matrículas
  // se restringe, aunque las recepciones pertenezcan a la asignación.
  await db.exec('reset role');
  await db.exec(`create policy prueba_matriculas_ocultas on public.matriculas as restrictive
    for select to authenticated using (public.sigue_rol_anios()='Administrador')`);
  await identidad(db, 'user_docente');
  assert.equal(await visibles(), null);
  await identidad(db, 'user_auxiliar');
  assert.equal(await visibles(), null);
  await db.exec('reset role');
  const correccion = new URL('../supabase/migrations/20261203_01_desacoplar_lectura_recepcion_rls.sql', import.meta.url);
  const invariantes = () => escalar(db, `select jsonb_build_object(
    'matriculas', (select jsonb_agg(to_jsonb(t) order by id) from public.matriculas t),
    'recepciones', (select jsonb_agg(to_jsonb(t) order by id) from public.recepciones t),
    'movimientos', (select jsonb_agg(to_jsonb(t) order by id) from public.movimientos t),
    'catalogo', (select jsonb_agg(to_jsonb(t) order by id) from public.utiles t),
    'stock', (select jsonb_agg(to_jsonb(t) order by to_jsonb(t)) from public.evaluaciones_stock t)
  )`);
  const estadoAnterior = await invariantes();
  const funcionAnterior = await escalar(db, "select pg_get_functiondef('public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text)'::regprocedure)");
  const sqlCorreccion = await readFile(correccion, 'utf8');
  await db.exec('drop policy sigue_limitar_recepcion_por_matricula on public.recepciones');
  await assert.rejects(db.exec(sqlCorreccion), /Faltan los prerrequisitos/);
  await db.exec('rollback');
  await db.exec(`create policy sigue_limitar_recepcion_por_matricula on public.recepciones
    as restrictive for select to authenticated using (
      public.sigue_puede_leer_recepcion_matricula(anio_id, matricula_id, "estudianteId"::text)
    )`);
  await db.exec(sqlCorreccion);
  assert.deepEqual(await invariantes(), estadoAnterior);
  await identidad(db, 'user_docente');
  assert.deepEqual(await visibles(), ['e1','e3']);
  assert.equal(await escalar(db, 'select count(*)::int from public.matriculas'), 0);
  const diagnostico = await readFile(new URL('../supabase/verificar_acceso_publicacion_filtros.sql', import.meta.url), 'utf8');
  const conteos = (await db.exec(diagnostico)).flatMap(resultado => resultado.rows) as { fuente: string; visibles: number | string }[];
  assert.equal(Number(conteos.find(fila => fila.fuente === 'recepciones_directas')?.visibles), 2);
  assert.ok(!conteos.some(fila => fila.fuente === 'recepciones'), 'El JOIN no debe confundirse con la lectura directa');
  await identidad(db, 'user_auxiliar');
  assert.deepEqual(await visibles(), ['e2']);
  const datosRecepciones = (await db.query<Recepcion>('select * from public.recepciones')).rows;
  const periodoActual = { id: activo, anio: 2026, estado: 'Activo' } as const;
  const alcanceAuxiliar = alcanceMateriales('Auxiliar', periodoActual, [], { nivel_asignado: 'Primaria' });
  assert.deepEqual(filasRecepcion(activo, 'Auxiliar', alcanceAuxiliar, filtrosIniciales, [], datosRecepciones, [], [])
    .map(f => f.estudianteId), ['e2']);
  assert.deepEqual(filasRecepcion(activo, 'Auxiliar', alcanceAuxiliar, { ...filtrosIniciales, grado: '3er Grado' }, [], datosRecepciones, [], []), []);
  await db.exec('reset role');
  const reversion = new URL('../supabase/reversion_20261203_01_lectura_recepciones.sql', import.meta.url);
  await db.exec(await readFile(reversion, 'utf8'));
  assert.equal(await escalar(db, "select pg_get_functiondef('public.sigue_puede_leer_recepcion_matricula(uuid,uuid,text)'::regprocedure)"), funcionAnterior);
  assert.deepEqual(await invariantes(), estadoAnterior);
  await identidad(db, 'user_auxiliar');
  assert.equal(await visibles(), null);
});

test('Estudiantes muestra el botón a un Administrador autenticado con 2026 activo', async () => {
  const sesion = {
    idSesion: 'perfil-admin',
    rolSesion: 'Administrador',
    aniosEscolares: [{ id: 'activo', anio: 2026, estado: 'Activo' }],
    listas: [],
    utiles: [],
    cliente: { rpc: () => assert.fail('El renderizado no debe llamar a Supabase') },
  };
  const consulta = {
    modo: null as 'real' | 'demo' | null,
    seleccionado: { id: 'preparacion', anio: 2027, estado: 'En preparación' },
  };
  const require = createRequire(import.meta.url);
  async function cargarVista<P extends object>(nombre: string, dependencias: Record<string, unknown>) {
    const archivo = await readFile(new URL(`../src/components/${nombre}.tsx`, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(archivo, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    });
    const exports = { default: undefined as unknown as ComponentType<P> };
    new Function('exports', 'require', outputText)(exports, (id: string) =>
      id in dependencias ? dependencias[id] : require(id));
    return exports.default;
  }
  const contextos = {
    '../context/AppContext': { useApp: () => sesion },
    '../context/ConsultaAnualContext': { useConsultaAnual: () => consulta },
  };
  const boton = /<button[^>]*>Regularizar matrículas 2026<\/button>/;
  const Regularizar = await cargarVista('RegularizarMatriculas2026', {
    ...contextos,
    '../lib/aniosEscolares': { operarAnio: () => assert.fail('El renderizado no debe crear matrículas') },
  });
  const ConsultaPeriodo = await cargarVista<{ vista: string }>('ConsultaPeriodo', {
    ...contextos,
    './DemoAniosEscolares': { ConsultaDemoPeriodo: () => null },
    './ReporteAnual': { default: () => null },
    './RegularizarMatriculas2026': { default: Regularizar },
    '../lib/useRolInstitucional': { useRolInstitucional: () => ({ rol: sesion.rolSesion }) },
  });

  assert.match(renderToStaticMarkup(createElement(Regularizar)), boton);
  consulta.modo = 'real';
  assert.match(renderToStaticMarkup(createElement(ConsultaPeriodo, { vista: 'estudiantes' })), boton);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ConsultaPeriodo, { vista: 'reportes' })), boton);
  consulta.modo = 'demo';
  assert.doesNotMatch(renderToStaticMarkup(createElement(Regularizar)), boton);
  assert.doesNotMatch(renderToStaticMarkup(createElement(ConsultaPeriodo, { vista: 'estudiantes' })), boton);
  consulta.modo = 'real';
  sesion.rolSesion = 'Secretaria';
  assert.doesNotMatch(renderToStaticMarkup(createElement(Regularizar)), boton);
  sesion.rolSesion = 'Administrador';
  sesion.idSesion = '';
  assert.match(renderToStaticMarkup(createElement(Regularizar)), /role="alert"[^>]*>No se pudo verificar el perfil institucional/);
  assert.doesNotMatch(renderToStaticMarkup(createElement(Regularizar)), boton);
});

test('Regularización 2026 auditada, segura al reintentar y alta atómica', async t => {
  const db = await prepararBase();
  t.after(() => db.close());
  await identidad(db, adminSub);
  const anio = (await operar(db, 'crear', { anio: 2026, fecha_inicio: '2026-03-01', fecha_fin: '2026-12-20' })).id!;
  const futuro = (await operar(db, 'crear', { anio: 2027, fecha_inicio: '2027-03-01', fecha_fin: '2027-12-20' })).id!;
  const alta = (id: string, grado: string) => db.query(
    "insert into public.estudiantes (id, nivel, grado, estado) values ($1, 'Primaria', $2, 'Activo')", [id, grado],
  );
  await assert.rejects(alta('sin-anio', '2do Grado'), /activo y desbloqueado/);
  await operar(db, 'matricular', { anio_id: anio, estudiante_id: 'e1', nivel: 'Inicial', grado: '3 años' });
  await operar(db, 'activar', { anio_id: anio, confirmado: true });
  await db.exec("update public.estudiantes set estado='Inactivo' where id='e9'; update public.estudiantes set grado='Inválido' where id='e8'");
  const previa = () => escalar(db, 'select public.sigue_previsualizar_regularizacion_2026()');
  const datos = { anio_id: anio, modo: 'regularizar_2026', confirmado: true, estudiantes: ['e1','e2','e5','e8','e9'] };
  await identidad(db, secretariaSub);
  await assert.rejects(previa(), /Administrador o Directora/);
  await assert.rejects(operar(db, 'matricular', datos), /Administrador o Directora/);
  await assert.rejects(alta('grado-invalido', 'Inválido'), /check constraint/);
  assert.equal(await escalar(db, "select count(*)::int from public.estudiantes where id='grado-invalido'"), 0);
  await alta('nuevo', '2do Grado');
  assert.equal(await escalar(db, `select grado from public.matriculas where anio_id='${anio}' and estudiante_id='nuevo'`), '2do Grado');
  await identidad(db, adminSub);
  await db.query('select public.sigue_cambiar_bloqueo_anual($1,true)', [anio]);
  await assert.rejects(operar(db, 'matricular', datos), /activo y desbloqueado/);
  await assert.rejects(alta('bloqueado', '2do Grado'), /activo y desbloqueado/);
  await db.query('select public.sigue_cambiar_bloqueo_anual($1,false)', [anio]);
  await identidad(db, directoraSub);
  assert.deepEqual(await previa(), { anio_id: anio, estudiantes: ['e2','e3','e4','e5','e6','e7','e8'] });
  await assert.rejects(operar(db, 'matricular', { ...datos, anio_id: futuro }), /2026 debe estar activo/);
  await assert.rejects(operar(db, 'matricular', { ...datos, confirmado: false }), /confirmación/);
  const operacionId = crypto.randomUUID();
  const resultado = await operar(db, 'matricular', datos, operacionId);
  assert.match(JSON.stringify(resultado), /"creadas":2/);
  assert.match(JSON.stringify(resultado), /"omitidas":2/);
  assert.match(JSON.stringify(resultado), /"estudiante_id":"e8"/);
  assert.deepEqual(await operar(db, 'matricular', datos, operacionId), resultado);
  assert.equal(await escalar(db, `select grado from public.matriculas where anio_id='${anio}' and estudiante_id='e5'`), '6to Grado');
  assert.equal(await escalar(db, `select count(*)::int from public.matriculas where anio_id='${futuro}'`), 0);
  assert.equal(await escalar(db, 'select count(*)::int from public.recepciones'), 0);
  assert.equal(await escalar(db, 'select count(*)::int from public.listas_utiles'), 1);
  assert.equal(await escalar(db, 'select "stockActual" from public.utiles'), 20);
  await db.exec('reset role');
  assert.equal(await escalar(db, "select count(*)::int from public.eventos_anios where tabla='matriculas' and responsable='directora'"), 2);
});

test('Alcance de recepción en 2026 por nivel de Auxiliar y aula anual de Profesora', async t => {
  const db = await prepararBase();
  t.after(() => db.close());
  await identidad(db, adminSub);
  const activo = (await operar(db,'crear',{ anio:2026,fecha_inicio:'2026-03-01',fecha_fin:'2026-12-20' })).id!;
  const futuro = (await operar(db,'crear',{ anio:2027,fecha_inicio:'2027-03-01',fecha_fin:'2027-12-20' })).id!;
  await operar(db,'matricular',{ anio_id:activo,estudiante_id:'e1',nivel:'Inicial',grado:'3 años' });
  await operar(db,'matricular',{ anio_id:activo,estudiante_id:'e2',nivel:'Inicial',grado:'4 años' });
  await operar(db,'matricular',{ anio_id:activo,estudiante_id:'e5',nivel:'Primaria',grado:'6to Grado' });
  await operar(db,'matricular',{ anio_id:futuro,estudiante_id:'e3',nivel:'Inicial',grado:'3 años' });
  await operar(db,'asignar_personal',{ anio_id:activo,usuario_id:'docente',nivel:'Inicial',grado:'4 años' });
  await operar(db,'activar',{ anio_id:activo,confirmado:true });
  await operar(db,'asignar_personal',{ anio_id:futuro,usuario_id:'auxiliar',nivel:'Primaria',grado:'6to Grado' });
  const visibles = () => escalar(db,`select array_agg(estudiante_id order by estudiante_id) from public.matriculas where anio_id='${activo}'`);
  for (const sujeto of [adminSub, secretariaSub, directoraSub]) {
    await identidad(db,sujeto);
    assert.deepEqual(await visibles(), ['e1','e2','e5']);
  }
  await db.exec('reset role');
  await db.exec("update public.usuarios set aula_asignada=null where id='auxiliar'; update public.usuarios set aula_asignada='3 años' where id='docente'");
  await identidad(db,'user_docente');
  assert.deepEqual(await visibles(), ['e2']);
  await assert.rejects(db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e1','{}']),/aula asignada/);
  await identidad(db,'user_auxiliar');
  assert.deepEqual(await visibles(), ['e1','e2']);
  await assert.rejects(db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e5','{}']),/nivel o aula/);
  await assert.rejects(db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e3','{}']),/año activo/);
  const recepcion = await db.query<{ resultado: { estado: string; anio_id: string } }>(
    'select public.sigue_guardar_recepcion_anual($1,$2::jsonb) as resultado', ['e1','{"u1":0}']
  );
  assert.equal(recepcion.rows[0].resultado.estado,'Pendiente');
  assert.equal(recepcion.rows[0].resultado.anio_id,activo);
  assert.equal(await escalar(db,'select "stockActual" from public.utiles'),20);
  assert.equal(await escalar(db,'select count(*)::int from public.movimientos'),0);

  await db.exec('reset role');
  await db.exec("update public.usuarios set nivel_asignado=null where id='auxiliar'");
  await identidad(db,'user_auxiliar');
  assert.equal(await visibles(),null);
  await assert.rejects(db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e1','{}']),/nivel o aula/);

  await db.exec('reset role');
  await db.query("insert into public.asignaciones_personal_anuales(anio_id,usuario_id,nivel,grado,responsable) values($1,'auxiliar','Inicial','4 años','admin')", [activo]);
  await identidad(db,'user_auxiliar');
  assert.deepEqual(await visibles(), ['e1','e2']);
});

test('Ciclo anual con PostgreSQL, RLS y transacciones', async t => {
  const db = await prepararBase();
  t.after(() => db.close());
  await identidad(db, adminSub);
  const origen = (await operar(db,'crear',{ anio:2026,fecha_inicio:'2026-03-01',fecha_fin:'2026-12-20' })).id!;
  for (let n = 1; n <= 6; n++) await operar(db,'matricular',{ anio_id:origen,estudiante_id:`e${n}`,nivel:n === 2 || n === 5 ? 'Primaria' : 'Inicial',grado:n === 5 ? '6to Grado' : n === 2 ? '2do Grado' : '3 años' });
  await operar(db,'activar',{ anio_id:origen,confirmado:true });
  let destino = '';

  await t.test('Crear 2027 conserva 2026 activo y evita duplicados', async () => {
    destino = (await operar(db,'crear',{ anio:2027,fecha_inicio:'2027-03-01',fecha_fin:'2027-12-20' })).id!;
    assert.equal(await escalar(db,"select count(*)::int from public.anios_escolares where estado='Activo'"),1);
    await assert.rejects(operar(db,'crear',{ anio:2027,fecha_inicio:'2027-03-01',fecha_fin:'2027-12-20' }),/unique|duplic/i);
    await assert.rejects(operar(db,'activar',{ anio_id:destino,confirmado:true }),/Cierre el año activo/);
    await assert.rejects(db.exec("update public.anios_escolares set estado='Activo'"),/permission denied/);
    await db.exec('reset role');
    await assert.rejects(db.exec(`update public.anios_escolares set estado='Activo' where id='${destino}'`),/unique|duplic/i);
    await identidad(db,adminSub);
  });

  await t.test('Secretaría registra decisiones individuales sin promover pendientes', async () => {
    await identidad(db, secretariaSub);
    await assert.rejects(operar(db,'continuidad',{ anio_id:destino,origen_id:origen,estudiante_id:'e1',situacion:'Continúa en el mismo grado',nivel:'Inicial',grado:'3 años',observaciones:'Revisado' }),/segundo grado/);
    await assert.rejects(operar(db,'continuidad',{ anio_id:destino,origen_id:origen,estudiante_id:'e2',situacion:'Continúa en el mismo grado',nivel:'Primaria',grado:'2do Grado' }),/sustento/);
    for (const [estudiante_id,situacion] of [['e1','Continúa y promociona'],['e2','Continúa en el mismo grado'],['e3','Se retira'],['e4','Se traslada'],['e5','Egresa'],['e6','Pendiente de revisión']]) {
      await operar(db,'continuidad',{ anio_id:destino,origen_id:origen,estudiante_id,situacion,nivel:estudiante_id==='e2' ? 'Primaria' : estudiante_id==='e1' ? 'Inicial' : null,grado:estudiante_id==='e2' ? '2do Grado' : estudiante_id==='e1' ? '4 años' : null,observaciones:'Revisado individualmente' });
    }
    assert.equal(await escalar(db,`select count(*)::int from public.matriculas where anio_id='${destino}'`),0);
    for (const accion of ['crear','cerrar','activar','aprobar','evaluar','baja']) await assert.rejects(operar(db,accion,{ anio_id:origen }),/Requiere Administrador/);
  });

  await t.test('Administrador aprueba exclusivamente las decisiones de continuidad', async () => {
    await identidad(db, adminSub);
    await operar(db,'aprobar',{ anio_id:destino,confirmado:true });
    await operar(db,'aprobar',{ anio_id:destino,confirmado:true });
    assert.equal(await escalar(db,`select count(*)::int from public.matriculas where anio_id='${destino}'`),2);
    assert.equal(await escalar(db,`select grado from public.matriculas where anio_id='${destino}' and estudiante_id='e2'`),'2do Grado');
    assert.equal(await escalar(db,`select count(*)::int from public.matriculas where anio_id='${destino}' and estudiante_id in ('e3','e4','e5','e6')`),0);
  });

  await t.test('Revisión de aprobación conserva trazabilidad y permite corregir', async () => {
    await operar(db,'reabrir_decision',{ anio_id:destino,estudiante_id:'e1' });
    await operar(db,'continuidad',{ anio_id:destino,origen_id:origen,estudiante_id:'e1',situacion:'Continúa y promociona',nivel:'Inicial',grado:'4 años' });
    await operar(db,'aprobar',{ anio_id:destino,confirmado:true });
    assert.ok(Number(await escalar(db,"select count(*)::int from public.eventos_anios where tabla='matriculas' and accion='DELETE'"))>0);
  });

  await t.test('Nuevos y retornantes usan la misma ficha sin matrículas duplicadas', async () => {
    await identidad(db, secretariaSub);
    for (let n = 7; n <= 8; n++) {
      const datos = { anio_id:destino,estudiante_id:`e${n}`,nivel:'Inicial',grado:'3 años' };
      await operar(db,'matricular',datos); await operar(db,'matricular',datos);
    }
    assert.equal(await escalar(db,'select count(*)::int from public.estudiantes'),9);
    assert.equal(await escalar(db,`select count(*)::int from public.matriculas where anio_id='${destino}'`),4);
    await assert.rejects(operar(db,'matricular',{ anio_id:destino,estudiante_id:'e6',nivel:'Inicial',grado:'4 años' }),/continuidad/);
  });

  await t.test('Copiar listas es idempotente y conserva recepciones pendientes', async () => {
    await identidad(db, adminSub);
    await operar(db,'copiar_listas',{ anio_id:destino,origen_id:origen }); await operar(db,'copiar_listas',{ anio_id:destino,origen_id:origen });
    assert.equal(await escalar(db,"select count(*)::int from public.listas_utiles where \"anioEscolar\"='2027'"),1);
    assert.equal(await escalar(db,'select count(*)::int from public.recepciones'),0);
  });

  await t.test('Asignaciones anuales se preparan sin cambiar el aula del año activo', async () => {
    await operar(db,'asignar_personal',{ anio_id:destino,usuario_id:'docente',nivel:'Inicial',grado:'4 años' });
    assert.equal(await escalar(db,"select aula_asignada from public.usuarios where id='docente'"),'3 años');
    await assert.rejects(operar(db,'asignar_personal',{ anio_id:destino,usuario_id:'admin',nivel:'Inicial',grado:'4 años' }),/Seleccione una Profesora/);
  });

  await t.test('Recepción anual incrementa sólo la diferencia y rechaza un aula ajena', async () => {
    await identidad(db,'user_docente');
    await assert.rejects(db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e5','{"u1":2}']),/aula asignada/);
    for (let i=0;i<2;i++) await db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e1','{"u1":2}']);
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),22);
    assert.equal(await escalar(db,'select count(*)::int from public.recepciones'),1);
    await db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e1','{"u1":3}']);
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),23);
    await assert.rejects(db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)', ['e1','{"u1":1}']),/desactualizada/);
  });

  await t.test('Profesora y Auxiliar carecen de operaciones administrativas y escritura directa', async () => {
    for (const sujeto of ['user_docente','user_auxiliar']) {
      await identidad(db,sujeto);
      await assert.rejects(operar(db,'crear',{ anio:2028 }),/no autorizada/);
      await assert.rejects(operar(db,'cerrar',{ anio_id:origen }),/no autorizada/);
      await assert.rejects(db.exec(`insert into public.matriculas(anio_id,estudiante_id,nivel,grado,creado_por) values('${destino}','e9','Inicial','3 años','docente')`),/permission denied/);
      assert.equal(await escalar(db,'select count(*)::int from public.cierres_anuales'),0);
    }
  });

  await t.test('Evaluación rechaza negativos, excesos y stock desactualizado', async () => {
    await identidad(db,adminSub);
    const datos = { anio_id:origen,util_id:'u1',contabilizado:23,bueno:18,deteriorado:3,vencido:0,inutilizable:2,comprometido:0 };
    await assert.rejects(operar(db,'evaluar',{ ...datos,bueno:-1 }),/check constraint/);
    await assert.rejects(operar(db,'evaluar',{ ...datos,bueno:19 }),/check constraint/);
    await assert.rejects(operar(db,'evaluar',{ ...datos,contabilizado:24 }),/stock cambió/);
    await operar(db,'evaluar',datos);
    await assert.rejects(operar(db,'movimiento',{ anio_id:origen,util_id:'u1',tipo:'Salida',cantidad:19,motivo:'Uso en Aula' }),/Stock apto insuficiente/);
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),23);
  });

  await t.test('Baja administrativa es atómica e idempotente', async () => {
    const datos = { anio_id:origen,util_id:'u1',cantidad:1,motivo:'Pérdida',observaciones:'Acta de baja' };
    const id = crypto.randomUUID();
    await operar(db,'baja',datos,id); await operar(db,'baja',datos,id);
    assert.equal(await escalar(db,'select count(*)::int from public.bajas_inventario'),1);
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),22);
    await assert.rejects(operar(db,'baja',{ ...datos,motivo:'Inválido' }),/check constraint/);
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),22);
    assert.equal(await escalar(db,'select bueno from public.evaluaciones_stock'),17);
  });

  await t.test('El cierre bloquea pendientes y compromisos sin cambios parciales', async () => {
    const datos = { anio_id:origen,destino_id:destino,confirmado:true,observaciones:'Acta anual' };
    await assert.rejects(operar(db,'cerrar',datos),/pendientes de continuidad/);
    await operar(db,'continuidad',{ anio_id:destino,origen_id:origen,estudiante_id:'e6',situacion:'Se retira',observaciones:'Confirmado' });
    await operar(db,'evaluar',{ anio_id:origen,util_id:'u1',contabilizado:22,bueno:16,deteriorado:3,vencido:0,inutilizable:2,comprometido:1 });
    await assert.rejects(operar(db,'cerrar',datos),/comprometidas/);
    assert.equal(await escalar(db,'select count(*)::int from public.cierres_anuales'),0);
    await operar(db,'evaluar',{ anio_id:origen,util_id:'u1',contabilizado:22,bueno:17,deteriorado:3,vencido:0,inutilizable:2,comprometido:0 });
  });

  await t.test('Cierre y traslado repetidos conservan stock y saldo histórico', async () => {
    const datos = { anio_id:origen,destino_id:destino,confirmado:true,observaciones:'Acta anual' };
    await operar(db,'cerrar',datos); await operar(db,'cerrar',datos);
    assert.equal(await escalar(db,'select count(*)::int from public.cierres_anuales'),1);
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),17);
    assert.equal(await escalar(db,'select saldo_apertura from public.detalle_cierre_stock'),17);
    assert.equal(await escalar(db,"select count(*)::int from public.movimientos where motivo like 'Cierre anual%'"),1);
  });

  await t.test('Período cerrado rechaza recepciones, movimientos y listas ordinarias', async () => {
    await assert.rejects(db.exec("update public.recepciones set observaciones='Cambio'"),/histórico/);
    await assert.rejects(db.exec("update public.movimientos set motivo='Cambio'"),/histórico/);
    await assert.rejects(db.exec("update public.listas_utiles set items='[]' where \"anioEscolar\"='2026'"),/cerrado/);
    await assert.rejects(db.query('select public.sigue_guardar_recepcion_anual($1,$2::jsonb)',['e1','{"u1":3}']),/año activo/);
    await assert.rejects(db.exec("update public.utiles set \"stockActual\"=99"),/año activo/);
  });

  await t.test('Activación conserva saldo, ficha personal e historial académico', async () => {
    await operar(db,'activar',{ anio_id:destino,confirmado:true }); await operar(db,'activar',{ anio_id:destino,confirmado:true });
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),17);
    assert.equal(await escalar(db,"select grado from public.estudiantes where id='e1'"),'4 años');
    assert.equal(await escalar(db,"select estado from public.estudiantes where id='e3'"),'Inactivo');
    assert.equal(await escalar(db,"select count(*)::int from public.matriculas where estudiante_id='e1'"),2);
    assert.equal(await escalar(db,`select count(*)::int from public.recepciones where anio_id='${destino}'`),0);
    assert.equal(await escalar(db,"select aula_asignada from public.usuarios where id='docente'"),'4 años');
  });

  await t.test('Recuperar deteriorados una sola vez conserva evidencia original', async () => {
    const detalleId = await escalar(db,'select id from public.detalle_cierre_stock');
    const id = crypto.randomUUID();
    const datos = { anio_id:destino,detalle_id:detalleId,cantidad:2,observaciones:'Revisión física y reparación verificadas' };
    await operar(db,'reevaluar',datos,id); await operar(db,'reevaluar',datos,id);
    assert.equal(await escalar(db,'select "stockActual" from public.utiles'),19);
    assert.equal(await escalar(db,'select deteriorado_pendiente from public.detalle_cierre_stock'),1);
    assert.equal(await escalar(db,"select (evaluacion->>'deteriorado')::int from public.detalle_cierre_stock"),3);
  });

  await t.test('Reportes históricos conservan matrículas, recepciones y responsables', async () => {
    await identidad(db,secretariaSub);
    assert.equal(await escalar(db,`select count(*)::int from public.matriculas where anio_id='${origen}'`),6);
    assert.equal(await escalar(db,`select count(*)::int from public.recepciones where anio_id='${origen}'`),1);
    assert.ok(Number(await escalar(db,'select count(*)::int from public.eventos_anios'))>0);
    assert.equal(await escalar(db,"select responsable from public.continuidad_estudiantes where estudiante_id='e2'"),'secretaria');
  });

  await t.test('RLS rechaza escritura directa, anónimos y suplantación de la operación interna', async () => {
    await assert.rejects(db.exec("insert into public.sigue_operaciones_periodo_internas values(txid_current())"),/permission denied/);
    await assert.rejects(db.exec('delete from public.eventos_anios'),/permission denied/);
    await assert.rejects(db.query('select public.sigue_operar_anio_interno($1,$2::jsonb)',['activar',JSON.stringify({ anio_id:origen })]),/permission denied/);
    await db.exec('reset role; set role anon');
    await assert.rejects(db.exec('select * from public.anios_escolares'),/permission denied/);
    await assert.rejects(operar(db,'crear',{}),/permission denied/);
  });
});

test('Asignación inicial explícita conserva cantidades e impide reinterpretar el histórico', async t => {
  const db = await prepararBase();
  t.after(() => db.close());
  await db.exec(`insert into public.recepciones(id,"estudianteId",items) values('anterior','e1','[]');
    insert into public.movimientos(id,tipo,"utilId",cantidad) values('mov-anterior','Entrada','u1',20);`);
  await identidad(db,adminSub);
  const anio = (await operar(db,'crear',{ anio:2026,fecha_inicio:'2026-03-01',fecha_fin:'2026-12-20' })).id;
  await assert.rejects(db.query('select public.sigue_asignar_historico($1,$2,$3)',[anio,['anterior'],['mov-anterior']]),/requieren matrícula/);
  await operar(db,'matricular',{ anio_id:anio,estudiante_id:'e1',nivel:'Inicial',grado:'3 años' });
  await db.query('select public.sigue_asignar_historico($1,$2,$3)',[anio,['anterior'],['mov-anterior']]);
  await db.query('select public.sigue_asignar_historico($1,$2,$3)',[anio,['anterior'],['mov-anterior']]);
  assert.equal(await escalar(db,'select "stockActual" from public.utiles'),20);
  assert.equal(await escalar(db,'select anio_id from public.recepciones'),anio);
  assert.equal(await escalar(db,'select count(*)::int from public.movimientos'),1);
  await operar(db,'activar',{ anio_id:anio,confirmado:true });
  await assert.rejects(db.query('select public.sigue_asignar_historico($1,$2,$3)',[anio,['anterior'],['mov-anterior']]),/preparación inicial/);
});

test('La sesión conserva el temporizador de diez minutos y la identidad de MainLayout', async () => {
  const app = await readFile(new URL('../src/App.tsx',import.meta.url),'utf8');
  assert.match(app,/const INACTIVIDAD_MS = 10 \* 60 \* 1000/);
  assert.match(app,/function MainLayout\(/);
  assert.doesNotMatch(app,/key=\{.*(?:token|sesionSupabase|session).*\}/);
  // Comprobación de código. La persistencia real de formularios requiere además QA de navegador.
});

test('El directorio de personal utiliza el alcance del año cerrado y ofrece fichas de solo lectura', async () => {
  const require = createRequire(import.meta.url);
  async function cargar(nombre: string, dependencias: Record<string, unknown> = {}) {
    const original = await readFile(new URL(`../src/components/${nombre}.tsx`, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(original, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    });
    const exports = { default: undefined as unknown as ComponentType };
    new Function('exports', 'require', outputText)(exports, (id: string) => id in dependencias ? dependencias[id] : require(id));
    return exports.default;
  }
  const cerrado = { id: '2025', anio: 2025, estado: 'Cerrado' } as const;
  const inscripciones: Matricula[] = [
    { id: 'anterior', anio_id: '2025', estudiante_id: 'a', nivel: 'Inicial', grado: '3 años' },
    { id: 'otro-grado', anio_id: '2025', estudiante_id: 'b', nivel: 'Inicial', grado: '4 años' },
    { id: 'otro-nivel', anio_id: '2025', estudiante_id: 'c', nivel: 'Primaria', grado: '1er Grado' },
    { id: 'actual', anio_id: '2026', estudiante_id: 'd', nivel: 'Inicial', grado: '3 años' },
  ];
  const fichas = [{ id: 'a', codigo: 'EST-001', nombres: 'Ana', apellidos: 'Prueba', dni: 'DOCUMENTO-PRIVADO' }] as unknown as Estudiante[];
  const nombres = new Map([['b','Otro grado'],['c','Otro nivel'],['d','Año actual']]);
  const Filtros = await cargar('FiltrosRecepciones');
  for (const rol of ['Profesora','Auxiliar'] as const) {
    const alcance = alcanceMateriales(rol, cerrado, [{ anio_id: '2025', nivel: 'Inicial', grado: '3 años' }]);
    const filas = filasRecepcion(cerrado.id, rol, alcance, filtrosIniciales, inscripciones, [], fichas, [], nombres);
    const Vista = await cargar('ViewEstudiantesAsignados', {
      '../lib/useAlcanceRecepciones': { useAlcanceRecepciones: () => ({
        rol, alcance, seleccionado: cerrado, periodos: [cerrado], grados: ['3 años','4 años'], filas,
        consultaRecepciones: { lista: true, error: '' },
      }) },
      '../lib/alcanceRecepciones': { filtrosIniciales, resumenEntregas },
      './FiltrosRecepciones': { default: Filtros },
    });
    const html = renderToStaticMarkup(createElement(Vista));
    assert.match(html, /Solo lectura/);
    assert.match(html, /EST-001/);
    assert.match(html, /Ver ficha de Ana Prueba/);
    assert.match(html, /2025 · Cerrado/);
    assert.doesNotMatch(html, /DOCUMENTO-PRIVADO|Otro nivel|Año actual|Registrar estudiante|Editar estudiante|Eliminar estudiante/);
    if (rol === 'Auxiliar') {
      assert.match(html, /Otro grado/);
      assert.match(html, /Grado<select/);
    } else {
      assert.doesNotMatch(html, /Otro grado|Grado<select/);
    }
  }
});

test('Las lecturas paginadas pueden completarse por separado y conservan los errores', async () => {
  const { leerFilasInstitucionales } = await import('../src/lib/rendimientoLecturas.ts');
  const rangos: string[] = [];
  let terminarMovimientos!: () => void;
  const pendiente = new Promise<void>(resolve => { terminarMovimientos = resolve; });
  const cliente = { from(tabla: string) {
    const consulta = {
      select: () => consulta, order: () => consulta,
      range(inicio: number, fin: number) { rangos.push(`${tabla}:${inicio}-${fin}`); return consulta; },
      async abortSignal() {
        if (tabla === 'movimientos') {
          await pendiente;
          return { data: null, error: { message: 'Sin permiso' } };
        }
        return { data: rangos.filter(r => r.startsWith('recepciones')).length === 1
          ? Array.from({ length: 250 }, (_, id) => ({ id })) : [{ id: 250 }], error: null };
      },
    };
    return consulta;
  } } as unknown as Parameters<typeof leerFilasInstitucionales>[0];
  const signal = new AbortController().signal;
  const movimientos = leerFilasInstitucionales(cliente, 'movimientos', signal, true);
  const recepciones = await leerFilasInstitucionales(cliente, 'recepciones', signal);
  assert.equal(recepciones.data?.length, 251);
  assert.deepEqual(rangos, ['movimientos:0-249', 'recepciones:0-249', 'recepciones:250-499']);
  terminarMovimientos();
  assert.equal((await movimientos).error?.message, 'Sin permiso');
  const cancelado = new AbortController();
  cancelado.abort();
  await leerFilasInstitucionales(cliente, 'matriculas', cancelado.signal);
  assert.equal(rangos.length, 3);
});

test('Inicio usa una RPC o solo el año activo con cursor y respeta errores del servidor', async () => {
  const { leerResumenMovimientosInicio, resumirMovimientosInicio } = await import('../src/lib/movimientosInicio.ts');
  const filas = Array.from({ length: 251 }, (_, n) => ({
    id: String(n).padStart(4, '0'), tipo: 'Salida' as const, utilId:'u1', utilNombre:'Cuadernos',
    cantidad: 1, fecha:'2026-05-01',
  }));
  const resumen = resumirMovimientosInicio(filas);
  let code = '';
  let lecturas = 0;
  const cursores: string[] = [];
  const cliente = {
    rpc(nombre: string, args: { p_anio_id: string }) {
      assert.equal(nombre,'sigue_resumen_movimientos_inicio');
      assert.equal(args.p_anio_id,'activo');
      return { abortSignal: async () => code ? { error:{ code, message:'Fallo' } } : { data:resumen,error:null } };
    },
    from(tabla: string) {
      assert.equal(tabla,'movimientos');
      const consulta = {
        select(columnas: string) {
          assert.equal(columnas,'id,tipo,utilId,utilNombre,cantidad,fecha');
          return consulta;
        },
        eq(campo: string, id: string) { assert.deepEqual([campo,id],['anio_id','activo']); return consulta; },
        order(campo: string) { assert.equal(campo,'id'); return consulta; },
        limit(n: number) { assert.equal(n,250); return consulta; },
        gt(campo: string, id: string) { assert.equal(campo,'id'); cursores.push(id); return consulta; },
        async abortSignal() { return { data:lecturas++ === 0 ? filas.slice(0,250) : filas.slice(250), error:null }; },
      };
      return consulta;
    },
  } as unknown as Parameters<typeof leerResumenMovimientosInicio>[0];
  const signal = new AbortController().signal;
  assert.deepEqual((await leerResumenMovimientosInicio(cliente,'activo',signal)).data,resumen);
  assert.equal(lecturas,0);
  code='57014';
  assert.equal((await leerResumenMovimientosInicio(cliente,'activo',signal)).error?.code,'57014');
  assert.equal(lecturas,0);
  code='PGRST202';
  assert.deepEqual((await leerResumenMovimientosInicio(cliente,'activo',signal)).data,resumen);
  assert.deepEqual(cursores,['0249']);
  assert.equal(lecturas,2);
});

test('El resumen SQL de Inicio excluye el historial y conserva RLS y reversión', async t => {
  const { resumirMovimientosInicio } = await import('../src/lib/movimientosInicio.ts');
  const db = await prepararBase();
  t.after(() => db.close());
  await identidad(db, adminSub);
  const actual = (await operar(db,'crear',{ anio:2026,fecha_inicio:'2026-03-01',fecha_fin:'2026-12-20' })).id!;
  const anterior = (await operar(db,'crear',{ anio:2025,fecha_inicio:'2025-03-01',fecha_fin:'2025-12-20' })).id!;
  await db.exec('reset role');
  await db.exec(`
    CREATE ROLE sigue_demo NOLOGIN NOINHERIT;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO sigue_demo;
    ALTER TABLE public.movimientos ENABLE ROW LEVEL SECURITY;
    CREATE POLICY prueba_movimientos_inicio ON public.movimientos FOR SELECT TO authenticated USING (id <> 'm-oculto');
    UPDATE public.anios_escolares SET estado='Activo' WHERE id='${anterior}';
    INSERT INTO public.movimientos(id,anio_id,tipo,"utilId","utilNombre",cantidad,fecha)
      SELECT 'h-'||n,'${anterior}','Salida','u1','Cuadernos',1,'2025-12-01' FROM generate_series(1,1500) n;
    UPDATE public.anios_escolares SET estado='Cerrado',cerrado_en=now(),cerrado_por='admin' WHERE id='${anterior}';
    UPDATE public.anios_escolares SET estado='Activo' WHERE id='${actual}';
    INSERT INTO public.movimientos(id,anio_id,tipo,"utilId","utilNombre",cantidad,fecha)
      SELECT 'm-'||n,'${actual}',CASE WHEN n%2=0 THEN 'Entrada' ELSE 'Salida' END,
        'u1','Cuadernos',1,CASE WHEN n%3=0 THEN '2026-03-01' ELSE '2026-04-01' END
      FROM generate_series(1,500) n;
    INSERT INTO public.movimientos(id,anio_id,tipo,"utilId","utilNombre",cantidad,fecha)
      VALUES ('m-oculto','${actual}','Salida','u1','Cuadernos',1000,'2026-04-01'),
             ('m-tie-z','${actual}','Salida','u1','Zeta',1,'2026-05-01'),
             ('m-tie-a','${actual}','Salida','u1','Alfa',1,'2026-03-01');
  `);
  const leer = (archivo: string) => readFile(new URL('../supabase/' + archivo, import.meta.url), 'utf8');
  const migracion = await leer('migrations/20261204_03_resumen_movimientos_inicio.sql');
  await db.exec(migracion);
  await db.exec(await leer('verificar_20261204_03_resumen_movimientos_inicio.sql'));
  assert.equal(await escalar(db,"select has_function_privilege('sigue_demo','public.sigue_resumen_movimientos_inicio(uuid)','EXECUTE')"),false);
  let bytesDetalle = 0;
  let bytesResumen = 0;
  await identidad(db,adminSub);
  const mediciones = async (consulta: () => Promise<unknown>) => {
    await consulta();
    const muestras = [];
    for (let i=0;i<3;i++) {
      const inicio=performance.now();
      await consulta();
      muestras.push(performance.now()-inicio);
    }
    return muestras.sort((a,b) => a-b)[1];
  };
  const anteriorMs = await mediciones(async () => {
    for (let offset=0;;offset+=250) {
      const pagina = await db.query(`select * from public.movimientos order by fecha desc,id limit 250 offset ${offset}`);
      if (pagina.rows.length < 250) break;
    }
  });
  const resumenMs = await mediciones(() => escalar(db,`select public.sigue_resumen_movimientos_inicio('${actual}')`));
  for (const sujeto of [adminSub, secretariaSub, directoraSub]) {
    await identidad(db,sujeto);
    const rpc = await escalar(db,`select public.sigue_resumen_movimientos_inicio('${actual}')`);
    const registros = (await db.query<Parameters<typeof resumirMovimientosInicio>[0][number]>(
      `select id,tipo,"utilId","utilNombre",cantidad,fecha from public.movimientos where anio_id='${actual}' order by fecha,id`)).rows;
    assert.equal(registros.length,502);
    const esperado = resumirMovimientosInicio(registros);
    assert.deepEqual(rpc,esperado);
    assert.deepEqual(esperado.consumo.map(fila => fila.name), ['Cuadernos','Zeta','Alfa']);
    assert.equal(await escalar(db,`select public.sigue_resumen_movimientos_inicio('${anterior}')`),null);
    bytesDetalle = Buffer.byteLength(JSON.stringify((await db.query('select * from public.movimientos order by fecha desc,id')).rows));
    bytesResumen = Buffer.byteLength(JSON.stringify(rpc));
  }
  for (const sujeto of ['user_docente','user_auxiliar','desconocido']) {
    await identidad(db,sujeto);
    assert.equal(await escalar(db,`select public.sigue_resumen_movimientos_inicio('${actual}')`),null);
  }
  await db.exec('reset role; set role anon');
  await assert.rejects(db.query(`select public.sigue_resumen_movimientos_inicio('${actual}')`),/permission denied/);
  await db.exec('reset role');
  const datosAntes = await escalar(db,'select count(*)::int from public.movimientos');
  await db.exec(await leer('reversion_20261204_03_resumen_movimientos_inicio.sql'));
  assert.equal(await escalar(db,"select to_regprocedure('public.sigue_resumen_movimientos_inicio(uuid)')"),null);
  assert.equal(await escalar(db,'select count(*)::int from public.movimientos'),datosAntes);
  await db.exec(migracion);
  t.diagnostic(`Payload JSON sintético, historial ${bytesDetalle} bytes frente a resumen ${bytesResumen} bytes; mediana de 3: ${anteriorMs.toFixed(1)} → ${resumenMs.toFixed(1)} ms`);
});

test('La optimización RLS conserva filas por rol y consulta listas como conjunto', async t => {
  const db = await prepararBase();
  t.after(() => db.close());
  await identidad(db, adminSub);
  const activo = (await operar(db, 'crear', { anio: 2026, fecha_inicio: '2026-03-01', fecha_fin: '2026-12-20' })).id!;
  await operar(db, 'activar', { anio_id: activo, confirmado: true });
  const anterior = (await operar(db, 'crear', { anio: 2025, fecha_inicio: '2025-03-01', fecha_fin: '2025-12-20' })).id!;
  await operar(db, 'asignar_personal', { anio_id: anterior, usuario_id: 'docente', nivel: 'Inicial', grado: '5 años' });
  await db.exec('reset role');
  await db.exec(await readFile(new URL('../supabase/migrations/20261203_01_desacoplar_lectura_recepcion_rls.sql', import.meta.url), 'utf8'));
  await db.exec(`
    insert into public.usuarios(id,nombre,rol,estado,clerk_user_id,debe_cambiar_contrasena,nivel_asignado,aula_asignada)
    values ('sin-anual','Profesora de prueba','Profesora','Activo','user_sin_anual',false,'Inicial','4 años');
    insert into public.utiles(id,nombre,"stockActual","stockMinimo")
      select 'p-'||n,'Prueba',0,0 from generate_series(1,300) n;
    insert into public.listas_utiles values
      ('l-vecina','2026','Inicial','5 años','[{"utilId":"p-2"},{"utilId":3}]'),
      ('l-primaria','2026','Primaria','1er Grado','[{"utilId":"p-3"}]'),
      ('l-anterior','2025','Inicial','5 años','[{"utilId":"p-4"},{"utilId":null}]'),
      ('lista-restringida','2026','Inicial','4 años','[{"utilId":"p-5"}]'),
      ('l-documento','2025','Inicial','4 años','{"utilId":"p-6"}');
    insert into public.matriculas (anio_id,estudiante_id,nivel,grado,creado_por)
      values ('${activo}','e1','Inicial','3 años','admin'),('${activo}','e2','Inicial','4 años','admin'),('${anterior}','e3','Inicial','5 años','admin');
    insert into public.recepciones(id,"estudianteId",anio_id,matricula_id,items)
      select 'r-'||estudiante_id,estudiante_id,anio_id,id,'[]'::jsonb from public.matriculas where anio_id='${activo}';
    update public.anios_escolares set estado='En preparación' where anio=2026;
    update public.anios_escolares set estado='Activo' where anio=2025;
    insert into public.recepciones(id,"estudianteId",anio_id,matricula_id,items)
      select 'r-'||estudiante_id,estudiante_id,anio_id,id,'[]'::jsonb from public.matriculas where anio_id='${anterior}';
    update public.anios_escolares set estado='Cerrado',cerrado_en=now(),cerrado_por='admin' where anio=2025;
    update public.anios_escolares set estado='Activo' where anio=2026;
  `);
  const sujetos = [adminSub, directoraSub, secretariaSub, 'user_docente','user_auxiliar','user_sin_anual','desconocido'];
  const tablas = ['utiles','listas_utiles','matriculas','estudiantes','recepciones','asignaciones_personal_anuales'];
  async function alcance() {
    const resultados = [];
    for (const sujeto of sujetos) {
      await identidad(db, sujeto);
      for (const tabla of tablas) resultados.push(await escalar(db, `select array_agg(id order by id) from public.${tabla}`));
    }
    return resultados;
  }
  async function medirCatalogo() {
    await identidad(db, 'user_docente');
    const sql = 'select * from public.utiles order by id limit 250';
    await db.query(sql);
    const medidas: number[] = [];
    for (let i=0;i<3;i++) {
      const inicio=performance.now();
      await db.query(sql);
      medidas.push(performance.now()-inicio);
    }
    return medidas.sort((a,b) => a-b)[1];
  }
  const estado = async () => {
    await db.exec('reset role');
    const politicas = (await db.query("select * from pg_policies where schemaname='public' order by tablename,policyname")).rows;
    const datos = [];
    for (const tabla of [...tablas, 'movimientos', 'evaluaciones_stock']) {
      datos.push(await escalar(db, `select jsonb_agg(to_jsonb(t) order by to_jsonb(t)) from public.${tabla} t`));
    }
    return { politicas, datos };
  };
  const version = (archivo: string) => readFile(new URL('../supabase/' + archivo, import.meta.url), 'utf8');
  const aplicar = await version('migrations/20261203_02_optimizar_lecturas_rls.sql');
  const reversion = await version('reversion_20261203_02_optimizar_lecturas_rls.sql');
  const verificacion = await version('verificar_20261203_02_optimizar_lecturas_rls.sql');
  const antes = await alcance();
  const original = await estado();
  const msAntes = await medirCatalogo();
  await db.exec('reset role');
  await db.exec(aplicar);
  assert.deepEqual(await alcance(), antes);
  const msDespues = await medirCatalogo();
  const plan = JSON.stringify(await db.query('explain (verbose, format json) select * from public.utiles order by id limit 250'));
  assert.match(plan, /sigue_materiales_de_listas_visibles/);
  assert.doesNotMatch(plan, /sigue_puede_leer_catalogo_materiales/);
  assert.equal(await escalar(db, "select has_function_privilege('anon','public.sigue_materiales_de_listas_visibles()','EXECUTE')"), false);
  assert.deepEqual(await escalar(db, "select array_agg(id order by id) from public.utiles"), ['p-4','u1']);
  type NodoPlan = { Plans?: NodoPlan[]; Output?: string[]; 'Actual Loops': number };
  const ejecucion = await db.query<{ 'QUERY PLAN': { Plan: NodoPlan }[] }>(
    'explain (analyze, verbose, format json) select * from public.utiles order by id limit 250'
  );
  function buscarSubplan(nodo: NodoPlan): NodoPlan[] {
    return [
      ...(nodo.Output?.includes('sigue_materiales_de_listas_visibles()') ? [nodo] : []),
      ...(nodo.Plans ?? []).flatMap(buscarSubplan),
    ];
  }
  assert.deepEqual(buscarSubplan(ejecucion.rows[0]['QUERY PLAN'][0].Plan).map(nodo => nodo['Actual Loops']), [1]);
  await identidad(db, 'user_docente');
  assert.deepEqual(await escalar(db, 'select array_agg(id order by id) from public.recepciones'), ['r-e1','r-e3']);
  assert.equal(await escalar(db, "select count(*)::int from public.matriculas where estudiante_id='e3'"), 1);
  await identidad(db, 'user_sin_anual');
  assert.deepEqual(await escalar(db, 'select array_agg(id order by id) from public.recepciones'), ['r-e2']);
  assert.equal(await escalar(db, "select count(*)::int from public.matriculas where estudiante_id='e3'"), 0);
  await identidad(db, 'user_auxiliar');
  assert.deepEqual(await escalar(db, 'select array_agg(id order by id) from public.recepciones'), ['r-e1','r-e2']);
  const optimizado = await estado();
  assert.deepEqual(optimizado.datos, original.datos);
  assert.equal(optimizado.politicas.filter((p, indice) => JSON.stringify(p) !== JSON.stringify(original.politicas[indice])).length, 9);
  const verificadas = (await db.exec(verificacion)).flatMap(resultado => resultado.rows);
  assert.equal(verificadas.filter(fila => fila.lectura_instalada === true && fila.rls_activa === true).length, 9);
  assert.ok(verificadas.some(fila => fila.usa_permisos_del_invocador && fila.autenticado_autorizado && fila.anon_bloqueado));

  await db.exec(reversion);
  assert.equal(await escalar(db, "select to_regprocedure('public.sigue_materiales_de_listas_visibles()')"), null);
  assert.deepEqual(await estado(), original);
  assert.deepEqual(await alcance(), antes);

  await db.exec('reset role');
  await db.exec(aplicar);
  assert.deepEqual(await estado(), optimizado);
  assert.deepEqual(await alcance(), antes);
  await identidad(db, adminSub);
  await db.exec('reset role');
  await db.exec(`
    insert into public.asignaciones_personal_anuales(anio_id,usuario_id,nivel,grado,responsable)
      values ('${anterior}','auxiliar','Inicial','5 años','admin');
    insert into public.estudiantes(id,codigo,nombres,nivel,grado,estado)
      select 'p-est-'||n,'PRUEBA-'||n,'Prueba',
        case when n%2=0 then 'Inicial' else 'Primaria' end,
        case when n%2=0 then '3 años' else '1er Grado' end,'Activo'
      from generate_series(1,600) n;
    analyze public.matriculas;
    analyze public.estudiantes;
  `);
  const baseAuxiliar = await estado();
  const alcanceBaseAuxiliar = await alcance();
  const definicionFicha = () => escalar(db, "select pg_get_functiondef('public.sigue_puede_leer_ficha_actual(text,text,text)'::regprocedure)");
  const fichaAnterior = await definicionFicha();
  const casosFicha = async () => {
    const resultados = [];
    for (const sujeto of sujetos) {
      await identidad(db, sujeto);
      resultados.push((await db.query(`
        select public.sigue_puede_leer_ficha_actual('e1','Primaria','1er Grado') as matricula_prioritaria,
               public.sigue_puede_leer_ficha_actual('e4','Inicial','4 años') as respaldo,
               public.sigue_puede_leer_ficha_actual('inexistente',null,null) as sin_nivel
      `)).rows);
    }
    return resultados;
  };
  const fichasAntes = await casosFicha();
  async function medirAuxiliar(tabla: string) {
    await identidad(db, 'user_auxiliar');
    const sql = `select * from public.${tabla} order by id limit 250`;
    await db.query(sql);
    const muestras = [];
    for (let i=0;i<3;i++) {
      const inicio=performance.now();
      await db.query(sql);
      muestras.push(performance.now()-inicio);
    }
    return muestras.sort((a,b) => a-b)[1];
  }
  const tiemposAntes = [await medirAuxiliar('estudiantes'),await medirAuxiliar('matriculas')];
  await db.exec('reset role');
  const parche = await version('migrations/20261204_02_optimizar_lecturas_auxiliar.sql');
  await db.exec(parche);
  const verificacionAux = (await db.exec(await version('verificar_20261204_02_optimizar_lecturas_auxiliar.sql'))).flatMap(r => r.rows);
  assert.equal(verificacionAux.filter(fila => fila.rls_activa && fila.lectura_esperada).length,2);
  assert.deepEqual(await alcance(),alcanceBaseAuxiliar);
  assert.deepEqual(await casosFicha(),fichasAntes);
  await identidad(db, 'user_auxiliar');
  assert.equal(await escalar(db, "select count(*)::int from public.matriculas where estudiante_id='e3'"),1);
  assert.equal(await escalar(db, "select count(*)::int from public.matriculas where nivel='Primaria'"),0);
  const planAuxiliar = JSON.stringify(await db.query('explain (verbose, format json) select * from public.matriculas order by id limit 250'));
  assert.match(planAuxiliar, /hashed SubPlan|hashed Subplan|hashed SubPlan/i);
  const tiemposDespues = [await medirAuxiliar('estudiantes'),await medirAuxiliar('matriculas')];
  assert.deepEqual((await estado()).datos,baseAuxiliar.datos);
  await db.exec(await version('reversion_20261204_02_optimizar_lecturas_auxiliar.sql'));
  assert.deepEqual(await estado(),baseAuxiliar);
  assert.equal(await definicionFicha(),fichaAnterior);
  assert.deepEqual(await alcance(),alcanceBaseAuxiliar);
  await db.exec('reset role');
  await db.exec(parche);
  assert.deepEqual(await alcance(),alcanceBaseAuxiliar);
  await identidad(db,'user_auxiliar');
  assert.equal(await escalar(db,"select public.sigue_puede_leer_lista_materiales('2026','Inicial',NULL::text)"),true);
  assert.equal(await escalar(db,"select public.sigue_puede_leer_lista_materiales('2026','Primaria',NULL::text)"),false);
  await identidad(db,'user_docente');
  assert.equal(await escalar(db,"select public.sigue_puede_leer_lista_materiales('2026','Inicial',NULL::text)"),false);
  await identidad(db,'user_sin_anual');
  assert.equal(await escalar(db,"select public.sigue_puede_leer_lista_materiales('2025','Inicial','5 años')"),false);
  await identidad(db,adminSub);
  await db.exec('reset role');
  await db.query(`insert into public.asignaciones_personal_anuales(anio_id,usuario_id,nivel,grado,responsable)
    values ($1,'auxiliar','Primaria','1er Grado','admin')`,[activo]);
  await identidad(db,'user_auxiliar');
  assert.equal(await escalar(db,"select public.sigue_puede_leer_ficha_actual('e4','Inicial','4 años')"),false);
  assert.equal(await escalar(db,"select public.sigue_puede_leer_lista_materiales('2025','Inicial',NULL::text)"),true);
  assert.equal(await escalar(db,"select public.sigue_puede_leer_lista_materiales('2026','Primaria',NULL::text)"),true);
  t.diagnostic(`Auxiliar PGlite, mediana de 3, Estudiantes ${tiemposAntes[0].toFixed(1)} → ${tiemposDespues[0].toFixed(1)} ms, Matrículas ${tiemposAntes[1].toFixed(1)} → ${tiemposDespues[1].toFixed(1)} ms`);
  t.diagnostic(`Catálogo PGlite, 300 útiles sintéticos, mediana de 3: ${msAntes.toFixed(1)} ms antes; ${msDespues.toFixed(1)} ms después`);
});

test('Inicio monta cada gráfico cuando llegan sus datos y delega la entrada al contenedor visible', async () => {
  const require = createRequire(import.meta.url);
  const original = await readFile(new URL('../src/components/ViewInicio.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(original, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  });
  const exports = { default: undefined as unknown as ComponentType<{ setVistaActiva: (vista: string) => void }> };
  const estados = await import('../src/lib/estadoLecturasInicio.ts');
  let fallos: Record<string, string> = {};
  let conDatos = true;
  let pendiente = ['utiles', 'movimientos'];
  const entradas: string[] = [];
  const nombres = ['ResponsiveContainer','PieChart','Pie','Cell','BarChart','Bar','XAxis','YAxis','CartesianGrid',
    'Tooltip','Legend','LineChart','Line','AreaChart','Area'];
  const graficos = Object.fromEntries(nombres.map(nombre => [nombre, (props: {
    children?: React.ReactNode; isAnimationActive?: boolean;
  }) => {
    if (['Pie','Bar','Line','Area'].includes(nombre)) assert.equal(props.isAnimationActive, false);
    return createElement(nombre === 'AreaChart' ? 'svg' : 'div', null, props.children);
  }]));
  const mocks: Record<string, unknown> = {
    '../lib/coordinacionGraficos': await import('../src/lib/coordinacionGraficos.ts'),
    '../lib/movimientosInicio': await import('../src/lib/movimientosInicio.ts'),
    recharts: graficos,
    '../lib/estadoLecturasInicio': estados,
    './EntradaGrafico': { EntradaGrafico: ({ id, children }: { id: string; children: React.ReactNode }) => {
      entradas.push(id);
      return children;
    } },
    '../context/AppContext': { useApp: () => ({
      estudiantes: [], utiles: conDatos ? [{ id: 'u1', nombre: 'Cuaderno', stockActual: 2, stockMinimo: 1 }] : [],
      recepciones: [], alertas: [], movimientos: conDatos
        ? [{ id:'m1', tipo:'Salida', utilId:'u1', utilNombre:'Cuaderno', cantidad:1, fecha:'2026-04-01' }] : [],
      configuracionColegio: {}, lecturasInicialesPendientes: pendiente, fallosPorLectura: fallos,
    }) },
  };
  new Function('exports','require',outputText)(exports, (id: string) => id in mocks ? mocks[id] : require(id));
  function render() {
    entradas.length = 0;
    renderToStaticMarkup(createElement(exports.default, { setVistaActiva: () => {} }));
    return [...entradas];
  }
  assert.deepEqual(render(), []);
  pendiente = ['movimientos'];
  assert.deepEqual(render(), ['stock']);
  pendiente = [];
  assert.deepEqual(render(), ['stock','recibidos','consumo','demanda','evolucion']);
  for (const rol of ['Administrador', 'Secretaria']) {
    fallos = { movimientos: rol + ' [57014]' };
    assert.deepEqual(render(), ['stock']);
    fallos = { utiles: rol + ' [57014]' };
    assert.deepEqual(render(), ['recibidos','consumo','evolucion']);
  }
  fallos = {};
  conDatos = false;
  assert.deepEqual(render(), ['recibidos','evolucion']);
});

test('Inicio de Profesora y Auxiliar muestra matrícula y listas antes de completar recepciones y fichas', async () => {
  const require = createRequire(import.meta.url);
  const fuente = await readFile(new URL('../src/components/ViewInicioPersonal.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(fuente, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exportados = { default: undefined as unknown as ComponentType<{ rol: 'Profesora' | 'Auxiliar'; setVistaActiva: () => void }> };
  const estados = await import('../src/lib/estadoLecturasInicio.ts');
  const alcanceMateriales = await import('../src/lib/alcanceMateriales.ts');
  const seleccionado = { id: '2026', anio: 2026, estado: 'Activo' };
  let pendientes = ['matriculas', 'recepciones', 'estudiantes'];
  let fallos: Record<string, string> = {};
  let filas: { estudianteId: string; estudiante: string; grado: string; estado: string }[] = [];
  const matriculas = [
    { anio_id:'2026', nivel:'Inicial', grado:'3 años' },
    { anio_id:'2026', nivel:'Inicial', grado:'4 años' },
    { anio_id:'2026', nivel:'Primaria', grado:'1er Grado' },
    { anio_id:'antiguo', nivel:'Inicial', grado:'3 años' },
  ];
  const mocks: Record<string, unknown> = {
    './EntradaGrafico': { EntradaGrafico: ({ direccion, children }: { direccion?: string; children: React.ReactNode }) =>
      createElement('div', { 'data-direccion': direccion }, children) },
    '../lib/estadoLecturasInicio': estados,
    '../lib/alcanceMateriales': alcanceMateriales,
    '../context/AppContext': { useApp: () => ({
      estudiantes: [], matriculas, usuarioActivo: { nombre: 'Prueba' },
      lecturasInicialesPendientes: pendientes, fallosPorLectura: fallos,
    }) },
    '../lib/useAlcanceRecepciones': { useAlcanceRecepciones: (progresivo: boolean) => {
      assert.equal(progresivo, true);
      return { alcance: { asignado: true, nivel: 'Inicial', grado: '3 años' }, seleccionado, filas,
        listasDelPeriodo: [{ items: [{ utilId: 'u1' }], nivel: 'Inicial', grado: '3 años' }] };
    } },
  };
  new Function('exports','require',outputText)(exportados, (id: string) => mocks[id] ?? require(id));
  for (const rol of ['Profesora','Auxiliar'] as const) {
    const render = () => renderToStaticMarkup(createElement(exportados.default, { rol, setVistaActiva: () => {} }));
    pendientes = ['matriculas','recepciones','estudiantes'];
    fallos = {};
    filas = [];
    assert.match(render(), /Hola, Prueba/);
    assert.match(render(), /1 listas · 1 útiles asociados/);
    assert.doesNotMatch(render(), /data-direccion="circular"/);
    pendientes = ['recepciones','estudiantes'];
    assert.match(render(), new RegExp(rol === 'Profesora' ? '· 1 estudiantes' : '· 2 estudiantes'));
    fallos = { recepciones:'Recepciones [57014]' };
    assert.match(render(), /Recepciones \[57014\]/);
    assert.doesNotMatch(render(), /data-direccion="circular"/);
    fallos = {};
    pendientes = ['estudiantes'];
    filas = [{ estudianteId:'e1', estudiante:'Alumno ficticio', grado:'3 años', estado:'Completo' }];
    const grafico = render();
    assert.match(grafico, /data-direccion="circular"/);
    assert.match(grafico, /conic-gradient/);
    assert.doesNotMatch(grafico, /Alumno ficticio/);
    pendientes = [];
    assert.match(render(), /Alumno ficticio/);
  }
});

test('Inicio coordina las entradas visibles en un fotograma sin esperar un gráfico tardío', async () => {
  const { crearColaEntradas } = await import('../src/lib/coordinacionGraficos.ts');
  const cuadros = new Map<number, FrameRequestCallback>();
  let contador = 0;
  let reloj = 0;
  const cola = crearColaEntradas(callback => {
    cuadros.set(++contador, callback);
    return contador;
  }, id => { cuadros.delete(id); });
  const entradas: [string, number][] = [];
  const avanzar = (ms: number) => {
    reloj = ms;
    const pendientes = [...cuadros.values()];
    cuadros.clear();
    pendientes.forEach(pendiente => pendiente(ms));
  };
  cola(() => entradas.push(['stock', reloj]));
  cola(() => entradas.push(['recibidos', reloj]));
  cola(() => entradas.push(['evolución', reloj]));
  assert.equal(cuadros.size, 1);
  avanzar(16);
  assert.deepEqual(entradas, [['stock',16],['recibidos',16],['evolución',16]]);
  cola(() => entradas.push(['proyección', reloj]));
  avanzar(96);
  assert.deepEqual(entradas.at(-1), ['proyección',96]);
  const cancelar = cola(() => assert.fail('El gráfico desmontado no debe animarse'));
  cancelar();
  assert.equal(cuadros.size, 0);
});

test('EntradaGrafico anima la superficie visible una vez durante 620 ms', async () => {
  const require = createRequire(import.meta.url);
  const codigo = await readFile(new URL('../src/components/EntradaGrafico.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(codigo, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  });
  const exportados = { EntradaGrafico: undefined as unknown as (props: {
    id: string; children: null; direccion?: string; svg?: boolean; historial: Set<string>;
  }) => unknown };
  let superficie = false;
  let ancho = 0;
  let reducir = false;
  let interseccion = (_visible: boolean) => {};
  let redimensionar = () => {};
  let cambiarPreferencia = () => {};
  let limpiar: (() => void) | undefined;
  let cancelaciones = 0;
  const animaciones: { fotogramas: Keyframe[]; duracion: number }[] = [];
  const rectangulo = () => ({ width: ancho, height: ancho });
  const nodo = {
    querySelector: (selector: string) => {
      assert.equal(selector, 'svg.recharts-surface');
      return superficie ? { getBoundingClientRect: rectangulo } : null;
    },
    getBoundingClientRect: rectangulo,
    animate: (fotogramas: Keyframe[], opciones: { duration: number }) => {
      animaciones.push({ fotogramas, duracion: opciones.duration });
      return { cancel: () => { cancelaciones++; } };
    },
  };
  const react = {
    useRef: (valor: unknown) => ({ current: valor === null ? nodo : valor }),
    useEffect: (efecto: () => (() => void) | undefined) => { limpiar = efecto(); },
  };
  class Interseccion {
    constructor(notificar: (entradas: { isIntersecting: boolean }[]) => void) {
      interseccion = visible => notificar([{ isIntersecting: visible }]);
    }
    observe() {}
    disconnect() {}
  }
  class Observador {
    constructor(notificar: () => void) { redimensionar = notificar; }
    observe() {}
    disconnect() {}
  }
  const ventana = {
    matchMedia: (consulta: string) => {
      assert.equal(consulta, '(prefers-reduced-motion: reduce)');
      return {
        get matches() { return reducir; },
        addEventListener: (_evento: string, escuchar: () => void) => { cambiarPreferencia = escuchar; },
        removeEventListener() {},
      };
    },
  };
  new Function('exports','require','window','IntersectionObserver','MutationObserver','ResizeObserver',outputText)(
    exportados, (id: string) => id === 'react' ? react : require(id), ventana, Interseccion, Observador, Observador,
  );
  const historial = new Set<string>();
  exportados.EntradaGrafico({ id:'circular', direccion:'circular', children:null, historial });
  interseccion(true);
  assert.equal(animaciones.length, 0);
  assert.equal(historial.size, 0);
  superficie = true;
  redimensionar();
  assert.equal(animaciones.length, 0);
  ancho = 240;
  redimensionar();
  assert.equal(animaciones[0].duracion, 620);
  assert.ok(animaciones[0].fotogramas.length > 2);
  assert.notEqual(animaciones[0].fotogramas[0].clipPath, animaciones[0].fotogramas.at(-1)?.clipPath);
  assert.equal(historial.has('circular'), true);
  interseccion(false);
  interseccion(true);
  assert.equal(animaciones.length, 1);
  reducir = true;
  cambiarPreferencia();
  assert.equal(cancelaciones, 1);
  limpiar?.();
  exportados.EntradaGrafico({ id:'resumen', svg:false, children:null, historial });
  interseccion(true);
  assert.equal(animaciones.length, 1);
  assert.equal(historial.has('resumen'), true);
  limpiar?.();
  reducir = false;
  exportados.EntradaGrafico({ id:'barras', children:null, direccion:'vertical', historial });
  interseccion(true);
  assert.equal(animaciones[1].duracion, 620);
  assert.match(String(animaciones[1].fotogramas[0].clipPath), /inset/);
  limpiar?.();
});

test('El backend de evaluación verifica firma, emisor, expiración, vínculo y revocación', async () => {
  const { verificarToken, crearHandler } = await import('../supabase/functions/sesion-evaluadores/seguridad.ts');
  const algoritmo = { name:'RSASSA-PKCS1-v1_5', hash:'SHA-256', modulusLength:2048, publicExponent:new Uint8Array([1,0,1]) };
  const claves = await crypto.subtle.generateKey(algoritmo,true,['sign','verify']);
  const publica = { ...await crypto.subtle.exportKey('jwk',claves.publicKey), kid:'prueba' };
  const emisor = 'https://evaluacion.example.test';
  const origen = 'https://panel.example.test';
  const ahora = Math.floor(Date.now()/1000);
  const emitir = async (cambios: object = {}) => {
    const codificar = (datos: object) => Buffer.from(JSON.stringify(datos)).toString('base64url');
    const cuerpo = codificar({alg:'RS256',kid:'prueba'}) + '.' + codificar({
      iss:emisor,azp:origen,sub:'user_demo',sid:'sess_demo',sigue_db_role:'sigue_demo',
      iat:ahora-10,nbf:ahora-10,exp:ahora+60,...cambios,
    });
    const firma = await crypto.subtle.sign(algoritmo,claves.privateKey,new TextEncoder().encode(cuerpo));
    return cuerpo + '.' + Buffer.from(firma).toString('base64url');
  };
  const verificar = (token: string) => verificarToken(token,emisor,origen,async()=>[publica],ahora);
  const token = await emitir();
  assert.equal((await verificar(token)).sujeto,'user_demo');
  for (const cambio of [{iss:'https://institucional.example.test'},{azp:'https://otro.example.test'},
    {exp:ahora-1},{sigue_db_role:'authenticated'},{sts:'pending'},{act:{sub:'user_otro'}}]) {
    await assert.rejects(verificar(await emitir(cambio)));
  }
  await assert.rejects(verificar(token.split('.').slice(0,2).join('.') + '.AAAA'));
  const eventos: string[] = [];
  let estado = 'active';
  let revocaciones = 0;
  const handler = crearHandler({ origen, verificar,
    async registrar(id, accion) {
      if (id.sujeto !== 'user_demo') return null;
      eventos.push(accion);
      return { codigo:'ING-0001', nombre:'Jaime' };
    },
    async estado(id, revocar) {
      if (revocar) { estado='revoked'; revocaciones++; }
      return { id, user_id:'user_demo', status:estado };
    },
  });
  const enviar = (t: string, accion: string) => handler(new Request(origen,{method:'POST',
    headers:{Origin:origen,Authorization:'Bearer '+t,'X-Sigue-Accion':accion}}));
  assert.equal((await enviar('inautentico','inicio')).status,401);
  assert.equal((await enviar(await emitir({sub:'user_noVinculado'}),'inicio')).status,403);
  assert.deepEqual(await (await enviar(token,'inicio')).json(),{codigo:'ING-0001',nombre:'Jaime'});
  assert.equal(revocaciones,0);
  assert.equal((await enviar(token,'cierre')).status,200);
  assert.equal(revocaciones,1);
  assert.equal((await enviar(token,'inicio')).status,403);
  assert.equal((await enviar(token,'cierre')).status,200);
  assert.equal(revocaciones,1);
  assert.equal(eventos.filter(e=>e==='inicio').length,1);
});

test('Accesos de evaluadores: cinco sujetos, sin datos reales, auditoría privada y reversión que conserva eventos', async t => {
  const { fechaAccesoLima, leerPerfilDemo } = await import('../src/lib/accesosSistema.ts');
  assert.equal(fechaAccesoLima('2026-12-04T02:04:05Z'), '03/12/2026 21:04:05');
  assert.equal(leerPerfilDemo({ codigo:'ING-0006',nombre:'Intruso',aislado:true }), null);
  const db = await prepararBase();
  t.after(() => db.close());
  await db.exec(`
    alter table public.usuarios add column codigo_institucional text;
    update public.usuarios set codigo_institucional='PRUEBA-'||id;
    -- Simula un catálogo saneado; los auxiliares ficticios se crearon con
    -- privilegios por defecto en prepararBase.
    do $$ declare f record; begin
      for f in select p.oid::regprocedure firma from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.prokind='f' loop
        execute format('revoke execute on function %s from public', f.firma);
      end loop;
    end $$;
  `);
  const url = (archivo: string) => new URL('../supabase/' + archivo, import.meta.url);
  const migracion = await readFile(url('migrations/20261204_01_accesos_evaluacion.sql'), 'utf8');
  const protecciones = [
    'sigue_impedir_edicion_bloqueada',
    'sigue_proteger_indicador_bloqueo',
  ];
  for (const nombre of protecciones) {
    await db.exec(`grant execute on function public.${nombre}() to public`);
  }

  for (const [preparar, limpiar, error] of [
    ["create function public.rpc_ordinaria() returns int language sql security definer as 'select 1'",
      'drop function public.rpc_ordinaria()', /RPC no autorizada ejecutable/],
    ["create function public.sigue_identificar_evaluador(int) returns int language sql security definer as 'select 1'",
      'drop function public.sigue_identificar_evaluador(int)', /RPC no autorizada ejecutable/],
    ['create view public.vista_demo_prueba as select 1 as id; grant select(id) on public.vista_demo_prueba to public',
      'drop view public.vista_demo_prueba', /permisos sobre la relación .*vista_demo_prueba/],
    ["create schema graphql_public; grant usage on schema graphql_public to public; create function graphql_public.rpc_invocadora() returns int language sql as 'select 1'",
      'drop schema graphql_public cascade', /RPC no autorizada ejecutable/],
    ['grant select on storage.objects to public',
      'revoke select on storage.objects from public', /permisos sobre la relación storage.objects/],
    ['create schema api_extra; grant usage on schema api_extra to public; create table api_extra.institucional(id int); grant select on api_extra.institucional to public',
      'drop schema api_extra cascade', /permisos sobre la relación api_extra.institucional/],
    ["create schema api_extra; grant usage on schema api_extra to public; create function api_extra.privilegiada() returns int language sql security definer as 'select 1'",
      'drop schema api_extra cascade', /RPC no autorizada ejecutable/],
    ['create schema api_extra; grant create on schema api_extra to public',
      'drop schema api_extra', /CREATE en el esquema api_extra/],
  ] as const) {
    await db.exec(preparar);
    await assert.rejects(db.exec(migracion), error);
    await db.exec('rollback');
    assert.equal(await escalar(db,"select count(*)::int from pg_roles where rolname='sigue_demo'"),0);
    await db.exec(limpiar);
  }
  const proteccionesAntes = await db.query(`
    select p.oid, pg_get_functiondef(p.oid) as definicion, p.proacl::text as acl,
      (select array_agg(t.oid order by t.oid) from pg_trigger t where t.tgfoid=p.oid) as triggers
    from pg_proc p where p.oid in ('public.sigue_impedir_edicion_bloqueada()'::regprocedure,
                                  'public.sigue_proteger_indicador_bloqueo()'::regprocedure)
    order by p.oid
  `);
  await db.exec(`
    alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
    alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
  `);
  await db.exec(migracion);
  assert.equal(await escalar(db,"select pg_has_role('authenticator','sigue_demo','SET')"),true);
  assert.equal(await escalar(db,"select pg_has_role('authenticator','sigue_demo','USAGE')"),false);
  assert.equal(await escalar(db,"select has_table_privilege('service_role','public.sigue_historial_accesos','select')"),false);
  assert.equal(await escalar(db,"select has_sequence_privilege('authenticated','public.sigue_historial_accesos_id_seq','usage')"),false);
  await db.exec('set role sigue_demo');
  for (const nombre of protecciones) {
    assert.equal(await escalar(db,`select has_function_privilege('public.${nombre}()', 'execute')`),true);
    await assert.rejects(db.query(`select public.${nombre}()`), /trigger functions can only be called as triggers/);
    await assert.rejects(db.query(`select to_jsonb(public.${nombre}())`), /trigger functions can only be called as triggers/);
  }
  await db.exec('reset role');
  await assert.rejects(db.query("update public.sigue_evaluadores_demo set emisor='https://clerk.example.test', sujeto='user_auxiliar' where codigo='ING-0001'"),/perfil institucional/);
  const nombres = ['Jaime','Roxana','Violeta','Charlie','Rosa'];
  async function sesion(sub: string, rol: 'authenticated' | 'sigue_demo', sid: string, emisor = 'https://clerk.example.test', marca?: string) {
    await db.exec('reset role');
    await db.query("select set_config('request.jwt.claims',$1,false)", [JSON.stringify({ sub, role:rol, sid, iss:emisor, sigue_db_role:marca })]);
    await db.exec('set role ' + rol);
  }
  for (const [indice,nombre] of nombres.entries()) {
    const codigo = 'ING-000' + (indice + 1);
    const sub = 'user_demo_' + indice;
    await db.exec('reset role');
    await db.query("update public.sigue_evaluadores_demo set emisor='https://clerk.example.test', sujeto=$1 where codigo=$2",[sub,codigo]);
    await sesion(sub,'sigue_demo','sesion-' + indice);
    assert.deepEqual(await escalar(db,'select public.sigue_identificar_evaluador()'),{codigo,nombre,aislado:true});
    await assert.rejects(db.query('select id from public.estudiantes'),/permission denied/);
    await assert.rejects(db.query('select id from public.sigue_historial_accesos'),/permission denied/);
    await assert.rejects(db.query("select public.sigue_registrar_evento_acceso('Intento rechazado')"),/Evento o sesión inválida/);
    await db.query("select public.sigue_registrar_evento_acceso('Inicio verificado')");
    await db.query("select public.sigue_registrar_evento_acceso('Inicio verificado')");
  }
  await sesion('user_demo_1','authenticated','equivocada');
  assert.equal((await escalar(db,'select public.sigue_identificar_evaluador()') as { aislado:boolean }).aislado,false);
  await assert.rejects(db.query("select public.sigue_registrar_evento_acceso('Inicio verificado')"),/sin aislamiento/);
  await sesion('user_demo_1','authenticated','marca-firmada','https://clerk.example.test','sigue_demo');
  assert.equal((await escalar(db,'select public.sigue_identificar_evaluador()') as { aislado:boolean }).aislado,false);
  await assert.rejects(db.query("select public.sigue_registrar_evento_acceso('Inicio verificado')"),/sin aislamiento/);
  await sesion('no-vinculado','authenticated','marca-sin-vinculo','https://clerk.example.test','sigue_demo');
  assert.equal(await escalar(db,'select public.sigue_identificar_evaluador()'),null);
  await assert.rejects(db.query("select public.sigue_registrar_evento_acceso('Inicio verificado')"),/no habilitada/);
  await sesion('user_demo_1','sigue_demo','emisor-incorrecto','https://otro-clerk.example.test','sigue_demo');
  assert.equal(await escalar(db,'select public.sigue_identificar_evaluador()'),null);
  await assert.rejects(db.query("select public.sigue_registrar_evento_acceso('Inicio verificado')"),/institucional requerida/);
  const aplicacion = await readFile(new URL('../src/App.tsx',import.meta.url),'utf8');
  assert.doesNotMatch(aplicacion,/VITE_DEMO_CLERK_USER_ID/);
  assert.doesNotMatch(aplicacion,/sigue_identificar_evaluador|DemoJaime/);
  await sesion('user_auxiliar','authenticated','sesion-aux');
  await db.query("select public.sigue_registrar_evento_acceso('Inicio verificado')");
  await db.query("select public.sigue_registrar_evento_acceso('Solicitud por inactividad')");
  assert.equal(await escalar(db,'select count(id)::int from public.sigue_historial_accesos'),0);
  await assert.rejects(db.query("insert into public.sigue_historial_accesos(nombre) values('falso')"),/permission denied/);
  for (const sub of [adminSub,directoraSub]) {
    await sesion(sub,'authenticated','sesion-institucional');
    assert.equal(await escalar(db,"select count(id)::int from public.sigue_historial_accesos where tipo='Demostración'"),5);
    assert.equal(await escalar(db,"select count(id)::int from public.sigue_historial_accesos where tipo='Institucional'"),2);
    assert.equal(await escalar(db,'select count(*)::int from public.sigue_filtro_usuarios_accesos()'),6);
    await assert.rejects(db.query('select sesion from public.sigue_historial_accesos'),/permission denied/);
  }
  await db.exec('reset role');
  await db.exec(await readFile(url('verificar_accesos_evaluacion.sql'),'utf8'));
  const externo = 'public.sigue_evento_evaluador_externo(text,text,text,text)';
  const externa = await readFile(url('migrations/20261204_05_sesion_evaluadores_externa.sql'),'utf8');
  await db.exec(`
    CREATE ROLE ejecutor_evaluacion CREATEROLE NOSUPERUSER NOINHERIT;
    GRANT CREATE ON SCHEMA public TO ejecutor_evaluacion;
    GRANT USAGE ON SCHEMA public TO ejecutor_evaluacion WITH GRANT OPTION;
    GRANT SELECT (clerk_user_id) ON public.usuarios TO ejecutor_evaluacion;
    ALTER TABLE public.sigue_evaluadores_demo OWNER TO ejecutor_evaluacion;
    ALTER TABLE public.sigue_historial_accesos OWNER TO ejecutor_evaluacion;
  `);
  const politicasPrevias = (await db.query('select * from pg_policies order by schemaname,tablename,policyname')).rows;
  for (const [otorgar, retirar] of [
    ['GRANT SELECT ON public.estudiantes TO PUBLIC', 'REVOKE SELECT ON public.estudiantes FROM PUBLIC'],
    ["CREATE FUNCTION public.rpc_exposicion_prueba() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'select 1'",
      'DROP FUNCTION public.rpc_exposicion_prueba()'],
    ["CREATE FUNCTION public.rls_auto_enable() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'select 1'",
      'DROP FUNCTION public.rls_auto_enable()'],
  ]) {
    await db.exec(otorgar);
    await db.exec('set role ejecutor_evaluacion');
    await assert.rejects(db.exec(externa),/Permisos efectivos inesperados/);
    await db.exec('rollback');
    await db.exec('reset role');
    assert.equal(await escalar(db,"select to_regrole('sigue_evaluacion_backend')"),null);
    await db.exec(retirar);
  }
  await db.exec('set role ejecutor_evaluacion');
  assert.equal(await escalar(db,'select rolcreaterole and not rolsuper from pg_roles where rolname=current_user'),true);
  await db.exec(externa);
  await db.exec('reset role');
  assert.deepEqual((await db.query('select * from pg_policies order by schemaname,tablename,policyname')).rows,politicasPrevias);
  const verificacion05 = (await db.exec(await readFile(url('verificar_20261204_05_sesion_evaluadores_externa.sql'),'utf8'))).flatMap(r=>r.rows);
  assert.ok(verificacion05.some(r=>r.rolcanlogin === false && r.rol_restringido && r.sin_roles_heredados));
  assert.ok(verificacion05.some(r=>r.backend_autorizado && r.clientes_denegados));
  assert.equal(verificacion05.filter(r=>r.rls_activa).length,2);
  assert.ok(verificacion05.some(r=>r.restriccion_validada));
  assert.equal(await escalar(db,`select has_function_privilege('authenticated','${externo}','execute')`),false);
  for (const [indice] of nombres.entries()) {
    await db.query(`update public.sigue_evaluadores_demo set emisor_externo='https://evaluacion.example.test',
      sujeto_externo=$1 where codigo=$2`, ['user_nuevo'+indice,'ING-000'+(indice+1)]);
  }
  await db.exec('set role sigue_evaluacion_backend');
  for (const tabla of ['public.estudiantes','public.usuarios','public.matriculas','public.movimientos','storage.objects']) {
    await assert.rejects(db.query('select id from '+tabla),/permission denied/);
  }
  await assert.rejects(db.query("update public.estudiantes set nombres='Alterado' where false"),/permission denied/);
  const llamada = (emisor: string, sujeto: string, accion: string) =>
    db.query<{ perfil: { codigo: string; nombre: string } | null }>('select public.sigue_evento_evaluador_externo($1,$2,$3,$4) as perfil',[emisor,sujeto,'sess_externa',accion]);
  assert.equal((await llamada('https://otro.example.test','user_nuevo0','inicio')).rows[0].perfil,null);
  assert.equal((await llamada('https://evaluacion.example.test','user_noVinculado','inicio')).rows[0].perfil,null);
  assert.deepEqual((await llamada('https://evaluacion.example.test','user_nuevo0','inicio')).rows[0].perfil,{codigo:'ING-0001',nombre:'Jaime'});
  for (const [indice,nombre] of nombres.entries()) {
    assert.deepEqual((await llamada('https://evaluacion.example.test','user_nuevo'+indice,'identificar')).rows[0].perfil,
      { codigo:'ING-000'+(indice+1), nombre });
  }
  await llamada('https://evaluacion.example.test','user_nuevo0','cierre');
  await llamada('https://evaluacion.example.test','user_nuevo0','cierre');
  await db.exec('reset role');
  assert.equal(await escalar(db,"select count(*)::int from public.sigue_historial_accesos where evento='Cierre verificado'"),1);
  for (const [sujeto, total] of [[adminSub,1],[directoraSub,1],['user_auxiliar',0]] as const) {
    await identidad(db,sujeto);
    assert.equal(await escalar(db,"select count(id)::int from public.sigue_historial_accesos where evento='Cierre verificado'"),total);
  }
  await db.exec('reset role');
  await db.exec('set role ejecutor_evaluacion');
  await db.exec(await readFile(url('reversion_20261204_05_sesion_evaluadores_externa.sql'),'utf8'));
  await db.exec('reset role');
  assert.equal(await escalar(db,"select count(*)::int from public.sigue_historial_accesos where evento='Cierre verificado'"),1);
  await db.exec(`
    CREATE FUNCTION public.rls_auto_enable() RETURNS event_trigger
    LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN RETURN; END $$;
  `);
  await db.exec('set role ejecutor_evaluacion');
  await db.exec(externa);
  await db.exec(await readFile(url('reversion_20261204_05_sesion_evaluadores_externa.sql'),'utf8'));
  await db.exec('reset role');
  assert.equal(await escalar(db,"select to_regprocedure('public.rls_auto_enable()')::text"),'rls_auto_enable()');
  await db.exec('drop function public.rls_auto_enable()');
  const marcas = await db.query('select id, ocurrido_en from public.sigue_historial_accesos order by id');
  await db.exec(await readFile(url('reversion_accesos_evaluacion.sql'),'utf8'));
  assert.deepEqual((await db.query('select id, ocurrido_en from sigue_accesos_archivo.sigue_historial_accesos order by id')).rows, marcas.rows);
  assert.deepEqual((await db.query(`
    select p.oid, pg_get_functiondef(p.oid) as definicion, p.proacl::text as acl,
      (select array_agg(t.oid order by t.oid) from pg_trigger t where t.tgfoid=p.oid) as triggers
    from pg_proc p where p.oid in ('public.sigue_impedir_edicion_bloqueada()'::regprocedure,
                                  'public.sigue_proteger_indicador_bloqueo()'::regprocedure)
    order by p.oid
  `)).rows, proteccionesAntes.rows);
  assert.equal(await escalar(db,'select count(*)::int from sigue_accesos_archivo.sigue_historial_accesos'),9);
});

test('Los cinco nombres de evaluación renderizan el mismo proveedor ficticio y las mismas opciones de consulta', async () => {
  const require = createRequire(import.meta.url);
  async function cargar(archivo: string, dependencias: Record<string, unknown> = {}) {
    const original = await readFile(new URL('../src/components/' + archivo, import.meta.url), 'utf8');
    const { outputText } = ts.transpileModule(original, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
    });
    const exports: Record<string, unknown> = {};
    new Function('exports','require',outputText)(exports, (id: string) => id in dependencias ? dependencias[id] : require(id));
    return exports;
  }
  const contexto = require('react').createContext(null);
  const proveedor = await cargar('demo/demoContext.tsx', {
    '../../context/AppContext': { AppContext: contexto },
    '../../context/ConsultaAnualContext': {
      ConsultaAnualProvider: ({ children }: { children: unknown }) => children,
    },
  });
  const recibir = () => {
    const valor = require('react').useContext(contexto) as {
      estudiantes: Estudiante[]; listas: ListaUtil[]; recepciones: Recepcion[];
      soloLecturaDemo: boolean; cliente: { from: unknown }; eliminarListaUtil: () => void;
    };
    assert.equal(valor.soloLecturaDemo, true);
    assert.throws(() => valor.cliente.from, /solo lectura/);
    assert.throws(() => valor.eliminarListaUtil(), /solo lectura/);
    return createElement('p', { id: 'fixture' }, JSON.stringify([
      ...valor.estudiantes.map(e => e.codigo), ...valor.listas.map(l => l.id), ...valor.recepciones.map(r => r.id),
    ]));
  };
  const dependencias: Record<string, unknown> = {
    './demo/demoContext': proveedor,
    './demo/registrosConsulta': {},
    '../lib/permisosRoles': { puedeAbrir: () => true },
    './Header': { default: ({ evaluador }: { evaluador: { codigo: string; nombre: string } }) =>
      createElement('p', {}, evaluador.codigo + ' · ' + evaluador.nombre + ' Modo demostración') },
    './Sidebar': { default: () => createElement('nav', {}, 'Años escolares') },
    './demo/ViewMiPerfil': { default: () => null },
  };
  for (const nombre of ['Inicio','Estudiantes','Utiles','ListasUtiles','Recepcion','ControlStock','Movimientos','Prediccion','Alertas','Reportes','Usuarios','Auditoria','AniosEscolares']) {
    dependencias['./View' + nombre] = { default: nombre === 'Inicio' ? recibir : () => null };
  }
  const { default: Demo } = await cargar('DemoJaime.tsx', dependencias) as { default: ComponentType<{ perfil: { codigo: string; nombre: string }; onLogout: () => void }> };
  let fixture: string | undefined;
  for (const [indice,nombre] of ['Jaime','Roxana','Violeta','Charlie','Rosa'].entries()) {
    const codigo = 'ING-000' + (indice + 1);
    const html = renderToStaticMarkup(createElement(Demo,{ perfil:{codigo,nombre},onLogout(){} }));
    assert.ok(html.includes(codigo + ' · ' + nombre));
    assert.match(html,/Modo demostración/);
    assert.match(html,/Años escolares/);
    const muestra = html.match(/<p id="fixture">(.*?)<\/p>/)?.[1];
    assert.ok(muestra?.includes('EST-DEMO-001') && muestra.includes('demo-r2'));
    if (indice === 0) fixture = muestra;
    else assert.equal(muestra, fixture);
  }
});
