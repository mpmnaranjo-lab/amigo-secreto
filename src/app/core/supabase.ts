import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { environment } from '../../environments/environment';

/** true cuando el proyecto de Supabase está configurado en .env. */
export const isConfigured: boolean = environment.isConfigured;

// Si no hay configuración se usa un host de marcador para que la app arranque y muestre el aviso.
export const supabase: SupabaseClient = createClient(
  isConfigured ? environment.supabaseUrl : 'https://configura-tu-proyecto.supabase.co',
  isConfigured ? environment.supabaseAnonKey : 'configura-tu-clave-anon-en-env',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
      flowType: 'pkce',
    },
  },
);
