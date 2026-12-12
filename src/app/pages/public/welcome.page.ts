import { Component, inject, signal, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { SiteHeaderComponent } from '../../shared/site-header.component';
import { environment } from '../../../environments/environment';
import { formatDate, formatMoney } from '../../core/validators';
import type { PublicEvent } from '../../core/models';

@Component({
  selector: 'app-welcome-page',
  imports: [RouterLink, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container">
      <section class="card card--gold center hero">
        <p class="ornament" aria-hidden="true">✦ ✦ ✦</p>
        <h1>{{ appName }}</h1>
        <p class="lead">Regalos con sorteo justo, privado y automático para toda la familia.</p>

        @if (loading()) {
          <div class="spinner" aria-label="Cargando"></div>
        } @else if (event(); as ev) {
          <p class="event-name">{{ ev.name }}</p>
          <div class="grid facts">
            <div class="card stat"><div class="stat__value">{{ money(ev.gift_budget) }}</div><div class="stat__label">Presupuesto por regalo</div></div>
            <div class="card stat"><div class="stat__value stat__value--small">{{ date(ev.delivery_date) }}</div><div class="stat__label">Fecha de entrega</div></div>
            <div class="card stat"><div class="stat__value">{{ ev.branches.length }}</div><div class="stat__label">Ramas familiares</div></div>
          </div>
          @if (ev.description) { <p class="muted description">{{ ev.description }}</p> }
          <div class="btn-group actions">
            <a routerLink="/registro" class="btn btn--gold">Quiero participar</a>
            <a routerLink="/ingresar" class="btn btn--ghost">Ya tengo cuenta</a>
          </div>
        } @else {
          <p class="muted">Por ahora no hay un evento abierto a registros.</p>
          <div class="btn-group actions">
            <a routerLink="/ingresar" class="btn btn--ghost">Ingresar</a>
          </div>
        }
      </section>

      <section class="grid steps" aria-label="Cómo funciona">
        <article class="card"><h3>1 · Regístrate</h3><p class="muted">Crea tu cuenta, elige tu rama familiar y sube tu fotografía.</p></article>
        <article class="card"><h3>2 · Sorteo</h3><p class="muted">El administrador aprueba registros y realiza el sorteo en un solo paso seguro.</p></article>
        <article class="card"><h3>3 · Carta secreta</h3><p class="muted">Abre tu sobre privado y descubre a quién le toca regalar.</p></article>
      </section>
    </main>
  `,
  styles: `
    .hero { margin-top: 1rem; }
    .ornament { color: var(--gold); letter-spacing: 0.6em; margin: 0 0 0.5rem; }
    .event-name { font-family: var(--font-title); font-size: 1.5rem; color: var(--wine); font-weight: 600; }
    .facts { margin: 1.5rem 0 1rem; text-align: left; }
    .stat__value--small { font-size: 1.4rem; }
    .description { max-width: 560px; margin-inline: auto; }
    .actions { justify-content: center; margin-top: 1.2rem; }
    .steps { margin-top: 1.5rem; }
    .steps h3 { font-size: 1.15rem; }
  `,
})
export class WelcomePage implements OnInit {
  private readonly api = inject(ApiService);
  readonly appName = environment.appName;
  readonly loading = signal(true);
  readonly event = signal<PublicEvent | null>(null);
  readonly money = formatMoney;
  readonly date = formatDate;

  async ngOnInit(): Promise<void> {
    try {
      this.event.set(await this.api.publicOpenEvent());
    } catch {
      this.event.set(null);
    } finally {
      this.loading.set(false);
    }
  }
}
