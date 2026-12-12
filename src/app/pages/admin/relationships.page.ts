import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminContext } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { Participant, RelationType, Relationship } from '../../core/models';
import { fullName } from '../../core/validators';

const RELATION_LABELS: Record<RelationType, string> = {
  hermanos: 'Hermanos',
  padre_hijo: 'Padre / hijo',
  conyuge: 'Cónyuges o pareja',
  otro: 'Otro vínculo',
};

@Component({
  selector: 'app-relationships-page',
  imports: [ReactiveFormsModule],
  template: `
    <div class="page-title">
      <div>
        <h1>Relaciones familiares</h1>
        <p class="lead">Marca quiénes no deben regalarse entre sí: hermanos, padres e hijos, parejas u otros vínculos.</p>
      </div>
    </div>

    @if (!ctx.eventId()) {
      <section class="card empty-state"><p>Primero selecciona un evento.</p></section>
    } @else {
      <div class="layout">
        <section class="card">
          <h2 class="section-title">Registrar relación</h2>
          @if (locked()) { <div class="alert alert--info">El sorteo ya fue confirmado. Las relaciones están bloqueadas.</div> }
          <form [formGroup]="form" (ngSubmit)="save()" class="form">
            <label class="field">
              <span class="field__label">Primera persona</span>
              <select class="select" formControlName="a">
                <option value="" disabled>Elige una persona</option>
                @for (p of people(); track p.id) { <option [value]="p.id">{{ name(p) }} · {{ p.branch_name }}</option> }
              </select>
            </label>
            <label class="field">
              <span class="field__label">Segunda persona</span>
              <select class="select" formControlName="b">
                <option value="" disabled>Elige una persona</option>
                @for (p of people(); track p.id) { <option [value]="p.id">{{ name(p) }} · {{ p.branch_name }}</option> }
              </select>
            </label>
            <label class="field">
              <span class="field__label">Tipo de relación</span>
              <select class="select" formControlName="relation">
                @for (r of relationOptions; track r.value) { <option [value]="r.value">{{ r.label }}</option> }
              </select>
            </label>
            <label class="checkbox">
              <input type="checkbox" formControlName="restricted" />
              <span>No pueden regalarse entre sí (en ambos sentidos).</span>
            </label>
            <button type="submit" class="btn" [disabled]="busy() || locked()">Guardar relación</button>
          </form>
        </section>

        <section class="card">
          <h2 class="section-title">Relaciones registradas</h2>
          @if (loading()) {
            <div class="spinner"></div>
          } @else if (rows().length === 0) {
            <div class="empty-state"><div class="empty-state__icon" aria-hidden="true">🤝</div><p>Aún no hay relaciones registradas.</p></div>
          } @else {
            <ul class="list">
              @for (r of rows(); track r.id) {
                <li class="item">
                  <div>
                    <strong>{{ r.a }}</strong> <span class="muted">y</span> <strong>{{ r.b }}</strong>
                    <div class="row small-gap">
                      <span class="badge badge--wine">{{ label(r.relation) }}</span>
                      <span class="badge" [class.badge--danger]="r.restricted" [class.badge--ok]="!r.restricted">
                        {{ r.restricted ? 'No se regalan' : 'Pueden regalarse' }}
                      </span>
                    </div>
                  </div>
                  <button type="button" class="btn btn--small btn--ghost" (click)="remove(r)" [disabled]="locked()">Quitar</button>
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
export class RelationshipsPage {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly people = signal<Participant[]>([]);
  readonly relations = signal<Relationship[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly locked = computed(() => this.ctx.current()?.status === 'sorteado');
  readonly relationOptions = Object.entries(RELATION_LABELS).map(([value, label]) => ({ value, label }));

  readonly form = this.fb.nonNullable.group({
    a: ['', [Validators.required]],
    b: ['', [Validators.required]],
    relation: ['hermanos' as RelationType, [Validators.required]],
    restricted: [true],
  });

  readonly rows = computed(() => {
    const byId = new Map(this.people().map((p) => [p.id, p]));
    return this.relations().map((r) => ({
      id: r.id,
      a: this.name(byId.get(r.participant_a)),
      b: this.name(byId.get(r.participant_b)),
      relation: r.relation,
      restricted: r.restricted,
    }));
  });

  constructor() {
    effect(() => {
      const id = this.ctx.eventId();
      untracked(() => void this.load(id));
    });
  }

  label(relation: RelationType): string {
    return RELATION_LABELS[relation];
  }

  name(p: Participant | undefined): string {
    return p ? fullName(p.first_name, p.last_name) : 'Persona eliminada';
  }

  async load(eventId: string | null): Promise<void> {
    if (!eventId) return;
    this.loading.set(true);
    try {
      const [people, relations] = await Promise.all([
        this.api.listParticipants(eventId),
        this.api.listRelationships(eventId),
      ]);
      this.people.set(people);
      this.relations.set(relations);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    const eventId = this.ctx.eventId();
    const v = this.form.getRawValue();
    if (!eventId || !v.a || !v.b) {
      this.feedback.error('Elige a las dos personas.');
      return;
    }
    if (v.a === v.b) {
      this.feedback.error('Elige dos personas distintas.');
      return;
    }
    this.busy.set(true);
    try {
      await this.api.saveRelationship({ eventId, a: v.a, b: v.b, relation: v.relation, restricted: v.restricted });
      this.feedback.success('Relación guardada.');
      await this.load(eventId);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async remove(r: { id: string }): Promise<void> {
    const ok = await this.feedback.confirm({
      title: 'Quitar relación',
      message: 'Esta pareja volverá a poder regalarse entre sí, si no hay otra restricción.',
      confirmLabel: 'Quitar',
      danger: true,
    });
    if (!ok) return;
    try {
      await this.api.deleteRelationship(r.id);
      await this.load(this.ctx.eventId());
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }
}
