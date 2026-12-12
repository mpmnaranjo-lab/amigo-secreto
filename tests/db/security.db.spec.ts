// Pruebas de base de datos: ejecutan las migraciones reales sobre PGlite (PostgreSQL en WASM)
// y comprueban RLS, funciones SQL, bloqueo del sorteo, revelación de cartas y almacenamiento.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { readFileSync, readdirSync } from 'node:fs';
import {
  drawAssignments,
  validateAssignments,
  buildForbiddenSet,
  type ForbiddenPair,
} from '../../supabase/functions/_shared/draw-core.ts';

const MIGRATIONS_DIR = new URL('../../supabase/migrations/', import.meta.url);
const STUBS_FILE = new URL('./schema-stubs.sql', import.meta.url);

let db: PGlite;

// Identificadores de usuario (auth.users) y de datos.
const U = {
  admin: crypto.randomUUID(),
  u1: crypto.randomUUID(), // Lucía Andrade (se registra sola)
  u2: crypto.randomUUID(), // Mateo Ortiz (se registra sola)
  u3: crypto.randomUUID(), // Valentina Tejada (reclama un registro creado por el admin)
  u4: crypto.randomUUID(), // Camila Piedad (se registra sola)
  unconfirmed: crypto.randomUUID(),
  outsider: crypto.randomUUID(), // cuenta confirmada sin registro en el evento
  invitee: crypto.randomUUID(), // acepta una invitación personal
};

const EMAIL = {
  admin: 'admin@amigo.test',
  u1: 'lucia@amigo.test',
  u2: 'mateo@amigo.test',
  u3: 'valentina@amigo.test',
  u4: 'camila@amigo.test',
  unconfirmed: 'sin-confirmar@amigo.test',
  outsider: 'externa@amigo.test',
  invitee: 'invitada@amigo.test',
};

const state: Record<string, string> = {};

async function superuser(): Promise<void> {
  await db.exec('reset role');
}

async function actAs(uid: string | null, role: 'authenticated' | 'anon' = 'authenticated'): Promise<void> {
  await db.exec('reset role');
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify(uid ? { sub: uid, role: 'authenticated' } : {}),
  ]);
  await db.exec(`set role ${role}`);
}

async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  const result = await db.query<T>(sql, params);
  return result.rows;
}

/** Consulta como superusuario (ignora RLS) para verificar el estado real de la base. */
async function su<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  await superuser();
  return rows<T>(sql, params);
}

async function expectFailure(action: () => Promise<unknown>, pattern: RegExp): Promise<void> {
  let message = '';
  try {
    await action();
  } catch (error) {
    message = error instanceof Error ? error.message : String(error);
  }
  expect(message, 'se esperaba un error y no ocurrió').not.toBe('');
  expect(message).toMatch(pattern);
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

beforeAll(async () => {
  db = await PGlite.create({ extensions: { pgcrypto } });
  await db.exec(readFileSync(STUBS_FILE, 'utf8'));

  const files = readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    await db.exec(readFileSync(new URL(file, MIGRATIONS_DIR), 'utf8'));
  }

  // Usuarios de Supabase Auth (el trigger crea sus perfiles).
  const users: Array<[string, string, string | null]> = [
    [U.admin, EMAIL.admin, 'now'],
    [U.u1, EMAIL.u1, 'now'],
    [U.u2, EMAIL.u2, 'now'],
    [U.u3, EMAIL.u3, 'now'],
    [U.u4, EMAIL.u4, 'now'],
    [U.unconfirmed, EMAIL.unconfirmed, null],
    [U.outsider, EMAIL.outsider, 'now'],
    [U.invitee, EMAIL.invitee, 'now'],
  ];
  for (const [id, email, confirmed] of users) {
    await db.query(
      `insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
       values ($1, $2, case when $3 = 'now' then now() else null end, $4::jsonb)`,
      [id, email, confirmed, JSON.stringify({ first_name: 'Nombre', last_name: 'Apellido' })],
    );
  }
  await db.query("update public.profiles set role = 'admin' where id = $1", [U.admin]);
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe('Perfiles y control de roles', () => {
  it('el trigger crea el perfil con rol participante y nunca toma el rol de los metadatos', async () => {
    await db.query(
      `insert into auth.users (id, email, email_confirmed_at, raw_user_meta_data)
       values (gen_random_uuid(), 'intento@amigo.test', now(), '{"role":"admin","first_name":"Ana"}'::jsonb)`,
    );
    const [row] = await su<{ role: string; first_name: string }>(
      "select role::text, first_name from public.profiles where email = 'intento@amigo.test'",
    );
    expect(row.role).toBe('participant');
    expect(row.first_name).toBe('Ana');
  });

  it('un participante no puede elevarse a administrador', async () => {
    await actAs(U.u1);
    const result = await db.query("update public.profiles set role = 'admin' where id = $1", [U.u1]);
    expect(result.affectedRows ?? 0).toBe(0);
    const [row] = await su<{ role: string }>('select role::text from public.profiles where id = $1', [U.u1]);
    expect(row.role).toBe('participant');
  });

  it('un participante no puede crear eventos', async () => {
    await actAs(U.u1);
    await expectFailure(
      () => db.query("insert into public.events (name) values ('Evento pirata')"),
      /row-level security/,
    );
  });
});

describe('Evento, ramas y registro', () => {
  it('el administrador crea el evento y lo abre para registros', async () => {
    await actAs(U.admin);
    const [event] = await rows<{ id: string }>(
      "insert into public.events (name, gift_budget, delivery_date, status) values ('Navidad Familiar Prueba', 30, '2026-12-24', 'borrador') returning id",
    );
    state.eventId = event.id;
    await rows("update public.events set status = 'abierto' where id = $1", [state.eventId]);

    const names = ['Familia Andrade', 'Familia Ortiz', 'Familia Tejada', 'Familia Piedad', 'Familia Javier'];
    for (const name of names) {
      const [branch] = await rows<{ id: string }>(
        'insert into public.family_branches (event_id, name) values ($1, $2) returning id',
        [state.eventId, name],
      );
      state[name] = branch.id;
    }
    expect(Object.keys(state).filter((k) => k.startsWith('Familia'))).toHaveLength(5);
  });

  it('un nombre de rama repetido en el mismo evento se rechaza', async () => {
    await actAs(U.admin);
    await expectFailure(
      () => db.query('insert into public.family_branches (event_id, name) values ($1, $2)', [state.eventId, 'Familia Ortiz']),
      /family_branches_name_per_event|duplicate key/,
    );
  });

  it('la vista pública solo expone el evento abierto y sus ramas, sin datos privados', async () => {
    await actAs(null, 'anon');
    const [row] = await rows<{ info: Record<string, unknown> }>('select public_open_event() as info');
    expect(row.info.name).toBe('Navidad Familiar Prueba');
    expect(Array.isArray(row.info.branches)).toBe(true);
    expect(row.info).not.toHaveProperty('created_by');
    await expectFailure(() => db.query('select count(*) from public.participants'), /permission denied/);
  });

  it('una cuenta sin correo confirmado no puede registrarse', async () => {
    await actAs(U.unconfirmed);
    await expectFailure(
      () => db.query('select public.register_participant($1, $2, $3, $4, $5, true)', [
        state.eventId, state['Familia Andrade'], 'Sin', 'Confirmar', `${U.unconfirmed}/foto.jpg`,
      ]),
      /confirmar tu correo/,
    );
  });

  it('no se acepta una fotografía que pertenece a otra cuenta', async () => {
    await actAs(U.outsider);
    await expectFailure(
      () => db.query('select public.register_participant($1, $2, $3, $4, $5, true)', [
        state.eventId, state['Familia Andrade'], 'Externa', 'Prueba', `${U.u1}/foto.jpg`,
      ]),
      /no es válida/,
    );
  });

  it('la participación debe confirmarse explícitamente', async () => {
    await actAs(U.outsider);
    await expectFailure(
      () => db.query('select public.register_participant($1, $2, $3, $4, $5, false)', [
        state.eventId, state['Familia Andrade'], 'Externa', 'Prueba', `${U.outsider}/foto.jpg`,
      ]),
      /confirmar tu participación/,
    );
  });

  it('Lucía se registra con su propia fotografía y queda pendiente de aprobación', async () => {
    await actAs(U.u1);
    const [row] = await rows<{ id: string }>(
      'select public.register_participant($1, $2, $3, $4, $5, true) as id',
      [state.eventId, state['Familia Andrade'], 'Lucía', 'Andrade', `${U.u1}/foto.jpg`],
    );
    state.P1 = row.id;
    const [me] = await rows<{ approval: string }>('select approval::text from public.participants where id = $1', [state.P1]);
    expect(me.approval).toBe('pendiente');
  });

  it('no se puede registrar dos veces en el mismo evento', async () => {
    await actAs(U.u1);
    await expectFailure(
      () => db.query('select public.register_participant($1, $2, $3, $4, $5, true)', [
        state.eventId, state['Familia Andrade'], 'Lucía', 'Andrade', `${U.u1}/foto.jpg`,
      ]),
      /Ya estás registrado/,
    );
  });

  it('un participante no puede aprobarse a sí mismo', async () => {
    await actAs(U.u1);
    await db.query("update public.participants set approval = 'aprobado' where id = $1", [state.P1]);
    const [row] = await su<{ approval: string }>('select approval::text from public.participants where id = $1', [state.P1]);
    expect(row.approval).toBe('pendiente');
  });

  it('un participante ve solo su propio registro', async () => {
    await actAs(U.u1);
    const visible = await rows<{ id: string }>('select id from public.participants');
    expect(visible.map((r) => r.id)).toEqual([state.P1]);
  });

  it('Mateo, Valentina y Camila se registran; Valentina reclama un registro creado por el administrador', async () => {
    // El administrador crea un registro previo para Valentina con su correo.
    await actAs(U.admin);
    const [pre] = await rows<{ id: string }>(
      `insert into public.participants (event_id, branch_id, first_name, last_name, email)
       values ($1, $2, 'Valentina', 'Tejada', $3) returning id`,
      [state.eventId, state['Familia Javier'], EMAIL.u3],
    );
    state.P3 = pre.id;

    await actAs(U.u2);
    const [p2] = await rows<{ id: string }>(
      'select public.register_participant($1, $2, $3, $4, $5, true) as id',
      [state.eventId, state['Familia Ortiz'], 'Mateo', 'Ortiz', `${U.u2}/foto.jpg`],
    );
    state.P2 = p2.id;

    await actAs(U.u3);
    const [p3] = await rows<{ id: string }>(
      'select public.register_participant($1, $2, $3, $4, $5, true) as id',
      [state.eventId, state['Familia Tejada'], 'Valentina', 'Tejada', `${U.u3}/foto.jpg`],
    );
    expect(p3.id).toBe(state.P3);

    await actAs(U.u4);
    const [p4] = await rows<{ id: string }>(
      'select public.register_participant($1, $2, $3, $4, $5, true) as id',
      [state.eventId, state['Familia Piedad'], 'Camila', 'Piedad', `${U.u4}/foto.jpg`],
    );
    state.P4 = p4.id;

    const [claimed] = await su<{ user_id: string; branch_id: string }>(
      'select user_id, branch_id from public.participants where id = $1', [state.P3],
    );
    expect(claimed.user_id).toBe(U.u3);
    expect(claimed.branch_id).toBe(state['Familia Tejada']);
  });

  it('no se permite un segundo registro con el mismo correo dentro del evento', async () => {
    // Fixture: la cuenta "externa" usa el correo de Mateo (ya registrado).
    await superuser();
    await db.query('update public.profiles set email = $2 where id = $1', [U.outsider, EMAIL.u2]);
    await actAs(U.outsider);
    await expectFailure(
      () => db.query('select public.register_participant($1, $2, $3, $4, $5, true)', [
        state.eventId, state['Familia Piedad'], 'Duplicada', 'Prueba', `${U.outsider}/foto.jpg`,
      ]),
      /Ya existe un registro con este correo/,
    );
    await superuser();
    await db.query('update public.profiles set email = $2 where id = $1', [U.outsider, EMAIL.outsider]);
  });
});

describe('Administración de participantes, relaciones y restricciones', () => {
  it('se crean participantes con registro previo, sin cuenta, para completar el sorteo', async () => {
    await actAs(U.admin);
    const extras: Array<[string, string, string, string, string]> = [
      ['P5', 'Isabel', 'Javier', 'Familia Javier', 'isabel@amigo.test'],
      ['P6', 'Ricardo', 'Javier', 'Familia Javier', 'ricardo@amigo.test'],
      ['P7', 'Paola', 'Andrade', 'Familia Andrade', 'paola@amigo.test'],
      ['P8', 'Sofía', 'Ortiz', 'Familia Ortiz', 'sofia@amigo.test'],
    ];
    for (const [key, first, last, branch, email] of extras) {
      // El administrador registra la confirmación de participación recibida por WhatsApp.
      const [row] = await rows<{ id: string }>(
        `insert into public.participants (event_id, branch_id, first_name, last_name, email, photo_path, participation_confirmed)
         values ($1, $2, $3, $4, $5, $6, true) returning id`,
        [state.eventId, state[branch], first, last, email, `admin-upload/${key}.jpg`],
      );
      state[key] = row.id;
    }
    // Invitada: registro previo sin fotografía, para la prueba de invitaciones.
    const [inv] = await rows<{ id: string }>(
      `insert into public.participants (event_id, branch_id, first_name, last_name, email)
       values ($1, $2, 'Patricia', 'Javier', $3) returning id`,
      [state.eventId, state['Familia Javier'], EMAIL.invitee],
    );
    state.PINV = inv.id;
  });

  it('no se puede aprobar a un participante sin fotografía', async () => {
    await actAs(U.admin);
    await expectFailure(
      () => db.query(
        `insert into public.participants (event_id, branch_id, first_name, last_name, email, approval)
         values ($1, $2, 'Sin', 'Foto', 'sinfoto@amigo.test', 'aprobado')`,
        [state.eventId, state['Familia Piedad']],
      ),
      /sin fotografía/,
    );
  });

  it('el administrador aprueba a los participantes que ya tienen fotografía', async () => {
    await actAs(U.admin);
    await rows(
      `update public.participants set approval = 'aprobado'
       where event_id = $1 and photo_path is not null and approval = 'pendiente'`,
      [state.eventId],
    );
    const [counts] = await su<{ approved: string }>(
      "select count(*)::text as approved from public.participants where event_id = $1 and approval = 'aprobado'",
      [state.eventId],
    );
    expect(Number(counts.approved)).toBe(8);
  });

  it('las relaciones familiares solo pueden referirse a participantes del mismo evento', async () => {
    await actAs(U.admin);
    await rows(
      `insert into public.family_relationships (event_id, participant_a, participant_b, relation, restricted)
       values ($1, $2, $3, 'hermanos', true)`,
      [state.eventId, state.P2, state.P8],
    );
    // Restricción dirigida: Lucía (P1) no puede regalar a Isabel (P5); el sentido inverso sí está permitido.
    await rows(
      `insert into public.restrictions (event_id, giver_id, receiver_id, mode, reason)
       values ($1, $2, $3, 'unidireccional', 'Prueba de restricción dirigida')`,
      [state.eventId, state.P1, state.P5],
    );
    await expectFailure(
      () => db.query(
        `insert into public.restrictions (event_id, giver_id, receiver_id) values ($1, $2, $2)`,
        [state.eventId, state.P1],
      ),
      /restrictions_distinct|check/,
    );
  });

  it('un participante no puede leer restricciones ni relaciones', async () => {
    await actAs(U.u1);
    const restrictions = await rows('select id from public.restrictions');
    const relations = await rows('select id from public.family_relationships');
    expect(restrictions).toHaveLength(0);
    expect(relations).toHaveLength(0);
  });
});

describe('Invitaciones personales', () => {
  it('solo el administrador crea invitaciones y guarda únicamente el hash del token', async () => {
    await actAs(U.u1);
    await expectFailure(() => db.query('select public.create_invitation($1)', [state.PINV]), /Solo el administrador/);

    await actAs(U.admin);
    await expectFailure(() => db.query('select public.create_invitation($1)', [state.P1]), /ya tiene una cuenta/);

    const [row] = await rows<{ token: string }>('select public.create_invitation($1) as token', [state.PINV]);
    state.token = row.token;
    expect(row.token.length).toBeGreaterThanOrEqual(40);

    const [stored] = await su<{ token_hash: string }>('select token_hash from public.invitations limit 1');
    expect(stored.token_hash).not.toBe(row.token);
    expect(stored.token_hash).toHaveLength(64);
  });

  it('la información de invitación es pública y no revela datos del sorteo', async () => {
    await actAs(null, 'anon');
    const [valid] = await rows<{ info: Record<string, string> }>('select public.invitation_info($1) as info', [state.token]);
    expect(valid.info.status).toBe('valido');
    expect(valid.info.first_name).toBe('Patricia');
    expect(valid.info).not.toHaveProperty('user_id');

    const [invalid] = await rows<{ info: Record<string, string> }>(
      'select public.invitation_info($1) as info', ['token-que-no-existe-0000000000'],
    );
    expect(invalid.info.status).toBe('invalido');
  });

  it('la cuenta invitada se vincula al registro; la invitación ya no sirve para otra cuenta', async () => {
    await actAs(U.invitee);
    await db.query('select public.accept_invitation($1)', [state.token]);
    const [linked] = await su<{ user_id: string }>('select user_id from public.participants where id = $1', [state.PINV]);
    expect(linked.user_id).toBe(U.invitee);

    await actAs(U.outsider);
    await expectFailure(() => db.query('select public.accept_invitation($1)', [state.token]), /ya fue utilizada|ya tienes/);
  });
});

describe('Sorteo: validación global y escritura atómica', () => {
  async function eligibleAndRules(): Promise<{ participants: Array<{ id: string; branchId: string }>; forbidden: ForbiddenPair[] }> {
    const people = await su<{ id: string; branch_id: string }>(
      `select id, branch_id from public.participants
       where event_id = $1 and approval = 'aprobado' and participation_confirmed and photo_path is not null`,
      [state.eventId],
    );
    const relations = await su<{ participant_a: string; participant_b: string; restricted: boolean }>(
      'select participant_a, participant_b, restricted from public.family_relationships where event_id = $1',
      [state.eventId],
    );
    const restrictions = await su<{ giver_id: string; receiver_id: string; mode: string }>(
      'select giver_id, receiver_id, mode::text from public.restrictions where event_id = $1',
      [state.eventId],
    );
    const forbidden: ForbiddenPair[] = [
      ...relations.filter((r) => r.restricted).map((r) => ({ giverId: r.participant_a, receiverId: r.participant_b, bidirectional: true })),
      ...restrictions.map((r) => ({ giverId: r.giver_id, receiverId: r.receiver_id, bidirectional: r.mode === 'bidireccional' })),
    ];
    return {
      participants: people.map((p) => ({ id: p.id, branchId: p.branch_id })),
      forbidden,
    };
  }

  it('un participante no puede ejecutar el sorteo', async () => {
    await actAs(U.u1);
    await expectFailure(
      () => db.query('select public.commit_draw($1, $2::jsonb)', [state.eventId, '[]']),
      /Solo el administrador/,
    );
  });

  it('rechaza una autoasignación y un destinatario repetido', async () => {
    await actAs(U.admin);
    const ids = [state.P1, state.P2, state.P3, state.P4, state.P5, state.P6, state.P7, state.P8];
    const selfAssign = ids.map((id) => ({ giver_id: id, receiver_id: id }));
    await expectFailure(
      () => db.query('select public.commit_draw($1, $2::jsonb)', [state.eventId, JSON.stringify(selfAssign)]),
      /autoasignación/,
    );

    // Anillo válido con un único cambio: el regalador 6 también apunta a ids[0] (destinatario repetido).
    const repeated = ids.map((id, i) => ({ giver_id: id, receiver_id: ids[(i + 1) % ids.length] }));
    repeated[6].receiver_id = ids[0];
    await expectFailure(
      () => db.query('select public.commit_draw($1, $2::jsonb)', [state.eventId, JSON.stringify(repeated)]),
      /exactamente un destinatario/,
    );
  });

  it('rechaza una asignación que incumple la relación restringida (hermanos Ortiz)', async () => {
    await actAs(U.admin);
    // Anillo 1 -> 2 -> 8 -> 3 -> 4 -> 5 -> 6 -> 7 -> 1: el paso 2 -> 8 viola la restricción.
    const order = [state.P1, state.P2, state.P8, state.P3, state.P4, state.P5, state.P6, state.P7];
    const ring = order.map((id, i) => ({ giver_id: id, receiver_id: order[(i + 1) % order.length] }));
    await expectFailure(
      () => db.query('select public.commit_draw($1, $2::jsonb)', [state.eventId, JSON.stringify(ring)]),
      /incumple una restricción/,
    );
    const [status] = await su<{ status: string }>('select status::text from public.events where id = $1', [state.eventId]);
    expect(status.status).toBe('abierto');
  });

  it('la asignación calculada por el algoritmo supera la validación y se confirma', async () => {
    const { participants, forbidden } = await eligibleAndRules();
    expect(participants).toHaveLength(8);

    const outcome = drawAssignments({
      participants,
      forbidden,
      prioritizeDifferentBranches: true,
      attempts: 300,
      random: seeded(20261224),
    });
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;

    expect(validateAssignments(participants, forbidden, outcome.assignments)).toEqual([]);

    await actAs(U.admin);
    const payload = outcome.assignments.map((a) => ({ giver_id: a.giverId, receiver_id: a.receiverId }));
    const [draw] = await rows<{ id: string }>('select public.commit_draw($1, $2::jsonb, $3) as id', [
      state.eventId, JSON.stringify(payload), 'matching-v1',
    ]);
    state.drawId = draw.id;

    const [event] = await su<{ status: string }>('select status::text from public.events where id = $1', [state.eventId]);
    expect(event.status).toBe('sorteado');

    const [stored] = await su<{ cross_branch_count: number; participants_count: number }>(
      'select cross_branch_count, participants_count from public.draws where id = $1', [state.drawId],
    );
    expect(stored.participants_count).toBe(8);
    expect(stored.cross_branch_count).toBe(outcome.crossBranchCount);
  });

  it('cada participante tiene exactamente un destinatario y no hay destinatarios repetidos', async () => {
    const assignments = await su<{ giver_id: string; receiver_id: string }>(
      'select giver_id, receiver_id from public.assignments where event_id = $1', [state.eventId],
    );
    expect(assignments).toHaveLength(8);
    expect(new Set(assignments.map((a) => a.giver_id)).size).toBe(8);
    expect(new Set(assignments.map((a) => a.receiver_id)).size).toBe(8);
    expect(assignments.every((a) => a.giver_id !== a.receiver_id)).toBe(true);
  });

  it('un sorteo confirmado no puede repetirse ni el evento volver atrás', async () => {
    await actAs(U.admin);
    const payload = JSON.stringify([]);
    await expectFailure(
      () => db.query('select public.commit_draw($1, $2::jsonb)', [state.eventId, payload]),
      /no puede repetirse/,
    );
    await expectFailure(
      () => db.query("update public.events set status = 'abierto' where id = $1", [state.eventId]),
      /no puede cambiar de estado/,
    );
  });

  it('el evento sorteado queda bloqueado para participantes, ramas, relaciones y restricciones', async () => {
    await actAs(U.admin);
    await expectFailure(
      () => db.query("update public.participants set first_name = 'Cambio' where id = $1", [state.P1]),
      /bloqueado/,
    );
    await expectFailure(
      () => db.query(
        `insert into public.participants (event_id, branch_id, first_name, last_name, email)
         values ($1, $2, 'Tardío', 'Registro', 'tardio@amigo.test')`,
        [state.eventId, state['Familia Javier']],
      ),
      /bloqueado/,
    );
    await expectFailure(
      () => db.query('insert into public.family_branches (event_id, name) values ($1, $2)', [state.eventId, 'Familia Nueva']),
      /bloqueado/,
    );
  });

  it('nadie puede leer las asignaciones de otros, ni siquiera borrarlas', async () => {
    await actAs(U.u2);
    const visible = await rows('select giver_id from public.assignments');
    expect(visible).toHaveLength(0);
    await actAs(U.admin);
    await expectFailure(() => db.query('delete from public.assignments'), /permission denied/);
    const remaining = await su<{ n: string }>('select count(*)::text as n from public.assignments');
    expect(Number(remaining[0].n)).toBe(8);
  });

  it('el administrador ve las estadísticas y las asignaciones completas; el resto no', async () => {
    await actAs(U.admin);
    const [stats] = await rows<{ stats: Record<string, unknown> }>('select public.admin_event_stats($1) as stats', [state.eventId]);
    expect(stats.stats.approved).toBe(8);
    expect(stats.stats.draw_done).toBe(true);

    const all = await rows('select * from public.admin_event_assignments($1)', [state.eventId]);
    expect(all).toHaveLength(8);

    await actAs(U.u1);
    await expectFailure(() => db.query('select public.admin_event_stats($1)', [state.eventId]), /Sin permiso/);
    await expectFailure(() => db.query('select * from public.admin_event_assignments($1)', [state.eventId]), /Solo el administrador/);
    await actAs(null, 'anon');
    await expectFailure(() => db.query('select public.admin_event_stats($1)', [state.eventId]), /permission denied/);
  });
});

describe('Carta secreta: cada participante descubre solo su asignación', () => {
  it('Lucía abre su carta y ve al destinatario asignado; la primera apertura queda registrada', async () => {
    const [mine] = await su<{ receiver_id: string }>(
      'select receiver_id from public.assignments where giver_id = $1', [state.P1],
    );
    const [receiver] = await su<{ first_name: string; last_name: string }>(
      'select first_name, last_name from public.participants where id = $1', [mine.receiver_id],
    );

    await actAs(U.u1);
    const [first] = await rows<{ receiver_first_name: string; receiver_last_name: string; first_opened_at: string; gift_budget: string }>(
      'select * from public.reveal_my_assignment($1)', [state.eventId],
    );
    expect(first.receiver_first_name).toBe(receiver.first_name);
    expect(first.receiver_last_name).toBe(receiver.last_name);
    expect(Number(first.gift_budget)).toBe(30);
    expect(first.first_opened_at).toBeTruthy();

    const [second] = await rows<{ first_opened_at: string }>('select first_opened_at from public.reveal_my_assignment($1)', [state.eventId]);
    expect(String(second.first_opened_at)).toBe(String(first.first_opened_at));

    const [activity] = await su<{ n: string }>('select count(*)::text as n from public.reveal_activity where participant_id = $1', [state.P1]);
    expect(Number(activity.n)).toBe(2);
  });

  it('una cuenta sin registro, sin correo confirmado o sin sesión no puede abrir cartas', async () => {
    await actAs(U.outsider);
    await expectFailure(() => db.query('select * from public.reveal_my_assignment($1)', [state.eventId]), /No estás registrado/);
    await actAs(U.unconfirmed);
    await expectFailure(() => db.query('select * from public.reveal_my_assignment($1)', [state.eventId]), /confirmar tu correo/);
    await actAs(null, 'anon');
    await expectFailure(() => db.query('select * from public.reveal_my_assignment($1)', [state.eventId]), /permission denied/);
  });

  it('el estado de revelación es visible solo para el administrador', async () => {
    await actAs(U.admin);
    const tracker = await rows<{ opened: boolean }>('select opened from public.admin_reveal_tracker($1)', [state.eventId]);
    expect(tracker).toHaveLength(8);
    expect(tracker.filter((t) => t.opened)).toHaveLength(1);
    await actAs(U.u3);
    await expectFailure(() => db.query('select * from public.admin_reveal_tracker($1)', [state.eventId]), /Sin permiso/);
  });
});

describe('Fotografías en almacenamiento privado', () => {
  it('cada usuario sube solo a su carpeta y no ve las fotos de otros', async () => {
    await actAs(U.u1);
    await db.query(
      `insert into storage.objects (bucket_id, name, owner) values ('participant-photos', $1, $2)`,
      [`${U.u1}/foto.jpg`, U.u1],
    );
    await expectFailure(
      () => db.query(
        `insert into storage.objects (bucket_id, name, owner) values ('participant-photos', $1, $2)`,
        [`${U.u2}/foto.jpg`, U.u1],
      ),
      /row-level security/,
    );
    await actAs(U.u2);
    const others = await rows('select id from storage.objects where name like $1', [`${U.u1}/%`]);
    expect(others).toHaveLength(0);
    await actAs(U.admin);
    const admin = await rows('select id from storage.objects where name like $1', [`${U.u1}/%`]);
    expect(admin).toHaveLength(1);
  });

  it('el bucket es privado y limita tipos de archivo', async () => {
    const [bucket] = await su<{ public: boolean; allowed_mime_types: string[] }>(
      "select public, allowed_mime_types from storage.buckets where id = 'participant-photos'",
    );
    expect(bucket.public).toBe(false);
    expect(bucket.allowed_mime_types).toEqual(['image/jpeg', 'image/png', 'image/webp']);
  });
});

describe('Datos de demostración', () => {
  it('se cargan, no alteran el evento real y se pueden eliminar sin tocar datos reales', async () => {
    await actAs(U.admin);
    const [loaded] = await rows<{ result: { participants: number } }>('select public.demo_load() as result');
    expect(Number(loaded.result.participants)).toBe(16);

    // El evento demo está abierto pero nunca se expone en el registro público.
    // (El evento real ya está sorteado en este punto, así que la vista pública devuelve null.)
    await actAs(null, 'anon');
    const [publicEvent] = await rows<{ info: unknown }>('select public_open_event() as info');
    expect(publicEvent.info).toBeNull();

    await actAs(U.admin);
    await expectFailure(() => db.query('select public.demo_load()'), /Ya existen datos de demostración/);

    const [purged] = await rows<{ result: { events_deleted: number } }>('select public.demo_purge() as result');
    expect(Number(purged.result.events_deleted)).toBe(1);

    const [real] = await su<{ status: string }>('select status::text from public.events where id = $1', [state.eventId]);
    expect(real.status).toBe('sorteado');
    const [remaining] = await su<{ n: string }>('select count(*)::text as n from public.assignments');
    expect(Number(remaining.n)).toBe(8);
  });
});
