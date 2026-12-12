import { Component, effect, inject, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AdminContext, statusLabel } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { EventStats } from '../../core/models';
import { formatDate, formatMoney } from '../../core/validators';

@Component({
  selector: 'app-dashboard-page',
  imports: [RouterLink],
  template: `
    <div class="page-title">
      <div>
        <h1>Panel</h1>
        <p class="lead">Resumen del evento seleccionado.</p>
      </div>
      @if (stats(); as s) {
        <span class="badge" [class.badge--ok]="s.event.status === 'abierto'" [class.badge--gold]="s.event.status === 'sorteado'">
          {{ statusText(s.event.status) }}
        </span>
      }
    </div>

    @if (loading()) {
      <div class="spinner" aria-label="Cargando estadísticas"></div>
    } @else if (!ctx.eventId()) {
      <section class="card empty-state">
        <div class="empty-state__icon" aria-hidden="true">🎄</div>
        <h2>Crea tu primer evento</h2>
        <p>Define el presupuesto, la fecha de entrega y abre el registro.</p>
        <a routerLink="/admin/eventos" class="btn">Crear evento</a>
      </section>
    } @else if (stats(); as s) {
      <section class="grid">
        <article class="card stat"><div class="stat__value">{{ s.total_participants }}</div><div class="stat__label">Participantes</div></article>
        <article class="card stat"><div class="stat__value">{{ s.approved }}</div><div class="stat__label">Aprobados</div></article>
        <article class="card stat"><div class="stat__value">{{ s.pending }}</div><div class="stat__label">Pendientes</div></article>
        <article class="card stat"><div class="stat__value">{{ s.active_branches }}</div><div class="stat__label">Ramas familiares</div></article>
        <article class="card stat"><div class="stat__value">{{ s.with_photo }}</div><div class="stat__label">Con fotografía</div></article>
        <article class="card stat"><div class="stat__value">{{ s.restrictions }}</div><div class="stat__label">Restricciones activas</div></article>
      </section>

      <section class="grid second">
        <article class="card">
          <h3>Presupuesto</h3>
          <p class="big">{{ money(s.event.gift_budget) }}</p>
          <p class="muted small">Por regalo</p>
        </article>
        <article class="card">
          <h3>Fecha de entrega</h3>
          <p class="big">{{ date(s.event.delivery_date) }}</p>
        </article>
        <article class="card">
          <h3>Estado del sorteo</h3>
          @if (s.draw_done) { <span class="badge badge--gold">Realizado y bloqueado</span> }
          @else { <span class="badge badge--warn">Pendiente</span> }
          <p class="muted small top-gap">Cartas abiertas: <strong>{{ s.revealed }}</strong> · Sin abrir: <strong>{{ s.not_revealed }}</strong></p>
        </article>
      </section>

      <section class="grid actions-grid">
        <a routerLink="/admin/participantes" class="card action"><strong>Revisar participantes</strong><span class="muted small">Aprueba o rechaza registros</span></a>
        <a routerLink="/admin/sorteo" class="card action"><strong>Ir al sorteo</strong><span class="muted small">Configura y ejecuta el sorteo</span></a>
        <a routerLink="/admin/revelaciones" class="card action"><strong>Seguimiento de cartas</strong><span class="muted small">Quién ya descubrió a su amigo secreto</span></a>
      </section>
    }

    <section class="card demo">
      <div>
        <h3>Datos de demostración</h3>
        <p class="muted small">Carga un evento DEMO con ramas y participantes ficticios para probar el sorteo. Se puede eliminar en cualquier momento sin tocar datos reales.</p>
      </div>
      <div class="btn-group">
        <button type="button" class="btn btn--ghost btn--small" (click)="loadDemo()" [disabled]="busy()">Cargar demostración</button>
        <button type="button" class="btn btn--danger btn--small" (click)="purgeDemo()" [disabled]="busy()">Eliminar demostración</button>
      </div>
    </section>
  `,
  styles: `
    .big { font-family: var(--font-title); font-size: 1.8rem; color: var(--wine); font-weight: 700; margin: 0.2rem 0; }
    .second { margin-top: 1rem; }
    .actions-grid { margin-top: 1rem; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
    .action { text-decoration: none; color: var(--ink); display: grid; gap: 0.3rem; transition: transform .15s; }
    .action:hover { transform: translateY(-2px); }
    .top-gap { margin-top: 0.6rem; }
    .demo { margin-top: 1.5rem; display: flex; flex-wrap: wrap; justify-content: space-between; gap: 1rem; align-items: center; border-style: dashed; }
    .demo h3 { margin-bottom: 0.2rem; }
    .demo p { margin: 0; max-width: 560px; }
  `,
})
export class DashboardPage {
  readonly ctx = inject(AdminContext);
  private readonly api = inject(ApiService);
  private readonly feedback = inject(FeedbackService);

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly stats = signal<EventStats | null>(null);
  readonly money = formatMoney;
  readonly date = formatDate;

  constructor() {
    effect(() => {
      const id = this.ctx.eventId();
      untracked(() => void this.load(id));
    });
  }

  statusText(status: EventStats['event']['status']): string {
    return statusLabel(status);
  }

  async load(id: string | null): Promise<void> {
    if (!id) {
      this.stats.set(null);
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    try {
      this.stats.set(await this.api.eventStats(id));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async loadDemo(): Promise<void> {
    const ok = await this.feedback.confirm({
      title: 'Cargar datos de demostración',
      message: 'Se creará un evento DEMO con datos ficticios. No se modificará ningún dato real.',
      confirmLabel: 'Cargar',
    });
    if (!ok) return;
    this.busy.set(true);
    try {
      await this.api.demoLoad();
      await this.ctx.refresh();
      this.feedback.success('Datos de demostración cargados.');
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async purgeDemo(): Promise<void> {
    const ok = await this.feedback.confirm({
      title: 'Eliminar datos de demostración',
      message: 'Se eliminarán solo los eventos y participantes marcados como DEMO. Esta acción no se puede deshacer.',
      confirmLabel: 'Eliminar',
      danger: true,
    });
    if (!ok) return;
    this.busy.set(true);
    try {
      const r = await this.api.demoPurge();
      await this.ctx.refresh();
      this.feedback.success(`Demostración eliminada: ${r.events_deleted} evento(s), ${r.participants_deleted} participante(s).`);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
