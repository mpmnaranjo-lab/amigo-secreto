import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { AdminContext } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { Participant } from '../../core/models';
import { fullName } from '../../core/validators';

interface DrawSummary {
  participants: number;
  cross_branch_count: number;
  same_branch_count: number;
  message: string;
}

@Component({
  selector: 'app-draw-page',
  template: `
    <div class="page-title">
      <div>
        <h1>Sorteo</h1>
        <p class="lead">El sorteo se calcula en el servidor, de forma global y atómica. Solo se guarda si todas las reglas se cumplen.</p>
      </div>
    </div>

    @if (!ctx.eventId()) {
      <section class="card empty-state"><p>Primero selecciona un evento.</p></section>
    } @else if (loading()) {
      <div class="spinner" aria-label="Cargando"></div>
    } @else {
      <div class="grid-2">
        <section class="card">
          <h2 class="section-title">Estado</h2>
          <dl class="facts">
            <div><dt>Evento</dt><dd>{{ ctx.current()?.name }}</dd></div>
            <div><dt>Estado del evento</dt><dd><span class="badge" [class.badge--gold]="isDrawn()" [class.badge--ok]="!isDrawn()">{{ isDrawn() ? 'Sorteado' : 'Antes del sorteo' }}</span></dd></div>
            <div><dt>Participantes elegibles</dt><dd><strong>{{ eligible().length }}</strong></dd></div>
            <div><dt>Ramas con participantes elegibles</dt><dd>{{ branchCount() }}</dd></div>
          </dl>

          <h3 class="sub-title">Requisitos para sortear</h3>
          <ul class="checklist">
            <li [class.ok]="eligible().length >= 2">Al menos 2 participantes aprobados, con foto y participación confirmada</li>
            <li [class.ok]="notPhotoCount() === 0">Todos los aprobados tienen fotografía ({{ notPhotoCount() }} sin foto)</li>
            <li [class.ok]="!isDrawn()">El evento aún no ha sido sorteado</li>
          </ul>
        </section>

        <section class="card">
          <h2 class="section-title">Ejecutar sorteo</h2>
          @if (isDrawn()) {
            <div class="alert alert--info">
              El sorteo de este evento ya está confirmado. No se puede repetir ni modificar; cada participante ya puede abrir su carta.
            </div>
            <p class="muted small top-gap">Los resultados completos solo están disponibles en la sección Resultados, para el administrador.</p>
          } @else {
            <p>Al confirmar, el servidor genera la asignación completa, la valida y la guarda en una sola operación. Si no existe una combinación válida, no se guarda nada.</p>
            <p class="muted small">Una vez confirmado, el sorteo queda bloqueado y no hay botón para repetirlo.</p>
            <button type="button" class="btn btn--gold btn--block" (click)="run()" [disabled]="busy() || !canDraw()">
              {{ busy() ? 'Sorteando…' : 'Realizar sorteo' }}
            </button>
            @if (!canDraw()) {
              <p class="muted small top-gap">Completa los requisitos de la izquierda para habilitar el sorteo.</p>
            }
          }

          @if (result(); as r) {
            <div class="alert alert--ok top-gap" role="status">
              <strong>Sorteo confirmado.</strong> {{ r.message }}
              <div class="small">Participantes: {{ r.participants }} · Regalos entre ramas distintas: {{ r.cross_branch_count }} · Dentro de la misma rama: {{ r.same_branch_count }}</div>
            </div>
          }
        </section>
      </div>
    }
  `,
  styles: `
    .grid-2 { display: grid; gap: 1.2rem; grid-template-columns: 1fr 1fr; align-items: start; }
    @media (max-width: 860px) { .grid-2 { grid-template-columns: 1fr; } }
    .section-title { font-size: 1.5rem; margin-bottom: 0.9rem; }
    .sub-title { font-size: 1.1rem; margin: 1.2rem 0 0.5rem; }
    .facts { display: grid; gap: 0.6rem; margin: 0; }
    .facts div { display: flex; justify-content: space-between; gap: 1rem; border-bottom: 1px solid var(--line); padding-bottom: 0.5rem; }
    .facts dt { color: var(--muted); }
    .facts dd { margin: 0; text-align: right; }
    .checklist { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.5rem; }
    .checklist li { padding-left: 1.6rem; position: relative; color: var(--muted); }
    .checklist li::before { content: '○'; position: absolute; left: 0; color: var(--muted); }
    .checklist li.ok { color: var(--ink); }
    .checklist li.ok::before { content: '✓'; color: var(--wine); font-weight: 700; }
    .top-gap { margin-top: 1rem; }
    .btn--block { width: 100%; }
  `,
})
export class DrawPage {
  private readonly api = inject(ApiService);
  readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly people = signal<Participant[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly result = signal<DrawSummary | null>(null);

  readonly isDrawn = computed(() => this.ctx.current()?.status === 'sorteado');
  readonly eligible = computed(() =>
    this.people().filter((p) => p.approval === 'aprobado' && p.participation_confirmed && !!p.photo_path),
  );
  readonly notPhotoCount = computed(() => this.people().filter((p) => p.approval === 'aprobado' && !p.photo_path).length);
  readonly branchCount = computed(() => new Set(this.eligible().map((p) => p.branch_id)).size);
  readonly canDraw = computed(() => this.eligible().length >= 2 && this.notPhotoCount() === 0 && !this.isDrawn());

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
      this.people.set(await this.api.listParticipants(eventId));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async run(): Promise<void> {
    const eventId = this.ctx.eventId();
    if (!eventId || !this.canDraw()) return;
    const ok = await this.feedback.confirm({
      title: 'Confirmar sorteo',
      message: `Se asignará un amigo secreto a ${this.eligible().length} participantes. Después del sorteo no podrás repetirlo ni cambiar los datos del evento.`,
      confirmLabel: 'Sí, sortear',
      danger: true,
    });
    if (!ok) return;
    this.busy.set(true);
    try {
      const summary = await this.api.runDraw(eventId);
      this.result.set(summary);
      this.feedback.success('Sorteo confirmado.');
      await this.ctx.refresh();
      await this.load(eventId);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  name(p: Participant): string {
    return fullName(p.first_name, p.last_name);
  }
}
