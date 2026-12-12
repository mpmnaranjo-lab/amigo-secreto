import { Injectable, inject } from '@angular/core';
import { FunctionsHttpError } from '@supabase/supabase-js';
import { AuthService } from './auth.service';
import { supabase } from './supabase';
import { demoPhotoUrl, isDemoPhoto } from './validators';
import type {
  ApprovalStatus,
  AssignmentRow,
  Branch,
  EventRow,
  EventStats,
  EventStatus,
  InvitationInfo,
  LetterResult,
  Participant,
  PublicEvent,
  RelationType,
  Relationship,
  RestrictionMode,
  Restriction,
  RevealRow,
} from './models';

export const PHOTO_BUCKET = 'participant-photos';

/** Lee el mensaje de error que devuelve una Edge Function (cuerpo JSON con "error"). */
async function functionError(error: unknown): Promise<Error> {
  if (error instanceof FunctionsHttpError) {
    try {
      const body = (await error.context.json()) as { error?: string };
      if (body?.error) return new Error(body.error);
    } catch {
      /* sin cuerpo JSON */
    }
  }
  return error instanceof Error ? error : new Error('No se pudo completar la operación.');
}

function check<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
  return result.data as T;
}

/**
 * Acceso a Supabase. Toda autorización real ocurre en PostgreSQL (RLS y funciones SQL)
 * y en las Edge Functions; este servicio no decide permisos.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly auth = inject(AuthService);

  // ---------- Público ----------
  async publicOpenEvent(): Promise<PublicEvent | null> {
    return check(await supabase.rpc('public_open_event')) as PublicEvent | null;
  }

  async invitationInfo(token: string): Promise<InvitationInfo> {
    return check(await supabase.rpc('invitation_info', { p_token: token })) as InvitationInfo;
  }

  async acceptInvitation(token: string): Promise<string> {
    return check(await supabase.rpc('accept_invitation', { p_token: token })) as string;
  }

  // ---------- Participante ----------
  async myParticipation(): Promise<Participant | null> {
    const uid = this.auth.userId();
    if (!uid) return null;
    const { data, error } = await supabase
      .from('participants')
      .select('*, branch:family_branches(name)')
      .eq('user_id', uid)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return this.mapParticipant(data);
  }

  async myEvent(eventId: string): Promise<EventRow | null> {
    const { data, error } = await supabase.from('events').select('*').eq('id', eventId).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as EventRow | null) ?? null;
  }

  async registerParticipant(input: {
    eventId: string;
    branchId: string;
    firstName: string;
    lastName: string;
    photoPath: string;
  }): Promise<string> {
    return check(
      await supabase.rpc('register_participant', {
        p_event_id: input.eventId,
        p_branch_id: input.branchId,
        p_first_name: input.firstName,
        p_last_name: input.lastName,
        p_photo_path: input.photoPath,
        p_confirmed: true,
      }),
    ) as string;
  }

  async uploadPhoto(file: File): Promise<string> {
    const uid = this.auth.userId();
    if (!uid) throw new Error('Debes iniciar sesión para subir tu fotografía.');
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${uid}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
    const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, file, {
      contentType: file.type,
      upsert: false,
      cacheControl: '3600',
    });
    if (error) throw new Error(error.message);
    return path;
  }

  async updateMyPhoto(eventId: string, photoPath: string): Promise<void> {
    check(await supabase.rpc('update_my_photo', { p_event_id: eventId, p_photo_path: photoPath }));
  }

  /** Carta secreta: la Edge Function valida la sesión y devuelve solo la asignación propia. */
  async revealLetter(eventId: string): Promise<LetterResult> {
    const { data, error } = await supabase.functions.invoke('reveal-assignment', { body: { event_id: eventId } });
    if (error) throw await functionError(error);
    return data as LetterResult;
  }

  // ---------- Fotografías ----------
  /** URL para mostrar una fotografía: demostración (pública) o firmada de corta duración. */
  async photoUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    if (isDemoPhoto(path)) return demoPhotoUrl(path);
    const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrl(path, 300);
    if (error) return null;
    return data.signedUrl;
  }

  // ---------- Administración: eventos ----------
  async listEvents(): Promise<EventRow[]> {
    const { data, error } = await supabase.from('events').select('*').order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as EventRow[];
  }

  async createEvent(input: Pick<EventRow, 'name' | 'description' | 'gift_budget' | 'delivery_date' | 'prioritize_different_branches' | 'max_photo_mb'>): Promise<void> {
    const { error } = await supabase.from('events').insert({ ...input, status: 'borrador' });
    if (error) throw new Error(error.message);
  }

  async updateEvent(id: string, patch: Partial<EventRow>): Promise<void> {
    const { error } = await supabase.from('events').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async setEventStatus(id: string, status: EventStatus): Promise<void> {
    await this.updateEvent(id, { status });
  }

  async eventStats(eventId: string): Promise<EventStats> {
    return check(await supabase.rpc('admin_event_stats', { p_event_id: eventId })) as EventStats;
  }

  // ---------- Administración: ramas ----------
  async listBranches(eventId: string): Promise<Branch[]> {
    const { data, error } = await supabase.from('family_branches').select('*').eq('event_id', eventId).order('name');
    if (error) throw new Error(error.message);
    return (data ?? []) as Branch[];
  }

  async saveBranch(eventId: string, name: string, id?: string): Promise<void> {
    const result = id
      ? await supabase.from('family_branches').update({ name }).eq('id', id)
      : await supabase.from('family_branches').insert({ event_id: eventId, name });
    if (result.error) throw new Error(result.error.message);
  }

  async setBranchActive(id: string, isActive: boolean): Promise<void> {
    const { error } = await supabase.from('family_branches').update({ is_active: isActive }).eq('id', id);
    if (error) throw new Error(error.message);
  }

  // ---------- Administración: participantes ----------
  async listParticipants(eventId: string): Promise<Participant[]> {
    const { data, error } = await supabase
      .from('participants')
      .select('*, branch:family_branches(name)')
      .eq('event_id', eventId)
      .order('first_name');
    if (error) throw new Error(error.message);
    return (data ?? []).map((row) => this.mapParticipant(row) as Participant);
  }

  async createParticipant(input: {
    eventId: string;
    branchId: string;
    firstName: string;
    lastName: string;
    email: string;
    approval: ApprovalStatus;
    confirmed: boolean;
  }): Promise<void> {
    const { error } = await supabase.from('participants').insert({
      event_id: input.eventId,
      branch_id: input.branchId,
      first_name: input.firstName,
      last_name: input.lastName,
      email: input.email,
      approval: input.approval,
      participation_confirmed: input.confirmed,
    });
    if (error) throw new Error(error.message);
  }

  async updateParticipant(id: string, patch: Partial<Pick<Participant, 'first_name' | 'last_name' | 'email' | 'branch_id' | 'approval' | 'participation_confirmed'>>): Promise<void> {
    const { error } = await supabase.from('participants').update(patch).eq('id', id);
    if (error) throw new Error(error.message);
  }

  async createInvitation(participantId: string): Promise<string> {
    return check(await supabase.rpc('create_invitation', { p_participant_id: participantId })) as string;
  }

  async revealTracker(eventId: string): Promise<RevealRow[]> {
    return (check(await supabase.rpc('admin_reveal_tracker', { p_event_id: eventId })) ?? []) as RevealRow[];
  }

  // ---------- Administración: relaciones y restricciones ----------
  async listRelationships(eventId: string): Promise<Relationship[]> {
    const { data, error } = await supabase.from('family_relationships').select('*').eq('event_id', eventId);
    if (error) throw new Error(error.message);
    return (data ?? []) as Relationship[];
  }

  async saveRelationship(input: { eventId: string; a: string; b: string; relation: RelationType; restricted: boolean }): Promise<void> {
    const { error } = await supabase.from('family_relationships').insert({
      event_id: input.eventId,
      participant_a: input.a,
      participant_b: input.b,
      relation: input.relation,
      restricted: input.restricted,
    });
    if (error) throw new Error(error.message.includes('unique') ? 'Esa pareja ya tiene una relación registrada.' : error.message);
  }

  async deleteRelationship(id: string): Promise<void> {
    const { error } = await supabase.from('family_relationships').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  async listRestrictions(eventId: string): Promise<Restriction[]> {
    const { data, error } = await supabase.from('restrictions').select('*').eq('event_id', eventId);
    if (error) throw new Error(error.message);
    return (data ?? []) as Restriction[];
  }

  async saveRestriction(input: { eventId: string; giver: string; receiver: string; mode: RestrictionMode; reason: string }): Promise<void> {
    const { error } = await supabase.from('restrictions').insert({
      event_id: input.eventId,
      giver_id: input.giver,
      receiver_id: input.receiver,
      mode: input.mode,
      reason: input.reason,
    });
    if (error) throw new Error(error.message.includes('unique') ? 'Esa restricción ya existe.' : error.message);
  }

  async deleteRestriction(id: string): Promise<void> {
    const { error } = await supabase.from('restrictions').delete().eq('id', id);
    if (error) throw new Error(error.message);
  }

  // ---------- Administración: sorteo, resultados y demostración ----------
  /** Ejecuta el sorteo en el servidor. La respuesta nunca incluye asignaciones. */
  async runDraw(eventId: string): Promise<{ participants: number; cross_branch_count: number; same_branch_count: number; message: string }> {
    const { data, error } = await supabase.functions.invoke('run-draw', { body: { event_id: eventId } });
    if (error) throw await functionError(error);
    return data as { participants: number; cross_branch_count: number; same_branch_count: number; message: string };
  }

  async eventAssignments(eventId: string): Promise<AssignmentRow[]> {
    return (check(await supabase.rpc('admin_event_assignments', { p_event_id: eventId })) ?? []) as AssignmentRow[];
  }

  async demoLoad(): Promise<void> {
    check(await supabase.rpc('demo_load'));
  }

  async demoPurge(): Promise<{ events_deleted: number; participants_deleted: number }> {
    return check(await supabase.rpc('demo_purge')) as { events_deleted: number; participants_deleted: number };
  }

  private mapParticipant(row: unknown): Participant | null {
    if (!row || typeof row !== 'object') return null;
    const r = row as Participant & { branch?: { name: string } | null };
    return {
      id: r.id,
      event_id: r.event_id,
      branch_id: r.branch_id,
      user_id: r.user_id,
      first_name: r.first_name,
      last_name: r.last_name,
      email: r.email,
      photo_path: r.photo_path,
      approval: r.approval,
      participation_confirmed: r.participation_confirmed,
      is_demo: r.is_demo,
      branch_name: r.branch?.name ?? '',
    };
  }
}
