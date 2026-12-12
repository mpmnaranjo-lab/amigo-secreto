import { Component, effect, inject, signal, untracked } from '@angular/core';
import { AdminContext } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { AssignmentRow } from '../../core/models';

@Component({
  selector: 'app-results-page',
  template: `
    <div class="page-title">
      <div>
        <h1>Resultados</h1>
        <p class="lead">Vista completa del administrador. Los participantes nunca ven esta tabla.</p>
      </div>
      @if (rows().length > 0) {
        <button type="button" class="btn btn--small btn--ghost" (click)="exportCsv()">Descargar CSV</button>
      }
    </div>

    <div class="alert alert--warn top-gap">
      Esta información es privada. No la compartas por ningún canal; cada persona descubre solo a su amigo secreto.
    </div>

    @if (!ctx.eventId()) {
      <section class="card empty-state"><p>Primero selecciona un evento.</p></section>
    } @else if (loading()) {
      <div class="spinner" aria-label="Cargando resultados"></div>
    } @else if (rows().length === 0) {
      <section class="card empty-state">
        <div class="empty-state__icon" aria-hidden="true">🎲</div>
        <p>Todavía no hay sorteo confirmado para este evento.</p>
      </section>
    } @else {
      <div class="table-wrap top-gap">
        <table class="table table--cards">
          <thead><tr><th>Quien regala</th><th>Rama</th><th>Regala a</th><th>Rama</th><th>Carta abierta</th></tr></thead>
          <tbody>
            @for (r of rows(); track $index) {
              <tr>
                <td data-label="Quien regala"><strong>{{ r.giver_name }}</strong></td>
                <td data-label="Rama">{{ r.giver_branch }}</td>
                <td data-label="Regala a"><strong>{{ r.receiver_name }}</strong></td>
                <td data-label="Rama">{{ r.receiver_branch }}</td>
                <td data-label="Carta abierta">
                  @if (r.first_opened_at) { <span class="badge badge--gold">Sí</span> } @else { <span class="badge">No</span> }
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    .top-gap { margin-top: 1rem; }
  `,
})
export class ResultsPage {
  private readonly api = inject(ApiService);
  readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly rows = signal<AssignmentRow[]>([]);
  readonly loading = signal(true);

  constructor() {
    effect(() => {
      const id = this.ctx.eventId();
      untracked(() => void this.load(id));
    });
  }

  async load(eventId: string | null): Promise<void> {
    if (!eventId) return;
    this.loading.set(true);
    try {
      this.rows.set(await this.api.eventAssignments(eventId));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  exportCsv(): void {
    const header = ['Quien regala', 'Rama', 'Regala a', 'Rama destino', 'Carta abierta'];
    const esc = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const lines = this.rows().map((r) =>
      [r.giver_name, r.giver_branch, r.receiver_name, r.receiver_branch, r.first_opened_at ? 'Sí' : 'No'].map(esc).join(','),
    );
    const blob = new Blob([[header.join(','), ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'resultados-amigo-secreto.csv';
    a.click();
    URL.revokeObjectURL(url);
  }
}
