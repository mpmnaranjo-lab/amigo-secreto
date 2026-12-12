// Edge Function: devuelve la carta secreta del participante autenticado.
// - La asignación se obtiene con reveal_my_assignment(), que solo devuelve la fila propia.
// - La fotografía del destinatario se entrega mediante una URL firmada de corta duración (120 s).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { bearerToken, isUuid, json, corsHeaders } from '../_shared/http.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') ?? '';
const SUPABASE_ANON_KEY = (Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY') ?? '');
const SUPABASE_SERVICE_ROLE_KEY = (Deno.env.get('APP_SECRET_KEY') ?? '');
const PHOTO_BUCKET = 'participant-photos';
const SIGNED_URL_SECONDS = 120;

interface RevealRow {
  event_name: string;
  gift_budget: number | string;
  delivery_date: string | null;
  receiver_first_name: string;
  receiver_last_name: string;
  receiver_photo_path: string | null;
  first_opened_at: string | null;
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método no permitido.' }, 405);

  const authorization = bearerToken(req);
  if (!authorization) return json({ error: 'Debes iniciar sesión para abrir tu carta.' }, 401);

  const body = await req.json().catch(() => null);
  const eventId = body?.event_id;
  if (!isUuid(eventId)) return json({ error: 'Evento no válido.' }, 400);

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await userClient.rpc('reveal_my_assignment', { p_event_id: eventId });
  if (error) {
    const status = error.code === '28000' ? 401 : 403;
    return json({ error: error.message ?? 'No se pudo abrir la carta.' }, status);
  }

  const row = (Array.isArray(data) ? data[0] : data) as RevealRow | undefined;
  if (!row) return json({ error: 'No se encontró tu asignación.' }, 404);

  let photoUrl: string | null = null;
  if (row.receiver_photo_path) {
    if (row.receiver_photo_path.startsWith('demo/')) {
      // Fotografías de demostración: archivos públicos incluidos en la aplicación.
      photoUrl = `/${row.receiver_photo_path}`;
    } else {
      const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data: signed, error: signError } = await adminClient.storage
        .from(PHOTO_BUCKET)
        .createSignedUrl(row.receiver_photo_path, SIGNED_URL_SECONDS);
      if (signError || !signed) {
        return json({ error: 'No se pudo cargar la fotografía. Intenta de nuevo.' }, 500);
      }
      photoUrl = signed.signedUrl;
    }
  }

  return json({
    event_name: row.event_name,
    gift_budget: Number(row.gift_budget),
    delivery_date: row.delivery_date,
    first_opened_at: row.first_opened_at,
    receiver: {
      first_name: row.receiver_first_name,
      last_name: row.receiver_last_name,
      photo_url: photoUrl,
    },
  });
});
