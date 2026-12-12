// Modelos de datos que la aplicación lee de Supabase (subconjunto de las columnas).

export type AppRole = 'admin' | 'participant';
export type ApprovalStatus = 'pendiente' | 'aprobado' | 'rechazado';
export type EventStatus = 'borrador' | 'abierto' | 'sorteado';
export type RelationType = 'hermanos' | 'padre_hijo' | 'conyuge' | 'otro';
export type RestrictionMode = 'bidireccional' | 'unidireccional';

export interface Profile {
  id: string;
  email: string;
  first_name: string;
  last_name: string;
  role: AppRole;
}

export interface EventRow {
  id: string;
  name: string;
  description: string;
  status: EventStatus;
  gift_budget: number | string;
  delivery_date: string | null;
  prioritize_different_branches: boolean;
  max_photo_mb: number;
  is_demo: boolean;
  created_at: string;
}

export interface PublicEvent {
  id: string;
  name: string;
  description: string;
  gift_budget: number | string;
  delivery_date: string | null;
  status: EventStatus;
  max_photo_mb: number;
  branches: Array<{ id: string; name: string }>;
}

export interface Branch {
  id: string;
  event_id: string;
  name: string;
  is_active: boolean;
}

export interface Participant {
  id: string;
  event_id: string;
  branch_id: string;
  user_id: string | null;
  first_name: string;
  last_name: string;
  email: string;
  photo_path: string | null;
  approval: ApprovalStatus;
  participation_confirmed: boolean;
  is_demo: boolean;
  branch_name?: string;
}

export interface Relationship {
  id: string;
  event_id: string;
  participant_a: string;
  participant_b: string;
  relation: RelationType;
  restricted: boolean;
}

export interface Restriction {
  id: string;
  event_id: string;
  giver_id: string;
  receiver_id: string;
  mode: RestrictionMode;
  reason: string;
}

export interface InvitationInfo {
  status: 'valido' | 'usado' | 'expirado' | 'invalido';
  event_name?: string;
  first_name?: string;
}

export interface EventStats {
  event: EventRow;
  total_participants: number;
  approved: number;
  pending: number;
  rejected: number;
  with_photo: number;
  active_branches: number;
  draw_done: boolean;
  revealed: number;
  not_revealed: number;
  restrictions: number;
}

export interface RevealRow {
  participant_id: string;
  full_name: string;
  branch_name: string;
  opened: boolean;
  first_opened_at: string | null;
  open_count: number;
}

export interface AssignmentRow {
  giver_name: string;
  giver_branch: string;
  receiver_name: string;
  receiver_branch: string;
  receiver_photo_path: string | null;
  first_opened_at: string | null;
}

export interface LetterResult {
  event_name: string;
  gift_budget: number;
  delivery_date: string | null;
  first_opened_at: string | null;
  receiver: { first_name: string; last_name: string; photo_url: string | null };
}
