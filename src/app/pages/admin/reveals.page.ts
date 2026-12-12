import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { AdminContext } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { RevealRow } from '../../core/models';
import { formatDate } from '../../core/validators';

@Component({
  selector: 'app-reveals-page',
  template: `
    <div class="page-title">
      <div>
        <h1>Revelaciones</h1>
        <p class="lead">Seguimiento de quién ya abrió su carta secreta. No muestra a quién le tocó cada persona.</p>
      </div>
    </div>

    @if (!ctx.eventId()) {
      <section class="card empty-state"><p>Primero selecciona un evento.</p></section>
    } @else if (loading()) {
      <div class="spinner" aria-label="Cargando"></div>
    } @else {
      <div class="stats">
        <div class="stat"><span class="stat__value">{{ rows().length }}</span><span class="stat__label">Participantes</span></div>
        <div class="stat"><span class="stat__value">{{ openedCount() }}</span><span class="stat__label">Cartas abiertas</span></div>
        <div class="stat"><span class="stat__value">{{ rows().length - openedCount() }}</span><span class="stat__label">Pendientes de abrir</span></div>
      </div>

      @if (rows().length === 0) {
        <section class="card empty-state"><p>No hay participantes en este evento.</p></section>
      } @else {
        <div class="table-wrap top-gap">
          <table class="table table--cards">
            <thead><tr><th>Participante</th><th>Rama</th><th>Estado</th><th>Primera apertura</th><th>Aperturas</th></tr></thead>
            <tbody>
              @for (r of rows(); track r.participant_id) {
                <tr>
                  <td data-label="Participante"><strong>{{ r.full_name }}</strong></td>
                  <td data-label="Rama">{{ r.branch_name }}</td>
                  <td data-label="Estado">
                    @if (r.opened) { <span class="badge badge--gold">Abierta</span> } @else { <span class="badge">Sin abrir</span> }
                  </td>
                  <td data-label="Primera apertura">{{ r.first_opened_at ? date(r.first_opened_at) : '—' }}</td>
                  <td data-label="Aperturas">{{ r.open_count }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    }
  `,
  styles: `
    .top-gap { margin-top: 1rem; }
    .stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0.9rem; }
    @media (max-width: 640px) { .stats { grid-template-columns: 1fr; } }
    .stat { background: #fff; border: 1px solid var(--line); border-radius: 14px; padding: 1rem; display: grid; gap: 0.2rem; }
    .stat__value { font-family: 'Cormorant Garamond', serif; font-size: 2.2rem; color: var(--wine); line-height: 1; }
    .stat__label { color: var(--muted); font-size: 0.9rem; }
  `,
})
export class RevealsPage {
  private readonly api = inject(ApiService);
  readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly rows = signal<RevealRow[]>([]);
  readonly loading = signal(true);
  readonly openedCount = computed(() => this.rows().filter((r) => r.opened).length);

  constructor() {
    effect(() => {
      const id = this.ctx.eventId();
      untracked(() => void this.load(id));
    });
  }

  date(iso: string): string {
    return formatDate(iso.slice(0, 10));
  }

  async load(eventId: string | null): Promise<void> {
    if (!eventId) return;
    this.loading.set(true);
    try {
      this.rows.set(await this.api.revealTracker(eventId));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }
}
