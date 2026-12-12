import { Injectable, computed, signal } from '@angular/core';
import type { Session } from '@supabase/supabase-js';
import { isConfigured, supabase } from './supabase';
import type { Profile } from './models';
import { normalizeEmail } from './validators';

@Injectable({ providedIn: 'root' })
export class AuthService {
  readonly session = signal<Session | null>(null);
  readonly profile = signal<Profile | null>(null);
  readonly isLoggedIn = computed(() => !!this.session());
  readonly isAdmin = computed(() => this.profile()?.role === 'admin');
  readonly userId = computed(() => this.session()?.user.id ?? null);

  /** Se resuelve cuando ya se leyó la sesión y el perfil guardados en el navegador. */
  readonly initialized: Promise<void>;

  constructor() {
    if (!isConfigured) {
      this.initialized = Promise.resolve();
      return;
    }

    this.initialized = supabase.auth.getSession().then(async ({ data }) => {
      this.session.set(data.session);
      await this.loadProfile();
    });

    supabase.auth.onAuthStateChange((_event, session) => {
      this.session.set(session);
      void this.loadProfile();
    });
  }

  async loadProfile(): Promise<void> {
    const uid = this.session()?.user.id;
    if (!uid) {
      this.profile.set(null);
      return;
    }
    const { data } = await supabase
      .from('profiles')
      .select('id, email, first_name, last_name, role')
      .eq('id', uid)
      .maybeSingle();
    this.profile.set((data as Profile | null) ?? null);
  }

  async signIn(email: string, password: string): Promise<void> {
    const { error } = await supabase.auth.signInWithPassword({ email: normalizeEmail(email), password });
    if (error) throw error;
    await this.loadProfile();
  }

  /** Crea la cuenta. Devuelve true si ya hay sesión (no requiere confirmación de correo). */
  async signUp(email: string, password: string, firstName: string, lastName: string): Promise<boolean> {
    const { data, error } = await supabase.auth.signUp({
      email: normalizeEmail(email),
      password,
      options: {
        data: { first_name: firstName, last_name: lastName },
        emailRedirectTo: `${window.location.origin}/ingresar`,
      },
    });
    if (error) throw error;
    if (data.session) {
      this.session.set(data.session);
      await this.loadProfile();
      return true;
    }
    return false;
  }

  async signOut(): Promise<void> {
    await supabase.auth.signOut();
    this.session.set(null);
    this.profile.set(null);
  }
}
