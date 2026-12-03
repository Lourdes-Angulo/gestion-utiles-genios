import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import ts from 'typescript';
import { grados, sugerirPromocion, validarEvaluacion } from '../src/lib/aniosEscolares.ts';

const adminSub = '00000000-0000-4000-8000-000000000001';
const secretariaSub = '00000000-0000-4000-8000-000000000002';
const directoraSub = '00000000-0000-4000-8000-000000000003';

async function prepararBase() {
  const db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role authenticator;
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
  return db;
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
    utiles: [{ id: 'u1', nombre: 'Lapicero ficticio', stockActual: 0, stockMinimo: 0, categoria: 'Escritura',
      codigo: 'U1', ubicación: 'A1', unidadMedida: 'Unidad' }],
    eliminarUtil: async (id: string) => { eliminados.push(id); },
  };
  const dependencias: Record<string, unknown> = {
    react: { useState: (initial: unknown) => [initial, () => {}] },
    '../lib/useSupabaseClerk': { useSupabaseClerk: () => ({}) },
    '../lib/supabaseClient': { supabase: {} },
    '../context/AppContext': { useApp: () => app },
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
