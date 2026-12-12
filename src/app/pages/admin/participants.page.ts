import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminContext } from '../../core/admin-context.service';
import { ApiService } from '../../core/api.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { Branch, Participant, RevealRow } from '../../core/models';
import { cleanName, fullName, inviteUrl, isValidEmail, normalizeEmail, whatsappShareUrl } from '../../core/validators';
import { AvatarComponent } from '../../shared/avatar.component';

type Filter = 'todos' | 'pendiente' | 'aprobado' | 'rechazado' | 'sin-cuenta';

@Component({
  selector: 'app-participants-page',
  imports: [ReactiveFormsModule, AvatarComponent],
  template: `
    <div class="page-title">
      <div>
        <h1>Participantes</h1>
        <p class="lead">Aprueba registros, corrige datos y comparte invitaciones personales.</p>
      </div>
      <button type="button" class="btn btn--small btn--gold" (click)="showCreate.set(!showCreate())" [disabled]="locked() || !ctx.eventId()">
        {{ showCreate() ? 'Cerrar' : '+ Agregar participante' }}
      </button>
    </div>

    @if (locked()) {
      <div class="alert alert--info lock-note">El sorteo ya fue confirmado. Los datos están bloqueados y solo puedes consultarlos.</div>
    }

    @if (showCreate()) {
      <section class="card panel">
        <h2 class="section-title">Nuevo participante</h2>
        <p class="muted small">Úsalo para familiares que aún no tienen cuenta. Después puedes enviarles una invitación personal.</p>
        <form [formGroup]="createForm" (ngSubmit)="create()" class="form">
          <div class="form-row">
            <label class="field"><span class="field__label">Nombres</span><input class="input" formControlName="firstName" maxlength="60" /></label>
            <label class="field"><span class="field__label">Apellidos</span><input class="input" formControlName="lastName" maxlength="60" /></label>
          </div>
          <div class="form-row">
            <label class="field"><span class="field__label">Correo</span><input class="input" type="email" formControlName="email" /></label>
            <label class="field">
              <span class="field__label">Rama</span>
              <select class="select" formControlName="branchId">
                <option value="" disabled>Elige una rama</option>
                @for (b of branches(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
              </select>
            </label>
          </div>
          <label class="checkbox"><input type="checkbox" formControlName="confirmed" /><span>La persona confirmó su participación.</span></label>
          <div class="btn-group"><button type="submit" class="btn" [disabled]="busy()">Guardar participante</button></div>
        </form>
      </section>
    }

    @if (editing(); as p) {
      <section class="card panel">
        <div class="row between">
          <h2 class="section-title">Editar a {{ p.first_name }}</h2>
          <app-avatar [path]="p.photo_path" [label]="p.first_name + ' ' + p.last_name" [size]="64" />
        </div>
        <form [formGroup]="editForm" (ngSubmit)="saveEdit(p)" class="form">
          <div class="form-row">
            <label class="field"><span class="field__label">Nombres</span><input class="input" formControlName="firstName" maxlength="60" /></label>
            <label class="field"><span class="field__label">Apellidos</span><input class="input" formControlName="lastName" maxlength="60" /></label>
          </div>
          <div class="form-row">
            <label class="field"><span class="field__label">Correo</span><input class="input" type="email" formControlName="email" /></label>
            <label class="field">
              <span class="field__label">Rama</span>
              <select class="select" formControlName="branchId">
                @for (b of branches(); track b.id) { <option [value]="b.id">{{ b.name }}</option> }
              </select>
            </label>
          </div>
          <label class="checkbox"><input type="checkbox" formControlName="confirmed" /><span>Participación confirmada.</span></label>
          <div class="btn-group">
            <button type="submit" class="btn" [disabled]="busy()">Guardar cambios</button>
            <button type="button" class="btn btn--ghost" (click)="editing.set(null)">Cancelar</button>
          </div>
        </form>
      </section>
    }

    @if (invite(); as inv) {
      <section class="card panel invite">
        <h2 class="section-title">Invitación personal para {{ inv.name }}</h2>
        <p class="muted small">Este enlace sirve una sola vez para vincular la cuenta. Compártelo solo con esa persona.</p>
        <input class="input" [value]="inv.url" readonly (focus)="$any($event.target).select()" aria-label="Enlace de invitación" />
        <div class="btn-group top-gap">
          <button type="button" class="btn btn--small" (click)="copy(inv.url)">Copiar enlace</button>
          <a class="btn btn--small btn--gold" [href]="inv.share" target="_blank" rel="noopener">Enviar por WhatsApp</a>
          <button type="button" class="btn btn--small btn--ghost" (click)="invite.set(null)">Listo</button>
        </div>
      </section>
    }

    <section class="toolbar">
      <div class="chips" role="group" aria-label="Filtrar">
        @for (f of filters; track f.value) {
          <button type="button" class="chip" [class.chip--on]="filter() === f.value" (click)="filter.set(f.value)">
            {{ f.label }} <span class="chip__count">{{ countFor(f.value) }}</span>
          </button>
        }
      </div>
      <input class="input search" type="search" placeholder="Buscar por nombre o correo" [value]="search()"
             (input)="search.set($any($event.target).value)" aria-label="Buscar participante" />
    </section>

    @if (loading()) {
      <div class="spinner" aria-label="Cargando participantes"></div>
    } @else if (filtered().length === 0) {
      <section class="card empty-state"><div class="empty-state__icon" aria-hidden="true">👥</div><p>No hay participantes con este filtro.</p></section>
    } @else {
      <div class="table-wrap">
        <table class="table table--cards">
          <thead>
            <tr><th>Foto</th><th>Nombre</th><th>Rama</th><th>Aprobación</th><th>Carta</th><th>Acciones</th></tr>
          </thead>
          <tbody>
            @for (p of filtered(); track p.id) {
              <tr>
                <td data-label="Foto"><app-avatar [path]="p.photo_path" [label]="p.first_name + ' ' + p.last_name" [size]="44" /></td>
                <td data-label="Nombre">
                  <strong>{{ p.first_name }} {{ p.last_name }}</strong>
                  <div class="muted small">{{ p.email }}</div>
                  @if (!p.participation_confirmed) { <span class="badge badge--warn">Sin confirmar</span> }
                  @if (!p.user_id) { <span class="badge">Sin cuenta</span> }
                </td>
                <td data-label="Rama">{{ p.branch_name }}</td>
                <td data-label="Aprobación">
                  @switch (p.approval) {
                    @case ('aprobado') { <span class="badge badge--ok">Aprobado</span> }
                    @case ('rechazado') { <span class="badge badge--danger">Rechazado</span> }
                    @default { <span class="badge badge--warn">Pendiente</span> }
                  }
                  @if (!p.photo_path) { <div class="muted small">Sin fotografía</div> }
                </td>
                <td data-label="Carta">
                  @if (revealOf(p.id); as r) {
                    @if (r.opened) { <span class="badge badge--gold">Abierta</span> } @else { <span class="badge">Sin abrir</span> }
                  } @else { <span class="muted small">—</span> }
                </td>
                <td>
                  <div class="table__actions">
                    @if (p.approval !== 'aprobado') {
                      <button type="button" class="btn btn--small btn--gold" (click)="approve(p)" [disabled]="locked()">Aprobar</button>
                    }
                    @if (p.approval !== 'rechazado') {
                      <button type="button" class="btn btn--small btn--ghost" (click)="reject(p)" [disabled]="locked()">Rechazar</button>
                    }
                    <button type="button" class="btn btn--small btn--ghost" (click)="startEdit(p)" [disabled]="locked()">Editar</button>
                    @if (!p.user_id) {
                      <button type="button" class="btn btn--small btn--ghost" (click)="invitePerson(p)" [disabled]="locked()">Invitar</button>
                    }
                  </div>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
  styles: `
    .panel { margin-bottom: 1rem; }
    .section-title { font-size: 1.45rem; margin-bottom: 0.4rem; }
    .lock-note { margin-bottom: 1rem; }
    .row.between { justify-content: space-between; }
    .top-gap { margin-top: 0.9rem; }
    .invite .input { margin-top: 0.6rem; }
    .toolbar { display: flex; flex-wrap: wrap; gap: 0.7rem; align-items: center; justify-content: space-between; margin-bottom: 1rem; }
    .chips { display: flex; flex-wrap: wrap; gap: 0.4rem; }
    .chip { border: 1px solid var(--line); background: #fff; border-radius: 999px; padding: 0.4rem 0.8rem; font: inherit; font-size: 0.88rem; cursor: pointer; color: var(--ink); }
    .chip--on { background: var(--wine); color: #fff; border-color: var(--wine); }
    .chip__count { opacity: 0.7; margin-left: 0.2rem; }
    .search { max-width: 320px; flex: 1 1 220px; min-height: 42px; }
  `,
})
export class ParticipantsPage {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  readonly ctx = inject(AdminContext);
  private readonly feedback = inject(FeedbackService);

  readonly rows = signal<Participant[]>([]);
  readonly branches = signal<Branch[]>([]);
  readonly reveals = signal<Record<string, RevealRow>>({});
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly filter = signal<Filter>('todos');
  readonly search = signal('');
  readonly showCreate = signal(false);
  readonly editing = signal<Participant | null>(null);
  readonly invite = signal<{ name: string; url: string; share: string } | null>(null);
  readonly locked = computed(() => this.ctx.current()?.status === 'sorteado');

  readonly filters: Array<{ value: Filter; label: string }> = [
    { value: 'todos', label: 'Todos' },
    { value: 'pendiente', label: 'Pendientes' },
    { value: 'aprobado', label: 'Aprobados' },
    { value: 'rechazado', label: 'Rechazados' },
    { value: 'sin-cuenta', label: 'Sin cuenta' },
  ];

  readonly filtered = computed(() => {
    const term = this.search().trim().toLowerCase();
    return this.rows().filter((p) => {
      const f = this.filter();
      const passesFilter =
        f === 'todos' ||
        (f === 'sin-cuenta' ? !p.user_id : p.approval === f);
      const passesSearch = !term || `${p.first_name} ${p.last_name} ${p.email}`.toLowerCase().includes(term);
      return passesFilter && passesSearch;
    });
  });

  readonly createForm = this.fb.nonNullable.group({
    firstName: ['', [Validators.required, Validators.maxLength(60)]],
    lastName: ['', [Validators.required, Validators.maxLength(60)]],
    email: ['', [Validators.required]],
    branchId: ['', [Validators.required]],
    confirmed: [false],
  });

  readonly editForm = this.fb.nonNullable.group({
    firstName: ['', [Validators.required, Validators.maxLength(60)]],
    lastName: ['', [Validators.required, Validators.maxLength(60)]],
    email: ['', [Validators.required]],
    branchId: ['', [Validators.required]],
    confirmed: [false],
  });

  constructor() {
    effect(() => {
      const id = this.ctx.eventId();
      untracked(() => void this.load(id));
    });
  }

  countFor(f: Filter): number {
    return this.rows().filter((p) => (f === 'todos' ? true : f === 'sin-cuenta' ? !p.user_id : p.approval === f)).length;
  }

  revealOf(id: string): RevealRow | undefined {
    return this.reveals()[id];
  }

  async load(eventId: string | null): Promise<void> {
    if (!eventId) return;
    this.loading.set(true);
    try {
      const [rows, branches, reveals] = await Promise.all([
        this.api.listParticipants(eventId),
        this.api.listBranches(eventId),
        this.api.revealTracker(eventId),
      ]);
      this.rows.set(rows);
      this.branches.set(branches);
      this.reveals.set(Object.fromEntries(reveals.map((r) => [r.participant_id, r])));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async create(): Promise<void> {
    const eventId = this.ctx.eventId();
    if (!eventId || this.createForm.invalid) {
      this.createForm.markAllAsTouched();
      this.feedback.error('Completa nombres, correo y rama.');
      return;
    }
    const v = this.createForm.getRawValue();
    if (!isValidEmail(v.email)) {
      this.feedback.error('Escribe un correo electrónico válido.');
      return;
    }
    this.busy.set(true);
    try {
      await this.api.createParticipant({
        eventId,
        branchId: v.branchId,
        firstName: cleanName(v.firstName),
        lastName: cleanName(v.lastName),
        email: normalizeEmail(v.email),
        approval: 'pendiente',
        confirmed: v.confirmed,
      });
      this.createForm.reset({ firstName: '', lastName: '', email: '', branchId: '', confirmed: false });
      this.showCreate.set(false);
      this.feedback.success('Participante agregado.');
      await this.load(eventId);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  startEdit(p: Participant): void {
    this.editing.set(p);
    this.editForm.reset({
      firstName: p.first_name,
      lastName: p.last_name,
      email: p.email,
      branchId: p.branch_id,
      confirmed: p.participation_confirmed,
    });
  }

  async saveEdit(p: Participant): Promise<void> {
    if (this.editForm.invalid) return;
    const v = this.editForm.getRawValue();
    if (!isValidEmail(v.email)) {
      this.feedback.error('Escribe un correo electrónico válido.');
      return;
    }
    this.busy.set(true);
    try {
      await this.api.updateParticipant(p.id, {
        first_name: cleanName(v.firstName),
        last_name: cleanName(v.lastName),
        email: normalizeEmail(v.email),
        branch_id: v.branchId,
        participation_confirmed: v.confirmed,
      });
      this.editing.set(null);
      this.feedback.success('Datos actualizados.');
      await this.load(this.ctx.eventId());
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }

  async approve(p: Participant): Promise<void> {
    try {
      await this.api.updateParticipant(p.id, { approval: 'aprobado' });
      this.feedback.success(`${p.first_name} quedó aprobado para el sorteo.`);
      await this.load(this.ctx.eventId());
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }

  async reject(p: Participant): Promise<void> {
    const ok = await this.feedback.confirm({
      title: 'Rechazar registro',
      message: `${p.first_name} ${p.last_name} no participará en el sorteo hasta que lo apruebes de nuevo.`,
      confirmLabel: 'Rechazar',
      danger: true,
    });
    if (!ok) return;
    try {
      await this.api.updateParticipant(p.id, { approval: 'rechazado' });
      await this.load(this.ctx.eventId());
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }

  async invitePerson(p: Participant): Promise<void> {
    try {
      const token = await this.api.createInvitation(p.id);
      const url = inviteUrl(window.location.origin, token);
      const name = fullName(p.first_name, p.last_name);
      const text = `Hola ${p.first_name}, te invito a participar en el intercambio de regalos de la familia. Regístrate aquí: ${url}`;
      this.invite.set({ name, url, share: whatsappShareUrl(text) });
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }

  async copy(text: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      this.feedback.success('Enlace copiado.');
    } catch {
      this.feedback.info('Selecciona el enlace y cópialo manualmente.');
    }
  }
}
