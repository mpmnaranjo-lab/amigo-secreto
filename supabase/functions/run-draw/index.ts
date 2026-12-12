// Edge Function: ejecuta el sorteo en el servidor y lo confirma de forma atómica.
// - Solo el administrador autenticado puede invocarla.
// - El algoritmo nunca se envía al navegador. La respuesta no incluye asignaciones.
// - Si no existe una combinación válida no se guarda nada.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { bearerToken, isUuid, json, corsHeaders } from '../_shared/http.ts';
import {
  createSecureRandom,
  drawAssignments,
  validateAssignments,
  type ForbiddenPair,
} from '../_shared/draw-core.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = (Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '');
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get('APP_SECRET_KEY') ?? '');
const ATTEMPTS = 300;

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);

  const authorization = bearerToken(req);
  if (!authorization) return json({ error: 'Debes iniciar sesión como administrador.' }, 401);

  // Cliente con la sesión del usuario: las funciones SQL verifican su rol con auth.uid().
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  // Cliente de servicio: solo para lecturas internas del cálculo. Nunca sale del servidor.
  const adminClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userError } = await userClient.auth.getUser();
  if (userError || !userData.user) {
    return json({ error: 'Tu sesión no es válida. Vuelve a iniciar sesión.' }, 401);
  }

  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('role')
    .eq('id', userData.user.id)
    .maybeSingle();
  if (profileError || profile?.role !== 'admin') {
    return json({ error: 'Solo el administrador puede ejecutar el sorteo.' }, 403);
  }

  const body = await req.json().catch(() => null);
  const eventId = body?.event_id;
  if (!isUuid(eventId)) return json({ error: 'Evento no válido.' }, 400);

  const { data: event, error: eventError } = await adminClient
    .from('events')
    .select('id, status, prioritize_different_branches')
    .eq('id', eventId)
    .maybeSingle();
  if (eventError) return json({ error: 'No se pudo leer el evento.' }, 500);
  if (!event) return json({ error: 'El evento no existe.' }, 404);
  if (event.status === 'sorteado') {
    return json({ error: 'Este evento ya tiene un sorteo confirmado y no puede repetirse.' }, 409);
  }
  if (event.status !== 'abierto') {
    return json({ error: 'El evento debe estar abierto para sortear.' }, 409);
  }

  // Participantes elegibles: aprobados, con participación confirmada y fotografía.
  const { data: rows, error: participantsError } = await adminClient
    .from('participants')
    .select('id, branch_id')
    .eq('event_id', eventId)
    .eq('approval', 'aprobado')
    .eq('participation_confirmed', true)
    .not('photo_path', 'is', null);
  if (participantsError) return json({ error: 'No se pudieron leer los participantes.' }, 500);

  const participants = (rows ?? []).map((r) => ({ id: r.id as string, branchId: r.branch_id as string }));
  if (participants.length < 2) {
    return json({ error: 'Se necesitan al menos 2 participantes aprobados con fotografía.' }, 422);
  }

  // Restricciones: relaciones restringidas (ambos sentidos) y restricciones configuradas.
  const [{ data: relations, error: relError }, { data: restrictions, error: resError }] = await Promise.all([
    adminClient.from('family_relationships').select('participant_a, participant_b, restricted').eq('event_id', eventId),
    adminClient.from('restrictions').select('giver_id, receiver_id, mode').eq('event_id', eventId),
  ]);
  if (relError || resError) return json({ error: 'No se pudieron leer las restricciones.' }, 500);

  const forbidden: ForbiddenPair[] = [];
  for (const r of relations ?? []) {
    if (r.restricted) {
      forbidden.push({ giverId: r.participant_a, receiverId: r.participant_b, bidirectional: true });
    }
  }
  for (const r of restrictions ?? []) {
    forbidden.push({
      giverId: r.giver_id,
      receiverId: r.receiver_id,
      bidirectional: r.mode === 'bidireccional',
    });
  }

  const outcome = drawAssignments({
    participants,
    forbidden,
    prioritizeDifferentBranches: event.prioritize_different_branches,
    attempts: ATTEMPTS,
    random: createSecureRandom(),
  });

  if (!outcome.ok) {
    return json({ error: outcome.reason, blocked_participant_ids: outcome.blockedParticipantIds }, 422);
  }

  // Segunda verificación independiente antes de tocar la base de datos.
  const violations = validateAssignments(participants, forbidden, outcome.assignments);
  if (violations.length > 0) {
    console.error('Sorteo descartado por validación interna', violations.length);
    return json({ error: 'El sorteo no superó la validación interna. No se guardó nada.' }, 500);
  }

  // Escritura atómica: la función SQL vuelve a validar todo y guarda en una sola transacción.
  const { data: drawId, error: commitError } = await userClient.rpc('commit_draw', {
    p_event_id: eventId,
    p_assignments: outcome.assignments.map((a) => ({ giver_id: a.giverId, receiver_id: a.receiverId })),
    p_algorithm: 'matching-v1',
  });
  if (commitError) {
    return json({ error: commitError.message ?? 'No se pudo confirmar el sorteo. No se guardó nada.' }, 409);
  }

  return json({
    ok: true,
    draw_id: drawId,
    participants: participants.length,
    cross_branch_count: outcome.crossBranchCount,
    same_branch_count: outcome.sameBranchCount,
    message: 'Sorteo confirmado. El evento quedó bloqueado.',
  });
});
