import { Component, OnInit, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { Router } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { InvitationInfo } from '../../core/models';
import { SiteHeaderComponent } from '../../shared/site-header.component';

@Component({
  selector: 'app-invitation-page',
  imports: [RouterLink, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container container--narrow">
      <section class="card center stack">
        <p class="ornament" aria-hidden="true">✦ ✦ ✦</p>
        @if (loading()) {
          <div class="spinner" aria-label="Verificando invitación"></div>
        } @else if (info(); as i) {
          @if (i.status === 'valido') {
            <h1>Hola{{ i.first_name ? ', ' + i.first_name : '' }}</h1>
            <p class="lead">Te invitaron a <strong>{{ i.event_name }}</strong>.</p>
            @if (auth.isLoggedIn()) {
              <p class="muted">Vincula tu cuenta para continuar con tu registro.</p>
              <button class="btn btn--gold btn--block" type="button" (click)="link()" [disabled]="busy()">
                {{ busy() ? 'Vinculando…' : 'Vincular mi cuenta' }}
              </button>
            } @else {
              <p class="muted">Ingresa o crea tu cuenta para continuar.</p>
              <div class="btn-group center-group">
                <a class="btn btn--gold" routerLink="/registro" [queryParams]="{ returnUrl: returnUrl() }">Crear cuenta</a>
                <a class="btn btn--ghost" routerLink="/ingresar" [queryParams]="{ returnUrl: returnUrl() }">Ya tengo cuenta</a>
              </div>
            }
          } @else if (i.status === 'usado') {
            <h2>Esta invitación ya fue usada</h2>
            <p class="muted">Si eres tú, ingresa con la cuenta que la utilizó.</p>
            <a routerLink="/ingresar" class="btn btn--ghost">Ingresar</a>
          } @else if (i.status === 'expirado') {
            <h2>La invitación expiró</h2>
            <p class="muted">Pide al administrador que te envíe una nueva.</p>
          } @else {
            <h2>Invitación no válida</h2>
            <p class="muted">Revisa el enlace o pide uno nuevo al administrador.</p>
            <a routerLink="/" class="btn btn--ghost">Volver al inicio</a>
          }
        }
      </section>
    </main>
  `,
  styles: `
    .ornament { color: var(--gold); letter-spacing: 0.5em; margin: 0; }
    .center-group { justify-content: center; }
  `,
})
export class InvitationPage implements OnInit {
  readonly token = input.required<string>();

  private readonly api = inject(ApiService);
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly info = signal<InvitationInfo | null>(null);

  returnUrl(): string {
    return `/invitacion/${encodeURIComponent(this.token())}`;
  }

  async ngOnInit(): Promise<void> {
    await this.auth.initialized;
    try {
      this.info.set(await this.api.invitationInfo(this.token()));
    } catch {
      this.info.set({ status: 'invalido' });
    } finally {
      this.loading.set(false);
    }
  }

  async link(): Promise<void> {
    this.busy.set(true);
    try {
      await this.api.acceptInvitation(this.token());
      this.feedback.success('¡Cuenta vinculada! Ahora sube tu fotografía para completar tu registro.');
      await this.router.navigateByUrl('/participante/perfil');
    } catch (e) {
      const message = errorMessage(e);
      this.feedback.error(message);
      if (/Ya tienes un registro/.test(message)) await this.router.navigateByUrl('/participante');
    } finally {
      this.busy.set(false);
    }
  }
}
