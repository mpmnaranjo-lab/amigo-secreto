-- =====================================================================
-- Amigo Secreto Familiar · 0003 · Funciones de negocio (PostgreSQL)
-- Toda regla crítica se valida aquí, dentro de la base de datos, en una sola transacción.
-- =====================================================================

-- ---------- Utilidades ----------
create or replace function public.assert_confirmed_user()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Debes iniciar sesión para continuar.' using errcode = '28000';
  end if;
  if not exists (
    select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null
  ) then
    raise exception 'Debes confirmar tu correo electrónico antes de continuar.' using errcode = 'P0001';
  end if;
  return v_uid;
end;
$$;

-- La ruta de una fotografía debe empezar por <uid>/ (protege contra subir o referenciar archivos ajenos).
create or replace function public.photo_path_belongs_to(p_path text, p_uid uuid)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_path is not null
     and left(p_path, length(p_uid::text) + 1) = p_uid::text || '/'
     and length(p_path) <= 300
     and position('..' in p_path) = 0;
$$;

-- ---------- Evento público (para la página de bienvenida y el registro) ----------
create or replace function public.public_open_event()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id,
    'name', e.name,
    'description', e.description,
    'gift_budget', e.gift_budget,
    'delivery_date', e.delivery_date,
    'status', e.status,
    'max_photo_mb', e.max_photo_mb,
    'branches', coalesce((
      select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.name)
      from public.family_branches b
      where b.event_id = e.id and b.is_active
    ), '[]'::jsonb)
  )
  from public.events e
  where e.status = 'abierto' and e.is_demo = false
  order by e.created_at desc
  limit 1;
$$;

-- ---------- Registro de participante (solo cuentas con correo confirmado) ----------
create or replace function public.register_participant(
  p_event_id uuid,
  p_branch_id uuid,
  p_first_name text,
  p_last_name text,
  p_photo_path text,
  p_confirmed boolean
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid      uuid := public.assert_confirmed_user();
  v_status   public.event_status;
  v_email    text;
  v_first    text := trim(coalesce(p_first_name, ''));
  v_last     text := trim(coalesce(p_last_name, ''));
  v_claim_id uuid;
  v_new_id   uuid;
begin
  if not coalesce(p_confirmed, false) then
    raise exception 'Debes confirmar tu participación.' using errcode = 'P0001';
  end if;
  if char_length(v_first) < 1 or char_length(v_last) < 1 then
    raise exception 'Nombres y apellidos son obligatorios.' using errcode = 'P0001';
  end if;
  if char_length(v_first) > 60 or char_length(v_last) > 60 then
    raise exception 'Nombres y apellidos no pueden superar los 60 caracteres.' using errcode = 'P0001';
  end if;
  if not public.photo_path_belongs_to(p_photo_path, v_uid) then
    raise exception 'La fotografía no es válida. Vuelve a seleccionarla.' using errcode = 'P0001';
  end if;

  select e.status into v_status from public.events e where e.id = p_event_id;
  if v_status is null then
    raise exception 'El evento no existe.' using errcode = 'P0002';
  end if;
  if v_status <> 'abierto' then
    raise exception 'El evento no está abierto a nuevos registros.' using errcode = 'P0001';
  end if;

  if not exists (
    select 1 from public.family_branches b
    where b.id = p_branch_id and b.event_id = p_event_id and b.is_active
  ) then
    raise exception 'Selecciona una rama familiar válida.' using errcode = 'P0001';
  end if;

  select p.email into v_email from public.profiles p where p.id = v_uid;

  if exists (select 1 from public.participants p where p.event_id = p_event_id and p.user_id = v_uid) then
    raise exception 'Ya estás registrado en este evento.' using errcode = 'P0001';
  end if;

  -- Si el administrador creó un registro con ese correo y aún no tiene cuenta, se vincula.
  select p.id into v_claim_id
  from public.participants p
  where p.event_id = p_event_id and p.user_id is null and lower(p.email) = lower(v_email)
  for update;

  if v_claim_id is not null then
    update public.participants p
       set user_id = v_uid,
           branch_id = p_branch_id,
           first_name = v_first,
           last_name = v_last,
           photo_path = p_photo_path,
           participation_confirmed = true
     where p.id = v_claim_id;
    return v_claim_id;
  end if;

  if exists (select 1 from public.participants p where p.event_id = p_event_id and lower(p.email) = lower(v_email)) then
    raise exception 'Ya existe un registro con este correo en el evento.' using errcode = 'P0001';
  end if;

  insert into public.participants (
    event_id, branch_id, user_id, first_name, last_name, email,
    photo_path, approval, participation_confirmed
  ) values (
    p_event_id, p_branch_id, v_uid, v_first, v_last, v_email,
    p_photo_path, 'pendiente', true
  )
  returning id into v_new_id;

  return v_new_id;
end;
$$;

-- ---------- Actualizar la propia fotografía ----------
create or replace function public.update_my_photo(p_event_id uuid, p_photo_path text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.assert_confirmed_user();
  v_id  uuid;
begin
  if not public.photo_path_belongs_to(p_photo_path, v_uid) then
    raise exception 'La fotografía no es válida.' using errcode = 'P0001';
  end if;

  select p.id into v_id from public.participants p
  where p.event_id = p_event_id and p.user_id = v_uid
  for update;

  if v_id is null then
    raise exception 'No estás registrado en este evento.' using errcode = 'P0001';
  end if;

  -- El trigger de bloqueo impide cambios si el evento ya fue sorteado.
  update public.participants p
     set photo_path = p_photo_path,
         approval = case when p.approval = 'rechazado' then 'pendiente'::public.approval_status else p.approval end
   where p.id = v_id;
end;
$$;

-- ---------- Invitaciones personales ----------
-- El administrador genera un token aleatorio de 256 bits. Se devuelve una sola vez y solo se guarda su hash.
create or replace function public.create_invitation(p_participant_id uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_user_id  uuid;
  v_token    text;
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede crear invitaciones.' using errcode = '42501';
  end if;

  select p.event_id, p.user_id into v_event_id, v_user_id
  from public.participants p where p.id = p_participant_id;

  if v_event_id is null then
    raise exception 'El participante no existe.' using errcode = 'P0002';
  end if;
  if v_user_id is not null then
    raise exception 'Este participante ya tiene una cuenta vinculada.' using errcode = 'P0001';
  end if;

  v_token := translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');

  insert into public.invitations (event_id, participant_id, token_hash, created_by)
  values (v_event_id, p_participant_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), auth.uid());

  return v_token;
end;
$$;

-- Información pública mínima de una invitación (sin datos de sorteo).
create or replace function public.invitation_info(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inv record;
begin
  if p_token is null or char_length(p_token) < 20 or char_length(p_token) > 100 then
    return jsonb_build_object('status', 'invalido');
  end if;

  select i.used_at, i.expires_at, e.name as event_name, p.first_name, p.user_id
    into v_inv
  from public.invitations i
  join public.events e on e.id = i.event_id
  join public.participants p on p.id = i.participant_id
  where i.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex');

  if not found then
    return jsonb_build_object('status', 'invalido');
  end if;

  return jsonb_build_object(
    'status', case
      when v_inv.used_at is not null then 'usado'
      when v_inv.expires_at < now() then 'expirado'
      else 'valido' end,
    'event_name', v_inv.event_name,
    'first_name', v_inv.first_name
  );
end;
$$;

-- Vincula la cuenta actual con el participante que la invitación identifica.
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.assert_confirmed_user();
  v_inv record;
  v_p   record;
begin
  select i.* into v_inv
  from public.invitations i
  where i.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
  for update;

  if not found then
    raise exception 'La invitación no es válida.' using errcode = 'P0002';
  end if;
  if v_inv.expires_at < now() then
    raise exception 'La invitación ha expirado. Pide al administrador una nueva.' using errcode = 'P0001';
  end if;

  select p.* into v_p from public.participants p where p.id = v_inv.participant_id for update;

  if v_p.user_id is not null and v_p.user_id <> v_uid then
    raise exception 'Esta invitación ya fue utilizada por otra cuenta.' using errcode = 'P0001';
  end if;

  if v_p.user_id is null then
    if exists (select 1 from public.participants p
               where p.event_id = v_inv.event_id and p.user_id = v_uid) then
      raise exception 'Ya tienes un registro en este evento.' using errcode = 'P0001';
    end if;
    update public.participants p set user_id = v_uid where p.id = v_p.id;
  end if;

  update public.invitations i set used_at = coalesce(i.used_at, now()) where i.id = v_inv.id;

  return v_inv.event_id;
end;
$$;

-- ---------- Panel del administrador ----------
create or replace function public.admin_event_stats(p_event_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_event public.events;
begin
  if not public.is_admin() then
    raise exception 'Sin permiso para consultar estadísticas.' using errcode = '42501';
  end if;

  select e.* into v_event from public.events e where e.id = p_event_id;
  if not found then
    raise exception 'El evento no existe.' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'event', jsonb_build_object(
      'id', v_event.id,
      'name', v_event.name,
      'status', v_event.status,
      'gift_budget', v_event.gift_budget,
      'delivery_date', v_event.delivery_date,
      'prioritize_different_branches', v_event.prioritize_different_branches,
      'max_photo_mb', v_event.max_photo_mb,
      'is_demo', v_event.is_demo
    ),
    'total_participants', (select count(*) from public.participants p where p.event_id = p_event_id),
    'approved', (select count(*) from public.participants p where p.event_id = p_event_id and p.approval = 'aprobado'),
    'pending', (select count(*) from public.participants p where p.event_id = p_event_id and p.approval = 'pendiente'),
    'rejected', (select count(*) from public.participants p where p.event_id = p_event_id and p.approval = 'rechazado'),
    'with_photo', (select count(*) from public.participants p where p.event_id = p_event_id and p.photo_path is not null),
    'active_branches', (select count(*) from public.family_branches b where b.event_id = p_event_id and b.is_active),
    'draw_done', exists (select 1 from public.draws d where d.event_id = p_event_id),
    'revealed', (select count(*) from public.assignments a where a.event_id = p_event_id and a.first_revealed_at is not null),
    'not_revealed', (select count(*) from public.assignments a where a.event_id = p_event_id and a.first_revealed_at is null),
    'restrictions', (select count(*) from public.restrictions r where r.event_id = p_event_id)
                  + (select count(*) from public.family_relationships f where f.event_id = p_event_id and f.restricted)
  );
end;
$$;

create or replace function public.admin_reveal_tracker(p_event_id uuid)
returns table (
  participant_id uuid,
  full_name text,
  branch_name text,
  opened boolean,
  first_opened_at timestamptz,
  open_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Sin permiso para consultar revelaciones.' using errcode = '42501';
  end if;

  return query
  select
    p.id,
    (p.first_name || ' ' || p.last_name)::text,
    b.name::text,
    (a.first_revealed_at is not null),
    a.first_revealed_at,
    (select count(*) from public.reveal_activity r where r.participant_id = p.id and r.event_id = p.event_id)
  from public.participants p
  join public.family_branches b on b.id = p.branch_id
  left join public.assignments a on a.giver_id = p.id and a.event_id = p.event_id
  where p.event_id = p_event_id and p.approval = 'aprobado'
  order by p.first_name, p.last_name;
end;
$$;

create or replace function public.admin_event_assignments(p_event_id uuid)
returns table (
  giver_name text,
  giver_branch text,
  receiver_name text,
  receiver_branch text,
  receiver_photo_path text,
  first_opened_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede consultar los resultados completos.' using errcode = '42501';
  end if;

  return query
  select
    (g.first_name || ' ' || g.last_name)::text,
    gb.name::text,
    (r.first_name || ' ' || r.last_name)::text,
    rb.name::text,
    r.photo_path,
    a.first_revealed_at
  from public.assignments a
  join public.participants g on g.id = a.giver_id
  join public.participants r on r.id = a.receiver_id
  join public.family_branches gb on gb.id = g.branch_id
  join public.family_branches rb on rb.id = r.branch_id
  where a.event_id = p_event_id
  order by g.first_name, g.last_name;
end;
$$;

-- ---------- Sorteo: validación global y escritura atómica ----------
-- Recibe las asignaciones calculadas por la Edge Function run-draw y las valida de nuevo
-- contra los datos de la base de datos. Si algo falla, no se guarda nada.
create or replace function public.commit_draw(
  p_event_id uuid,
  p_assignments jsonb,
  p_algorithm text default 'matching-v1'
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := auth.uid();
  v_status     public.event_status;
  v_eligible   integer;
  v_received   integer;
  v_bad        integer;
  v_cross      integer;
  v_draw_id    uuid;
begin
  if not public.is_admin() then
    raise exception 'Solo el administrador puede ejecutar el sorteo.' using errcode = '42501';
  end if;

  -- Bloqueo de fila: dos sorteos simultáneos no pueden confirmarse a la vez.
  select e.status into v_status from public.events e where e.id = p_event_id for update;
  if v_status is null then
    raise exception 'El evento no existe.' using errcode = 'P0002';
  end if;
  if v_status = 'sorteado' then
    raise exception 'Este evento ya tiene un sorteo confirmado y no puede repetirse.' using errcode = 'P0001';
  end if;
  if v_status <> 'abierto' then
    raise exception 'El evento debe estar abierto para sortear.' using errcode = 'P0001';
  end if;

  select count(*) into v_eligible
  from public.participants p
  where p.event_id = p_event_id and p.approval = 'aprobado'
    and p.participation_confirmed and p.photo_path is not null;

  if v_eligible < 2 then
    raise exception 'Se necesitan al menos 2 participantes aprobados con fotografía.' using errcode = 'P0001';
  end if;
  if p_assignments is null or jsonb_typeof(p_assignments) <> 'array' then
    raise exception 'Formato de asignaciones inválido.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_assignments) <> v_eligible then
    raise exception 'El número de asignaciones no coincide con los participantes elegibles.' using errcode = 'P0001';
  end if;

  -- Cada asignación debe usar participantes elegibles y no puede ser autoasignación.
  select count(*) into v_bad
  from jsonb_to_recordset(p_assignments) as x(giver_id uuid, receiver_id uuid)
  where x.giver_id is null or x.receiver_id is null or x.giver_id = x.receiver_id
     or not exists (
          select 1 from public.participants p
          where p.id = x.giver_id and p.event_id = p_event_id and p.approval = 'aprobado'
            and p.participation_confirmed and p.photo_path is not null)
     or not exists (
          select 1 from public.participants p
          where p.id = x.receiver_id and p.event_id = p_event_id and p.approval = 'aprobado'
            and p.participation_confirmed and p.photo_path is not null);
  if v_bad > 0 then
    raise exception 'Hay asignaciones con participantes no elegibles o con autoasignación.' using errcode = 'P0001';
  end if;

  -- Exactamente un destinatario por regalador y exactamente un regalador por destinatario.
  select count(distinct x.giver_id), count(distinct x.receiver_id)
    into v_bad, v_received
  from jsonb_to_recordset(p_assignments) as x(giver_id uuid, receiver_id uuid);
  if v_bad <> v_eligible or v_received <> v_eligible then
    raise exception 'Cada participante debe tener exactamente un destinatario y no pueden repetirse.' using errcode = 'P0001';
  end if;

  -- Ninguna asignación puede violar restricciones o relaciones familiares restringidas.
  select count(*) into v_bad
  from jsonb_to_recordset(p_assignments) as x(giver_id uuid, receiver_id uuid)
  where exists (
          select 1 from public.restrictions r
          where r.event_id = p_event_id and (
               (r.giver_id = x.giver_id and r.receiver_id = x.receiver_id)
            or (r.mode = 'bidireccional' and r.giver_id = x.receiver_id and r.receiver_id = x.giver_id)))
     or exists (
          select 1 from public.family_relationships f
          where f.event_id = p_event_id and f.restricted
            and least(f.participant_a, f.participant_b) = least(x.giver_id, x.receiver_id)
            and greatest(f.participant_a, f.participant_b) = greatest(x.giver_id, x.receiver_id));
  if v_bad > 0 then
    raise exception 'Una asignación incumple una restricción configurada. Revisa las restricciones.' using errcode = 'P0001';
  end if;

  select count(*) into v_cross
  from jsonb_to_recordset(p_assignments) as x(giver_id uuid, receiver_id uuid)
  join public.participants g on g.id = x.giver_id
  join public.participants r on r.id = x.receiver_id
  where g.branch_id <> r.branch_id;

  insert into public.draws (event_id, participants_count, cross_branch_count, algorithm, created_by)
  values (p_event_id, v_eligible, v_cross, coalesce(nullif(p_algorithm, ''), 'matching-v1'), v_uid)
  returning id into v_draw_id;

  insert into public.assignments (draw_id, event_id, giver_id, receiver_id)
  select v_draw_id, p_event_id, x.giver_id, x.receiver_id
  from jsonb_to_recordset(p_assignments) as x(giver_id uuid, receiver_id uuid);

  update public.events e set status = 'sorteado' where e.id = p_event_id;

  return v_draw_id;
end;
$$;

-- ---------- Carta secreta: solo la asignación propia ----------
create or replace function public.reveal_my_assignment(p_event_id uuid)
returns table (
  event_name text,
  gift_budget numeric,
  delivery_date date,
  receiver_first_name text,
  receiver_last_name text,
  receiver_photo_path text,
  first_opened_at timestamptz
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid        uuid := public.assert_confirmed_user();
  v_event      public.events;
  v_me         public.participants;
  v_assignment public.assignments;
  v_receiver   public.participants;
begin
  select e.* into v_event from public.events e where e.id = p_event_id;
  if not found then
    raise exception 'El evento no existe.' using errcode = 'P0002';
  end if;
  if v_event.status <> 'sorteado' then
    raise exception 'El sorteo todavía no está disponible.' using errcode = 'P0001';
  end if;

  select p.* into v_me from public.participants p
  where p.event_id = p_event_id and p.user_id = v_uid;
  if not found then
    raise exception 'No estás registrado en este evento.' using errcode = 'P0001';
  end if;
  if v_me.approval <> 'aprobado' then
    raise exception 'Tu registro todavía no ha sido aprobado.' using errcode = 'P0001';
  end if;

  select a.* into v_assignment from public.assignments a
  where a.event_id = p_event_id and a.giver_id = v_me.id;
  if not found then
    raise exception 'No tienes asignación en este sorteo.' using errcode = 'P0001';
  end if;

  select p.* into v_receiver from public.participants p where p.id = v_assignment.receiver_id;

  -- Primera revelación registrada; cada apertura queda en la bitácora.
  update public.assignments a
     set first_revealed_at = coalesce(a.first_revealed_at, now())
   where a.id = v_assignment.id;

  insert into public.reveal_activity (event_id, participant_id, assignment_id)
  values (p_event_id, v_me.id, v_assignment.id);

  return query
  select
    v_event.name,
    v_event.gift_budget,
    v_event.delivery_date,
    v_receiver.first_name,
    v_receiver.last_name,
    v_receiver.photo_path,
    (select a.first_revealed_at from public.assignments a where a.id = v_assignment.id);
end;
$$;

-- ---------- Permisos de ejecución ----------
revoke execute on all functions in schema public from public;
revoke execute on all functions in schema public from anon;
revoke execute on all functions in schema public from authenticated;

grant execute on function public.public_open_event() to anon, authenticated;
grant execute on function public.invitation_info(text) to anon, authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_event_participant(uuid) to authenticated;
grant execute on function public.assert_confirmed_user() to authenticated;
grant execute on function public.register_participant(uuid, uuid, text, text, text, boolean) to authenticated;
grant execute on function public.update_my_photo(uuid, text) to authenticated;
grant execute on function public.accept_invitation(text) to authenticated;
grant execute on function public.create_invitation(uuid) to authenticated;
grant execute on function public.admin_event_stats(uuid) to authenticated;
grant execute on function public.admin_reveal_tracker(uuid) to authenticated;
grant execute on function public.admin_event_assignments(uuid) to authenticated;
grant execute on function public.commit_draw(uuid, jsonb, text) to authenticated;
grant execute on function public.reveal_my_assignment(uuid) to authenticated;
