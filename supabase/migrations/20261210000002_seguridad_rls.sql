-- =====================================================================
-- Amigo Secreto Familiar · 0002 · Seguridad: RLS, permisos y almacenamiento privado
-- Principio: por defecto NADIE puede leer ni escribir. Cada política concede lo mínimo.
-- Las asignaciones nunca se exponen a participantes por tabla: solo mediante
-- reveal_my_assignment(), que devuelve únicamente la asignación del propio usuario.
-- =====================================================================

-- ---------- Funciones auxiliares de autorización ----------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.role = 'admin'
  );
$$;

create or replace function public.is_event_participant(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.participants p
    where p.event_id = p_event_id and p.user_id = auth.uid()
  );
$$;

-- ---------- Activar RLS en todas las tablas de negocio ----------
alter table public.profiles             enable row level security;
alter table public.events               enable row level security;
alter table public.family_branches      enable row level security;
alter table public.participants         enable row level security;
alter table public.family_relationships enable row level security;
alter table public.restrictions         enable row level security;
alter table public.invitations          enable row level security;
alter table public.draws                enable row level security;
alter table public.assignments          enable row level security;
alter table public.reveal_activity      enable row level security;

-- ---------- profiles ----------
-- Cada usuario ve su perfil; el administrador ve y gestiona todos. Nadie inserta/borra desde el cliente.
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy profiles_admin_update on public.profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- events ----------
create policy events_select on public.events for select to authenticated
  using (public.is_admin() or public.is_event_participant(id));
create policy events_admin_write on public.events for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- family_branches ----------
create policy family_branches_select on public.family_branches for select to authenticated
  using (public.is_admin() or public.is_event_participant(event_id));
create policy family_branches_admin_write on public.family_branches for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- participants ----------
-- Un participante solo ve su propio registro. No ve a los demás.
create policy participants_select on public.participants for select to authenticated
  using (public.is_admin() or user_id = auth.uid());
create policy participants_admin_write on public.participants for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- family_relationships / restrictions / invitations ----------
create policy family_relationships_admin on public.family_relationships for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy restrictions_admin on public.restrictions for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy invitations_admin on public.invitations for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- ---------- draws / assignments / reveal_activity ----------
-- Solo lectura para el administrador. Las escrituras las hacen funciones SQL o Edge Functions.
create policy draws_admin_select on public.draws for select to authenticated
  using (public.is_admin());
create policy assignments_admin_select on public.assignments for select to authenticated
  using (public.is_admin());
create policy reveal_activity_admin_select on public.reveal_activity for select to authenticated
  using (public.is_admin());

-- ---------- Permisos de rol (defensa en profundidad además de RLS) ----------
revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
grant select, insert, update, delete on public.profiles, public.events, public.family_branches,
  public.participants, public.family_relationships, public.restrictions, public.invitations
  to authenticated;
grant select on public.draws, public.assignments, public.reveal_activity to authenticated;
-- Nunca se permite al cliente borrar sorteos, asignaciones ni actividad.
revoke delete on public.profiles from authenticated;

-- ---------- Almacenamiento privado de fotografías ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'participant-photos',
  'participant-photos',
  false,
  10485760,  -- 10 MB máximo global; el límite por evento se valida en la aplicación
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- Cada usuario sube y administra solo dentro de su carpeta: <auth.uid()>/archivo.ext
create policy participant_photos_insert_own on storage.objects for insert to authenticated
  with check (
    bucket_id = 'participant-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy participant_photos_select_own_or_admin on storage.objects for select to authenticated
  using (
    bucket_id = 'participant-photos'
    and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin())
  );

create policy participant_photos_update_own on storage.objects for update to authenticated
  using (bucket_id = 'participant-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'participant-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy participant_photos_delete_own on storage.objects for delete to authenticated
  using (bucket_id = 'participant-photos' and (storage.foldername(name))[1] = auth.uid()::text);
