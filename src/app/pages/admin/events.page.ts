import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminContext, statusLabel } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { EventRow } from '../../core/models';
import { formatDate, formatMoney } from '../../core/validators';

@Component({
  selector: 'app-events-page',
  imports: [ReactiveFormsModule],
  template: `
    <div class="page-title">
      <div>
        <h1>Eventos</h1>
        <p class="lead">Crea el intercambio, define el presupuesto y abre el registro cuando esté listo.</p>
      </div>
    </div>

    <div class="layout">
      <section class="card">
        <h2 class="section-title">{{ editingId() ? 'Editar evento' : 'Nuevo evento' }}</h2>

        @if (locked()) {
          <div class="alert alert--info">Este evento ya fue sorteado y está bloqueado. Solo puedes consultarlo.</div>
        }

        <form [formGroup]="form" (ngSubmit)="save()" class="form">
          <label class="field">
            <span class="field__label">Nombre del evento</span>
            <input class="input" formControlName="name" maxlength="120" placeholder="Navidad Familiar 2026" />
          </label>
          <label class="field">
            <span class="field__label">Descripción (opcional)</span>
            <textarea class="textarea" formControlName="description" maxlength="1000" rows="3"></textarea>
          </label>
          <div class="form-row">
            <label class="field">
              <span class="field__label">Presupuesto por regalo (USD)</span>
              <input class="input" type="number" min="0" step="0.5" formControlName="gift_budget" inputmode="decimal" />
            </label>
            <label class="field">
              <span class="field__label">Fecha de entrega</span>
              <input class="input" type="date" formControlName="delivery_date" />
            </label>
          </div>
          <div class="form-row">
            <label class="field">
              <span class="field__label">Tamaño máximo de foto (MB)</span>
              <input class="input" type="number" min="1" max="10" formControlName="max_photo_mb" />
            </label>
            <label class="checkbox align-end">
              <input type="checkbox" formControlName="prioritize_different_branches" />
              <span>Priorizar regalos entre ramas familiares distintas</span>
            </label>
          </div>
          <div class="btn-group">
            <button type="submit" class="btn" [disabled]="busy() || form.invalid">{{ editingId() ? 'Guardar cambios' : 'Crear evento' }}</button>
            @if (editingId()) { <button type="button" class="btn btn--ghost" (click)="reset()">Cancelar</button> }
          </div>
        </form>
      </section>

      <section class="card">
        <h2 class="section-title">Mis eventos</h2>
        @if (events().length === 0) {
          <div class="empty-state"><div class="empty-state__icon" aria-hidden="true">🎁</div><p>Aún no hay eventos. Crea el primero.</p></div>
        } @else {
          <div class="table-wrap">
            <table class="table table--cards">
              <thead><tr><th>Evento</th><th>Estado</th><th>Presupuesto</th><th></th></tr></thead>
              <tbody>
                @for (e of events(); track e.id) {
                  <tr>
                    <td data-label="Evento">
                      <strong>{{ e.name }}</strong>
                      @if (e.is_demo) { <span class="badge badge--gold">DEMO</span> }
                      <div class="muted small">Entrega: {{ date(e.delivery_date) }}</div>
                    </td>
                    <td data-label="Estado"><span class="badge" [class.badge--ok]="e.status === 'abierto'" [class.badge--gold]="e.status === 'sorteado'">{{ statusText(e.status) }}</span></td>
                    <td data-label="Presupuesto">{{ money(e.gift_budget) }}</td>
                    <td>
                      <div class="table__actions">
                        <button type="button" class="btn btn--small btn--ghost" (click)="select(e)">Gestionar</button>
                        @if (e.status !== 'sorteado') {
                          <button type="button" class="btn btn--small btn--ghost" (click)="edit(e)">Editar</button>
                        }
                        @if (e.status === 'borrador') {
                          <button type="button" class="btn btn--small btn--gold" (click)="setStatus(e, 'abierto')">Abrir registro</button>
                        } @else if (e.status === 'abierto') {
                          <button type="button" class="btn btn--small btn--ghost" (click)="setStatus(e, 'borrador')">Pausar registro</button>
                        }
                      </div>
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: `
    .layout { display: grid; gap: 1.2rem; grid-template-columns: minmax(300px, 420px) 1fr; align-items: start; }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
    .section-title { font-size: 1.5rem; margin-bottom: 0.9rem; }
    .align-end { align-self: end; }
  `,
})
export class EventsPage {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly busy = signal(false);
  readonly editingId = signal<string | null>(null);
  readonly locked = signal(false);
  readonly events = this.ctx.events;
  readonly money = formatMoney;
  readonly date = formatDate;

  readonly form = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(3), Validators.maxLength(120)]],
    description: ['', [Validators.maxLength(1000)]],
    gift_budget: [25, [Validators.required, Validators.min(0)]],
    delivery_date: [''],
    max_photo_mb: [5, [Validators.required, Validators.min(1), Validators.max(10)]],
    prioritize_different_branches: [true],
  });

  constructor() {
    void this.ctx.refresh();
  }

  statusText(status: EventRow['status']): string {
    return statusLabel(status);
  }

  edit(e: EventRow): void {
    this.editingId.set(e.id);
    this.locked.set(e.status === 'sorteado');
    this.form.reset({
      name: e.name,
      description: e.description ?? '',
      gift_budget: Number(e.gift_budget),
      delivery_date: e.delivery_date ?? '',
      max_photo_mb: e.max_photo_mb,
      prioritize_different_branches: e.prioritize_different_branches,
    });
  }

  reset(): void {
    this.editingId.set(null);
    this.locked.set(false);
    this.form.reset({ name: '', description: '', gift_budget: 25, delivery_date: '', max_photo_mb: 5, prioritize_different_branches: true });
  }

  select(e: EventRow): void {
    this.ctx.select(e.id);
    this.feedback.info(`Gestionando «${e.name}».`);
  }

  async save(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.feedback.error('Revisa los datos del evento.');
      return;
    }
    const v = this.form.getRawValue();
    const payload = {
      name: v.name.trim(),
      description: v.description.trim(),
      gift_budget: Number(v.gift_budget),
      delivery_date: v.delivery_date || null,
      max_photo_mb: Number(v.max_photo_mb),
      prioritize_different_branches: v.prioritize_different_branches,
    };
    this.busy.set(true);
    try {
      const id = this.editingId();
      if (id) {
        await this.api.updateEvent(id, payload);
        this.feedback.success('Evento actualizado.');
      } else {
        await this.api.createEvent(payload);
        this.feedback.success('Evento creado. Ábrelo cuando quieras recibir registros.');
      }
      this.reset();
      await this.ctx.refresh();
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async setStatus(e: EventRow, status: 'abierto' | 'borrador'): Promise<void> {
    const ok = await this.feedback.confirm({
      title: status === 'abierto' ? 'Abrir registro' : 'Pausar registro',
      message: status === 'abierto'
        ? 'Las familias podrán registrarse y subir su fotografía.'
        : 'Nadie podrá registrarse mientras el registro esté en pausa.',
      confirmLabel: status === 'abierto' ? 'Abrir' : 'Pausar',
    });
    if (!ok) return;
    try {
      await this.api.setEventStatus(e.id, status);
      this.feedback.success(status === 'abierto' ? 'Registro abierto.' : 'Registro en pausa.');
      await this.ctx.refresh();
    } catch (err) {
      this.feedback.error(errorMessage(err));
    }
  }
}
