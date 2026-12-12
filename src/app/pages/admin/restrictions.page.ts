import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminContext } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { Participant, Restriction, RestrictionMode } from '../../core/models';
import { cleanName, fullName } from '../../core/validators';

@Component({
  selector: 'app-restrictions-page',
  imports: [ReactiveFormsModule],
  template: `
    <div class="page-title">
      <div>
        <h1>Restricciones</h1>
        <p class="lead">Impide combinaciones concretas de regalo. Úsalo para casos que las relaciones familiares no cubren.</p>
      </div>
    </div>

    @if (!ctx.eventId()) {
      <section class="card empty-state"><p>Primero selecciona un evento.</p></section>
    } @else {
      <div class="layout">
        <section class="card">
          <h2 class="section-title">Nueva restricción</h2>
          @if (locked()) { <div class="alert alert--info">El sorteo ya fue confirmado. Las restricciones están bloqueadas.</div> }
          <form [formGroup]="form" (ngSubmit)="save()" class="form">
            <label class="field">
              <span class="field__label">Quien regala</span>
              <select class="select" formControlName="giver">
                <option value="" disabled>Elige una persona</option>
                @for (p of people(); track p.id) { <option [value]="p.id">{{ name(p) }}</option> }
              </select>
            </label>
            <label class="field">
              <span class="field__label">No puede regalar a</span>
              <select class="select" formControlName="receiver">
                <option value="" disabled>Elige una persona</option>
                @for (p of people(); track p.id) { <option [value]="p.id">{{ name(p) }}</option> }
              </select>
            </label>
            <label class="field">
              <span class="field__label">Alcance</span>
              <select class="select" formControlName="mode">
                <option value="unidireccional">Solo en este sentido</option>
                <option value="bidireccional">En ambos sentidos</option>
              </select>
            </label>
            <label class="field">
              <span class="field__label">Motivo (interno, opcional)</span>
              <input class="input" formControlName="reason" maxlength="200" placeholder="Por ejemplo: pareja que vive junta" />
            </label>
            <button type="submit" class="btn" [disabled]="busy() || locked()">Guardar restricción</button>
          </form>
        </section>

        <section class="card">
          <h2 class="section-title">Restricciones registradas</h2>
          @if (loading()) {
            <div class="spinner"></div>
          } @else if (rows().length === 0) {
            <div class="empty-state"><div class="empty-state__icon" aria-hidden="true">🚫</div><p>No hay restricciones adicionales.</p></div>
          } @else {
            <ul class="list">
              @for (r of rows(); track r.id) {
                <li class="item">
                  <div>
                    <strong>{{ r.giver }}</strong> <span class="muted">no regala a</span> <strong>{{ r.receiver }}</strong>
                    <div class="row small-gap">
                      <span class="badge" [class.badge--wine]="r.mode === 'bidireccional'">{{ r.mode === 'bidireccional' ? 'Ambos sentidos' : 'Un sentido' }}</span>
                      @if (r.reason) { <span class="muted small">{{ r.reason }}</span> }
                    </div>
                  </div>
                  <button type="button" class="btn btn--small btn--ghost" (click)="remove(r.id)" [disabled]="locked()">Quitar</button>
                </li>
              }
            </ul>
          }
        </section>
      </div>
    }
  `,
  styles: `
    .layout { display: grid; gap: 1.2rem; grid-template-columns: minmax(300px, 420px) 1fr; align-items: start; }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
    .section-title { font-size: 1.5rem; margin-bottom: 0.9rem; }
    .list { list-style: none; padding: 0; margin: 0; display: grid; gap: 0.6rem; }
    .item { display: flex; justify-content: space-between; align-items: center; gap: 0.8rem; border: 1px solid var(--line); border-radius: 12px; padding: 0.8rem 1rem; background: #fff; }
    .small-gap { margin-top: 0.4rem; gap: 0.4rem; }
  `,
})
export class RestrictionsPage {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly people = signal<Participant[]>([]);
  readonly restrictions = signal<Restriction[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly locked = computed(() => this.ctx.current()?.status === 'sorteado');

  readonly rows = computed(() => {
    const byId = new Map(this.people().map((p) => [p.id, p]));
    return this.restrictions().map((r) => ({
      id: r.id,
      giver: this.name(byId.get(r.giver_id)),
      receiver: this.name(byId.get(r.receiver_id)),
      mode: r.mode,
      reason: r.reason,
    }));
  });

  readonly form = this.fb.nonNullable.group({
    giver: ['', [Validators.required]],
    receiver: ['', [Validators.required]],
    mode: ['unidireccional' as RestrictionMode, [Validators.required]],
    reason: ['', [Validators.maxLength(200)]],
  });

  constructor() {
    effect(() => {
      const id = this.ctx.eventId();
      untracked(() => void this.load(id));
    });
  }

  name(p: Participant | undefined): string {
    return p ? fullName(p.first_name, p.last_name) : 'Persona eliminada';
  }

  async load(eventId: string | null): Promise<void> {
    if (!eventId) return;
    this.loading.set(true);
    try {
      const [people, restrictions] = await Promise.all([
        this.api.listParticipants(eventId),
        this.api.listRestrictions(eventId),
      ]);
      this.people.set(people);
      this.restrictions.set(restrictions);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    const eventId = this.ctx.eventId();
    const v = this.form.getRawValue();
    if (!eventId || !v.giver || !v.receiver) {
      this.feedback.error('Elige quién regala y a quién no.');
      return;
    }
    if (v.giver === v.receiver) {
      this.feedback.error('Elige dos personas distintas.');
      return;
    }
    this.busy.set(true);
    try {
      await this.api.saveRestriction({
        eventId,
        giver: v.giver,
        receiver: v.receiver,
        mode: v.mode,
        reason: cleanName(v.reason),
      });
      this.form.reset({ giver: '', receiver: '', mode: 'unidireccional', reason: '' });
      this.feedback.success('Restricción guardada.');
      await this.load(eventId);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async remove(id: string): Promise<void> {
    const ok = await this.feedback.confirm({
      title: 'Quitar restricción',
      message: 'Esta combinación volverá a estar permitida en el sorteo.',
      confirmLabel: 'Quitar',
      danger: true,
    });
    if (!ok) return;
    try {
      await this.api.deleteRestriction(id);
      await this.load(this.ctx.eventId());
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }
}
