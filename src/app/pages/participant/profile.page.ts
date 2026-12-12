import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { EventRow, Participant } from '../../core/models';
import { photoIssue } from '../../core/validators';
import { AvatarComponent } from '../../shared/avatar.component';
import { PhotoInputComponent } from '../../shared/photo-input.component';
import { SiteHeaderComponent } from '../../shared/site-header.component';

@Component({
  selector: 'app-profile-page',
  imports: [RouterLink, AvatarComponent, PhotoInputComponent, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container container--narrow">
      @if (loading()) {
        <div class="spinner" aria-label="Cargando"></div>
      } @else if (participant(); as p) {
        <section class="card stack">
          <h1>Mi perfil</h1>
          <div class="current">
            <app-avatar [path]="p.photo_path" [label]="p.first_name + ' ' + p.last_name" [size]="88" />
            <div>
              <strong>{{ p.first_name }} {{ p.last_name }}</strong>
              <p class="muted small">{{ p.branch_name }} · {{ p.email }}</p>
            </div>
          </div>

          <h3>Mi fotografía</h3>
          <app-photo-input [maxMb]="event()?.max_photo_mb ?? 5" (fileSelected)="selected.set($event)" />
          <button type="button" class="btn btn--gold btn--block" (click)="save()"
                  [disabled]="!selected() || saving() || event()?.status === 'sorteado'">
            {{ saving() ? 'Guardando…' : 'Guardar nueva fotografía' }}
          </button>
          @if (event()?.status === 'sorteado') {
            <p class="small muted">El sorteo ya se realizó, por eso la fotografía no puede cambiar.</p>
          }
          <p class="small muted">Las fotografías son privadas: solo las ven quienes deben conocerlas para el intercambio.</p>
          <a routerLink="/participante" class="btn btn--ghost btn--block">Volver a mi espacio</a>
        </section>
      } @else {
        <section class="card empty-state">
          <h2>Aún no tienes registro</h2>
          <a routerLink="/completar-registro" class="btn btn--gold">Completar mi registro</a>
        </section>
      }
    </main>
  `,
  styles: `
    .current { display: flex; align-items: center; gap: 1rem; }
    h1 { font-size: clamp(1.6rem, 4vw, 2.1rem); }
  `,
})
export class ProfilePage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly feedback = inject(FeedbackService);

  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly participant = signal<Participant | null>(null);
  readonly event = signal<EventRow | null>(null);
  readonly selected = signal<File | null>(null);

  async ngOnInit(): Promise<void> {
    await this.auth.initialized;
    try {
      const p = await this.api.myParticipation();
      this.participant.set(p);
      if (p) this.event.set(await this.api.myEvent(p.event_id));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async save(): Promise<void> {
    const file = this.selected();
    const p = this.participant();
    if (!file || !p) return;
    const issue = photoIssue(file, this.event()?.max_photo_mb ?? 5);
    if (issue) {
      this.feedback.error(issue);
      return;
    }
    this.saving.set(true);
    try {
      const path = await this.api.uploadPhoto(file);
      await this.api.updateMyPhoto(p.event_id, path);
      this.feedback.success('Fotografía actualizada. El administrador la revisará.');
      this.participant.set({ ...p, photo_path: path, approval: p.approval === 'rechazado' ? 'pendiente' : p.approval });
      this.selected.set(null);
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.saving.set(false);
    }
  }
}
