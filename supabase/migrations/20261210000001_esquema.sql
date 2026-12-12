-- =====================================================================
-- Amigo Secreto Familiar · 0001 · Esquema base
-- Tablas, tipos, claves foráneas, restricciones UNIQUE, índices,
-- triggers de fechas y bloqueo de eventos sorteados.
-- Requiere: Supabase (esquemas auth y storage, extensión pgcrypto en "extensions").
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------- Tipos ----------
create type public.app_role as enum ('admin', 'participant');
create type public.approval_status as enum ('pendiente', 'aprobado', 'rechazado');
create type public.event_status as enum ('borrador', 'abierto', 'sorteado');
create type public.relation_type as enum ('hermanos', 'padre_hijo', 'conyuge', 'otro');
create type public.restriction_mode as enum ('bidireccional', 'unidireccional');

-- ---------- Perfiles (1 por usuario de Supabase Auth) ----------
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null default '',
  first_name  text not null default '',
  last_name   text not null default '',
  role        public.app_role not null default 'participant',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---------- Eventos ----------
create table public.events (
  id                            uuid primary key default gen_random_uuid(),
  name                          text not null check (char_length(trim(name)) between 3 and 120),
  description                   text not null default '' check (char_length(description) <= 1000),
  status                        public.event_status not null default 'borrador',
  gift_budget                   numeric(10, 2) not null default 0 check (gift_budget >= 0),
  delivery_date                 date,
  prioritize_different_branches boolean not null default true,
  max_photo_mb                  integer not null default 5 check (max_photo_mb between 1 and 10),
  is_demo                       boolean not null default false,
  created_by                    uuid references auth.users (id) on delete set null,
  created_at                    timestamptz not null default now(),
  updated_at                    timestamptz not null default now()
);

-- ---------- Ramas familiares (identificador propio, no apellidos) ----------
create table public.family_branches (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events (id) on delete cascade,
  name        text not null check (char_length(trim(name)) between 2 and 80),
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint family_branches_name_per_event unique (event_id, name),
  constraint family_branches_id_event_key unique (id, event_id)
);
create index family_branches_event_idx on public.family_branches (event_id);

-- ---------- Participantes ----------
create table public.participants (
  id                       uuid primary key default gen_random_uuid(),
  event_id                 uuid not null references public.events (id) on delete cascade,
  branch_id                uuid not null,
  user_id                  uuid references auth.users (id) on delete set null,
  first_name               text not null check (char_length(trim(first_name)) between 1 and 60),
  last_name                text not null check (char_length(trim(last_name)) between 1 and 60),
  email                    text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  photo_path               text,
  approval                 public.approval_status not null default 'pendiente',
  participation_confirmed  boolean not null default false,
  is_demo                  boolean not null default false,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint participants_branch_same_event
    foreign key (branch_id, event_id) references public.family_branches (id, event_id),
  constraint participants_user_once_per_event unique (event_id, user_id),
  constraint participants_id_event_key unique (id, event_id)
);
create unique index participants_email_per_event_idx on public.participants (event_id, lower(email));
create index participants_event_idx on public.participants (event_id);
create index participants_branch_idx on public.participants (branch_id);
create index participants_user_idx on public.participants (user_id);

-- ---------- Relaciones familiares (hermanos, padres/hijos, cónyuges, otros) ----------
create table public.family_relationships (
  id             uuid primary key default gen_random_uuid(),
  event_id       uuid not null references public.events (id) on delete cascade,
  participant_a  uuid not null,
  participant_b  uuid not null,
  relation       public.relation_type not null,
  restricted     boolean not null default true,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint family_relationships_a_fk foreign key (participant_a, event_id)
    references public.participants (id, event_id) on delete cascade,
  constraint family_relationships_b_fk foreign key (participant_b, event_id)
    references public.participants (id, event_id) on delete cascade,
  constraint family_relationships_distinct check (participant_a <> participant_b)
);
-- Un mismo par (sin importar el orden) solo puede registrarse una vez por evento.
create unique index family_relationships_pair_idx on public.family_relationships (
  event_id, least(participant_a, participant_b), greatest(participant_a, participant_b)
);
create index family_relationships_event_idx on public.family_relationships (event_id);

-- ---------- Restricciones (bidireccionales por defecto, o dirigidas) ----------
create table public.restrictions (
  id           uuid primary key default gen_random_uuid(),
  event_id     uuid not null references public.events (id) on delete cascade,
  giver_id     uuid not null,
  receiver_id  uuid not null,
  mode         public.restriction_mode not null default 'bidireccional',
  reason       text not null default '' check (char_length(reason) <= 200),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint restrictions_giver_fk foreign key (giver_id, event_id)
    references public.participants (id, event_id) on delete cascade,
  constraint restrictions_receiver_fk foreign key (receiver_id, event_id)
    references public.participants (id, event_id) on delete cascade,
  constraint restrictions_distinct check (giver_id <> receiver_id),
  constraint restrictions_unique_pair unique (event_id, giver_id, receiver_id)
);
create index restrictions_event_idx on public.restrictions (event_id);

-- ---------- Invitaciones personales (solo se guarda el hash del token) ----------
create table public.invitations (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references public.events (id) on delete cascade,
  participant_id  uuid not null,
  token_hash      text not null unique check (char_length(token_hash) = 64),
  created_by      uuid references auth.users (id) on delete set null,
  expires_at      timestamptz not null default (now() + interval '30 days'),
  used_at         timestamptz,
  created_at      timestamptz not null default now(),
  constraint invitations_participant_fk foreign key (participant_id, event_id)
    references public.participants (id, event_id) on delete cascade
);
create index invitations_event_idx on public.invitations (event_id);
create index invitations_participant_idx on public.invitations (participant_id);

-- ---------- Sorteo (un único sorteo confirmado por evento) ----------
create table public.draws (
  id                  uuid primary key default gen_random_uuid(),
  event_id            uuid not null unique references public.events (id) on delete cascade,
  participants_count  integer not null check (participants_count >= 2),
  cross_branch_count  integer not null default 0 check (cross_branch_count >= 0),
  algorithm           text not null default 'matching-v1',
  created_by          uuid references auth.users (id) on delete set null,
  created_at          timestamptz not null default now()
);

-- ---------- Asignaciones (un regalador = un destinatario; un destinatario = un regalador) ----------
create table public.assignments (
  id                 uuid primary key default gen_random_uuid(),
  draw_id            uuid not null references public.draws (id) on delete cascade,
  event_id           uuid not null references public.events (id) on delete cascade,
  giver_id           uuid not null,
  receiver_id        uuid not null,
  first_revealed_at  timestamptz,
  created_at         timestamptz not null default now(),
  constraint assignments_giver_fk foreign key (giver_id, event_id)
    references public.participants (id, event_id) on delete cascade,
  constraint assignments_receiver_fk foreign key (receiver_id, event_id)
    references public.participants (id, event_id) on delete cascade,
  constraint assignments_no_self check (giver_id <> receiver_id),
  constraint assignments_one_per_giver unique (event_id, giver_id),
  constraint assignments_one_per_receiver unique (event_id, receiver_id)
);
create index assignments_draw_idx on public.assignments (draw_id);

-- ---------- Actividad de apertura de cartas ----------
create table public.reveal_activity (
  id              uuid primary key default gen_random_uuid(),
  event_id        uuid not null references public.events (id) on delete cascade,
  participant_id  uuid not null,
  assignment_id   uuid not null references public.assignments (id) on delete cascade,
  revealed_at     timestamptz not null default now(),
  constraint reveal_activity_participant_fk foreign key (participant_id, event_id)
    references public.participants (id, event_id) on delete cascade
);
create index reveal_activity_event_participant_idx on public.reveal_activity (event_id, participant_id);

-- =====================================================================
-- Triggers
-- =====================================================================

-- Fechas de actualización
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger events_set_updated_at before update on public.events
  for each row execute function public.set_updated_at();
create trigger family_branches_set_updated_at before update on public.family_branches
  for each row execute function public.set_updated_at();
create trigger participants_set_updated_at before update on public.participants
  for each row execute function public.set_updated_at();
create trigger family_relationships_set_updated_at before update on public.family_relationships
  for each row execute function public.set_updated_at();
create trigger restrictions_set_updated_at before update on public.restrictions
  for each row execute function public.set_updated_at();

-- Crear el perfil al registrarse. El rol SIEMPRE es 'participant'; nunca se toma de los metadatos.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, first_name, last_name, role)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(new.raw_user_meta_data ->> 'first_name', ''), 60),
    left(coalesce(new.raw_user_meta_data ->> 'last_name', ''), 60),
    'participant'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Un evento sorteado queda bloqueado: no se pueden alterar participantes, ramas, relaciones ni restricciones.
-- Solo el procedimiento de borrado de demostración puede saltarse el bloqueo (ver 0004).
create or replace function public.guard_event_lock()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_event_id uuid;
  v_status   public.event_status;
begin
  if coalesce(current_setting('app.allow_demo_purge', true), '') = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    v_event_id := old.event_id;
  else
    v_event_id := new.event_id;
  end if;

  select e.status into v_status from public.events e where e.id = v_event_id;

  if v_status = 'sorteado' then
    raise exception 'El evento está bloqueado porque el sorteo ya fue confirmado.'
      using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create trigger family_branches_event_lock
  before insert or update or delete on public.family_branches
  for each row execute function public.guard_event_lock();
create trigger participants_event_lock
  before insert or update or delete on public.participants
  for each row execute function public.guard_event_lock();
create trigger family_relationships_event_lock
  before insert or update or delete on public.family_relationships
  for each row execute function public.guard_event_lock();
create trigger restrictions_event_lock
  before insert or update or delete on public.restrictions
  for each row execute function public.guard_event_lock();

-- Un evento sorteado no puede volver a un estado anterior.
create or replace function public.guard_event_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'sorteado' and new.status <> 'sorteado' then
    raise exception 'Un evento con sorteo confirmado no puede cambiar de estado.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger events_status_guard
  before update on public.events
  for each row execute function public.guard_event_status();

-- Reglas de aprobación: sin fotografía no se puede aprobar; el rol 'pendiente' es el inicial.
create or replace function public.participant_rules()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.approval = 'aprobado' and (new.photo_path is null or new.photo_path = '') then
    raise exception 'No se puede aprobar a un participante sin fotografía.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger participants_rules
  before insert or update on public.participants
  for each row execute function public.participant_rules();
