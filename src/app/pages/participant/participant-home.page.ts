import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { EventRow, Participant } from '../../core/models';
import { formatDate, formatMoney } from '../../core/validators';
import { AvatarComponent } from '../../shared/avatar.component';
import { SiteHeaderComponent } from '../../shared/site-header.component';

@Component({
  selector: 'app-participant-home-page',
  imports: [RouterLink, AvatarComponent, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container">
      @if (loading()) {
        <div class="spinner" aria-label="Cargando"></div>
      } @else if (!participant()) {
        <section class="card empty-state">
          <div class="empty-state__icon" aria-hidden="true">🎁</div>
          <h2>Aún no estás registrado</h2>
          <p>Completa tu registro para participar en el intercambio.</p>
          <a routerLink="/completar-registro" class="btn btn--gold">Completar mi registro</a>
        </section>
      } @else if (participant(); as p) {
        <section class="welcome card card--gold">
          <app-avatar [path]="p.photo_path" [label]="p.first_name + ' ' + p.last_name" [size]="96" />
          <div class="welcome__text">
            <p class="muted small">Bienvenido o bienvenida</p>
            <h1>{{ p.first_name }} {{ p.last_name }}</h1>
            <p class="muted">{{ p.branch_name }}</p>
          </div>
        </section>

        <div class="grid two">
          <section class="card">
            <h3>Tu registro</h3>
            @switch (p.approval) {
              @case ('aprobado') { <span class="badge badge--ok">✓ Aprobado</span> }
              @case ('rechazado') { <span class="badge badge--danger">No aprobado</span> }
              @default { <span class="badge badge--warn">Pendiente de aprobación</span> }
            }
            <p class="muted top-gap">
              @if (p.approval === 'aprobado') {
                Estás dentro del sorteo.
              } @else if (p.approval === 'rechazado') {
                Comunícate con el administrador para revisar tu registro.
              } @else {
                El administrador revisará tu registro muy pronto.
              }
            </p>
            @if (!p.photo_path) {
              <a routerLink="/participante/perfil" class="btn btn--small btn--gold">Subir mi fotografía</a>
            }
          </section>

          <section class="card">
            <h3>Información del evento</h3>
            @if (event(); as ev) {
              <p class="event-title">{{ ev.name }}</p>
              <ul class="facts">
                <li><span>Presupuesto</span><strong>{{ money(ev.gift_budget) }}</strong></li>
                <li><span>Fecha de entrega</span><strong>{{ date(ev.delivery_date) }}</strong></li>
                <li><span>Estado</span>
                  <strong>
                    @switch (ev.status) {
                      @case ('sorteado') { El sorteo ya se realizó }
                      @case ('abierto') { Registro abierto }
                      @default { En preparación }
                    }
                  </strong>
                </li>
              </ul>
            }
          </section>
        </div>

        @if (event()?.status === 'sorteado' && p.approval === 'aprobado') {
          <section class="card reveal-cta center stack">
            <p class="ornament" aria-hidden="true">✉</p>
            <h2>Tu carta secreta te espera</h2>
            <p class="muted">Ábrela en privado cuando estés listo.</p>
            <a routerLink="/participante/carta" class="btn btn--gold">Abrir mi carta secreta</a>
          </section>
        }
      }
    </main>
  `,
  styles: `
    .welcome { display: flex; align-items: center; gap: 1.25rem; margin-top: 1rem; flex-wrap: wrap; }
    .welcome__text h1 { font-size: clamp(1.6rem, 4vw, 2.2rem); margin: 0.1rem 0; }
    .grid.two { display: grid; gap: 1rem; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); margin-top: 1rem; }
    .top-gap { margin-top: 0.8rem; }
    .event-title { font-family: var(--font-title); font-size: 1.35rem; color: var(--wine); font-weight: 600; margin: 0 0 0.6rem; }
    .facts { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.6rem; }
    .facts li { display: flex; justify-content: space-between; gap: 1rem; border-bottom: 1px dashed var(--line); padding-bottom: 0.5rem; }
    .facts span { color: var(--muted); }
    .reveal-cta { margin-top: 1rem; }
    .ornament { color: var(--gold); letter-spacing: 0.5em; margin: 0; }
  `,
})
export class ParticipantHomePage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly feedback = inject(FeedbackService);
  readonly loading = signal(true);
  readonly participant = signal<Participant | null>(null);
  readonly event = signal<EventRow | null>(null);
  readonly money = formatMoney;
  readonly date = formatDate;

  async ngOnInit(): Promise<void> {
    await this.auth.initialized;
    try {
      const p = await this.api.myParticipation();
      this.participant.set(p);
      if (p) this.event.set(await this.api.myEvent(p.event_id));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }
}
