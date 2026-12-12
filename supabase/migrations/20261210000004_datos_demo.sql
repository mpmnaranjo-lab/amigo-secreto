-- =====================================================================
-- Amigo Secreto Familiar · 0004 · Datos de demostración (ficticios)
-- demo_load()  -> crea un evento de prueba con ramas y 16 participantes ficticios.
-- demo_purge() -> elimina SOLO los registros marcados como is_demo.
-- Solo el administrador puede ejecutarlas. Los datos demo nunca se mezclan con reales:
-- todo lleva is_demo = true y el registro público ignora eventos demo.
-- =====================================================================

create or replace function public.demo_load()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_count    integer;
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede cargar datos de demostración.' using errcode = '42501';
  end if;

  if exists (select 1 from public.events e where e.is_demo) then
    raise exception 'Ya existen datos de demostración. Elimínalos antes de volver a cargarlos.' using errcode = 'P0001';
  end if;

  insert into public.events (name, description, status, gift_budget, delivery_date, is_demo, created_by)
  values (
    'Navidad Familiar 2026 (DEMO)',
    'Evento de demostración con datos ficticios. Puedes eliminarlo cuando quieras desde el panel.',
    'abierto', 25.00, date '2026-12-24', true, auth.uid()
  )
  returning id into v_event_id;

  insert into public.family_branches (event_id, name)
  select v_event_id, n
  from unnest(array[
    'Familia Andrade', 'Familia Ortiz', 'Familia Tejada', 'Familia Piedad',
    'Familia Javier', 'Familia Mora', 'Familia Salazar'
  ]) as n;

  insert into public.participants (
    event_id, branch_id, first_name, last_name, email, photo_path,
    approval, participation_confirmed, is_demo
  )
  select v_event_id, b.id, d.first_name, d.last_name, d.email, d.photo_path,
         d.approval::public.approval_status, true, true
  from (values
    ('Lucía',    'Andrade',  'Familia Andrade',  'demo01@demo.test', 'demo/avatars/avatar-01.svg', 'aprobado'),
    ('Juan Carlos', 'Andrade', 'Familia Andrade', 'demo02@demo.test', 'demo/avatars/avatar-02.svg', 'aprobado'),
    ('Sofía',    'Ortiz',    'Familia Ortiz',    'demo03@demo.test', 'demo/avatars/avatar-03.svg', 'aprobado'),
    ('Mateo',    'Ortiz',    'Familia Ortiz',    'demo04@demo.test', 'demo/avatars/avatar-04.svg', 'aprobado'),
    ('Valentina','Tejada',   'Familia Tejada',   'demo05@demo.test', 'demo/avatars/avatar-05.svg', 'aprobado'),
    ('Andrés',   'Tejada',   'Familia Tejada',   'demo06@demo.test', 'demo/avatars/avatar-06.svg', 'aprobado'),
    ('Camila',   'Piedad',   'Familia Piedad',   'demo07@demo.test', 'demo/avatars/avatar-01.svg', 'aprobado'),
    ('Diego',    'Piedad',   'Familia Piedad',   'demo08@demo.test', 'demo/avatars/avatar-02.svg', 'aprobado'),
    ('Isabel',   'Javier',   'Familia Javier',   'demo09@demo.test', 'demo/avatars/avatar-03.svg', 'aprobado'),
    ('Ricardo',  'Javier',   'Familia Javier',   'demo10@demo.test', 'demo/avatars/avatar-04.svg', 'aprobado'),
    ('Paola',    'Mora',     'Familia Mora',     'demo11@demo.test', 'demo/avatars/avatar-05.svg', 'aprobado'),
    ('Gabriel',  'Mora',     'Familia Mora',     'demo12@demo.test', 'demo/avatars/avatar-06.svg', 'aprobado'),
    ('Elena',    'Salazar',  'Familia Salazar',  'demo13@demo.test', 'demo/avatars/avatar-01.svg', 'aprobado'),
    ('Pablo',    'Salazar',  'Familia Salazar',  'demo14@demo.test', 'demo/avatars/avatar-02.svg', 'aprobado'),
    ('Nicolás',  'Ortiz',    'Familia Ortiz',    'demo15@demo.test', 'demo/avatars/avatar-03.svg', 'pendiente'),
    ('Laura',    'Piedad',   'Familia Piedad',   'demo16@demo.test', 'demo/avatars/avatar-04.svg', 'pendiente')
  ) as d(first_name, last_name, branch_name, email, photo_path, approval)
  join public.family_branches b on b.event_id = v_event_id and b.name = d.branch_name;

  -- Relaciones familiares: hermanos y cónyuges restringidos.
  insert into public.family_relationships (event_id, participant_a, participant_b, relation, restricted)
  select v_event_id, pa.id, pb.id, x.relation::public.relation_type, true
  from (values
    ('demo01@demo.test', 'demo02@demo.test', 'conyuge'),
    ('demo03@demo.test', 'demo04@demo.test', 'hermanos'),
    ('demo05@demo.test', 'demo06@demo.test', 'hermanos'),
    ('demo07@demo.test', 'demo08@demo.test', 'hermanos'),
    ('demo09@demo.test', 'demo10@demo.test', 'hermanos'),
    ('demo11@demo.test', 'demo12@demo.test', 'hermanos'),
    ('demo13@demo.test', 'demo14@demo.test', 'hermanos')
  ) as x(ea, eb, relation)
  join public.participants pa on pa.event_id = v_event_id and lower(pa.email) = x.ea
  join public.participants pb on pb.event_id = v_event_id and lower(pb.email) = x.eb;

  -- Restricción dirigida de ejemplo: Valentina no puede regalar a Mateo (el sentido inverso sí está permitido).
  insert into public.restrictions (event_id, giver_id, receiver_id, mode, reason)
  select v_event_id, pa.id, pb.id, 'unidireccional', 'Ejemplo de restricción dirigida (DEMO)'
  from public.participants pa, public.participants pb
  where pa.event_id = v_event_id and pb.event_id = v_event_id
    and lower(pa.email) = 'demo05@demo.test' and lower(pb.email) = 'demo04@demo.test';

  select count(*) into v_count from public.participants p where p.event_id = v_event_id;

  return jsonb_build_object(
    'event_id', v_event_id,
    'participants', v_count,
    'message', 'Datos de demostración cargados. Revisa el evento DEMO en el panel.'
  );
end;
$$;

create or replace function public.demo_purge()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_events       integer;
  v_participants integer;
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede eliminar datos de demostración.' using errcode = '42501';
  end if;

  -- Permite borrar datos demo aunque el evento esté sorteado. Dura solo esta transacción.
  perform set_config('app.allow_demo_purge', 'on', true);

  select count(*) into v_participants from public.participants p where p.is_demo;
  select count(*) into v_events from public.events e where e.is_demo;

  -- Borrar eventos demo elimina en cascada ramas, participantes, sorteos y asignaciones demo.
  delete from public.events e where e.is_demo;
  delete from public.participants p where p.is_demo;

  return jsonb_build_object(
    'events_deleted', v_events,
    'participants_deleted', v_participants
  );
end;
$$;

grant execute on function public.demo_load() to authenticated;
grant execute on function public.demo_purge() to authenticated;
