import { Component, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminContext } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { Branch, Participant } from '../../core/models';

@Component({
  selector: 'app-families-page',
  imports: [ReactiveFormsModule],
  template: `
    <div class="page-title">
      <div>
        <h1>Ramas familiares</h1>
        <p class="lead">Cada rama tiene su propio nombre. Un mismo apellido puede pertenecer a ramas distintas.</p>
      </div>
    </div>

    @if (!ctx.eventId()) {
      <section class="card empty-state"><p>Primero crea o selecciona un evento.</p></section>
    } @else {
      <div class="layout">
        <section class="card">
          <h2 class="section-title">Nueva rama</h2>
          <form [formGroup]="form" (ngSubmit)="create()" class="form">
            <label class="field">
              <span class="field__label">Nombre de la rama</span>
              <input class="input" formControlName="name" maxlength="80" placeholder="Familia Andrade" />
            </label>
            <button type="submit" class="btn" [disabled]="busy() || form.invalid">Agregar rama</button>
          </form>
          <div class="alert alert--info top-gap">Desactivar una rama la oculta del registro, pero no borra a sus participantes.</div>
        </section>

        <section class="card">
          <h2 class="section-title">Ramas registradas</h2>
          @if (loading()) {
            <div class="spinner"></div>
          } @else if (branches().length === 0) {
            <div class="empty-state"><div class="empty-state__icon" aria-hidden="true">🌳</div><p>Aún no hay ramas. Agrega la primera.</p></div>
          } @else {
            <div class="table-wrap">
              <table class="table table--cards">
                <thead><tr><th>Rama</th><th>Personas</th><th>Estado</th><th></th></tr></thead>
                <tbody>
                  @for (b of branches(); track b.id) {
                    <tr>
                      <td data-label="Rama">
                        @if (editing() === b.id) {
                          <input class="input" [value]="editName()" (input)="editName.set($any($event.target).value)" maxlength="80" aria-label="Nuevo nombre de la rama" />
                        } @else {
                          <strong>{{ b.name }}</strong>
                        }
                      </td>
                      <td data-label="Personas">{{ countFor(b.id) }}</td>
                      <td data-label="Estado">
                        <span class="badge" [class.badge--ok]="b.is_active" [class.badge--danger]="!b.is_active">{{ b.is_active ? 'Activa' : 'Inactiva' }}</span>
                      </td>
                      <td>
                        <div class="table__actions">
                          @if (editing() === b.id) {
                            <button type="button" class="btn btn--small" (click)="rename(b)">Guardar</button>
                            <button type="button" class="btn btn--small btn--ghost" (click)="editing.set(null)">Cancelar</button>
                          } @else {
                            <button type="button" class="btn btn--small btn--ghost" (click)="startRename(b)">Renombrar</button>
                            <button type="button" class="btn btn--small" [class.btn--ghost]="b.is_active" (click)="toggle(b)">
                              {{ b.is_active ? 'Desactivar' : 'Activar' }}
                            </button>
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
    }
  `,
  styles: `
    .layout { display: grid; gap: 1.2rem; grid-template-columns: minmax(280px, 380px) 1fr; align-items: start; }
    @media (max-width: 900px) { .layout { grid-template-columns: 1fr; } }
    .section-title { font-size: 1.5rem; margin-bottom: 0.9rem; }
    .top-gap { margin-top: 1rem; }
  `,
})
export class FamiliesPage {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly branches = signal<Branch[]>([]);
  readonly participants = signal<Participant[]>([]);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly editing = signal<string | null>(null);
  readonly editName = signal('');
  readonly form = this.fb.nonNullable.group({ name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(80)]] });

  constructor() {
    effect(() => {
      const id = this.ctx.eventId();
      untracked(() => void this.load(id));
    });
  }

  countFor(branchId: string): number {
    return this.participants().filter((p) => p.branch_id === branchId).length;
  }

  async load(eventId: string | null): Promise<void> {
    if (!eventId) return;
    this.loading.set(true);
    try {
      const [branches, participants] = await Promise.all([
        this.api.listBranches(eventId),
        this.api.listParticipants(eventId),
      ]);
      this.branches.set(branches);
      this.participants.set(participants);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async create(): Promise<void> {
    const eventId = this.ctx.eventId();
    if (!eventId || this.form.invalid) return;
    this.busy.set(true);
    try {
      await this.api.saveBranch(eventId, this.form.getRawValue().name.trim());
      this.form.reset({ name: '' });
      this.feedback.success('Rama agregada.');
      await this.load(eventId);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  startRename(b: Branch): void {
    this.editName.set(b.name);
    this.editing.set(b.id);
  }

  async rename(b: Branch): Promise<void> {
    const name = this.editName().trim();
    if (name.length < 2) {
      this.feedback.error('El nombre debe tener al menos 2 caracteres.');
      return;
    }
    try {
      await this.api.saveBranch(b.event_id, name, b.id);
      this.editing.set(null);
      this.feedback.success('Nombre actualizado.');
      await this.load(this.ctx.eventId());
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }

  async toggle(b: Branch): Promise<void> {
    const ok = await this.feedback.confirm({
      title: b.is_active ? 'Desactivar rama' : 'Activar rama',
      message: b.is_active
        ? `«${b.name}» dejará de aparecer en el registro. Sus participantes se conservan.`
        : `«${b.name}» volverá a aparecer en el registro.`,
      confirmLabel: b.is_active ? 'Desactivar' : 'Activar',
      danger: b.is_active,
    });
    if (!ok) return;
    try {
      await this.api.setBranchActive(b.id, !b.is_active);
      await this.load(this.ctx.eventId());
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }
}
