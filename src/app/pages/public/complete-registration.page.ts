import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { PublicEvent } from '../../core/models';
import { cleanName } from '../../core/validators';
import { PhotoInputComponent } from '../../shared/photo-input.component';
import { SiteHeaderComponent } from '../../shared/site-header.component';
import { PENDING_REGISTRATION_KEY } from './register.page';

/** Para cuentas confirmadas que aún no tienen registro en el evento (por ejemplo, tras confirmar el correo). */
@Component({
  selector: 'app-complete-registration-page',
  imports: [ReactiveFormsModule, RouterLink, PhotoInputComponent, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container container--narrow">
      @if (loading()) {
        <div class="spinner" aria-label="Cargando"></div>
      } @else if (event(); as ev) {
        <section class="card">
          <p class="ornament" aria-hidden="true">✦ ✦ ✦</p>
          <h1>Completa tu registro</h1>
          <p class="lead">{{ ev.name }}</p>

          <form [formGroup]="form" (ngSubmit)="submit()" class="form" novalidate>
            <div class="form-row">
              <label class="field">
                <span class="field__label">Nombres</span>
                <input class="input" formControlName="firstName" maxlength="60" />
              </label>
              <label class="field">
                <span class="field__label">Apellidos</span>
                <input class="input" formControlName="lastName" maxlength="60" />
              </label>
            </div>
            <label class="field">
              <span class="field__label">Rama familiar</span>
              <select class="select" formControlName="branchId">
                <option value="" disabled>Elige tu rama</option>
                @for (b of ev.branches; track b.id) { <option [value]="b.id">{{ b.name }}</option> }
              </select>
            </label>
            <div class="field">
              <span class="field__label">Fotografía personal</span>
              <app-photo-input [maxMb]="ev.max_photo_mb" (fileSelected)="photo.set($event)" />
              @if (submitted() && !photo()) { <span class="field__error">Agrega tu fotografía para continuar.</span> }
            </div>
            <label class="checkbox">
              <input type="checkbox" formControlName="confirmed" />
              <span>Confirmo mi participación en el intercambio de regalos.</span>
            </label>
            <button class="btn btn--gold btn--block" type="submit" [disabled]="busy()">
              {{ busy() ? 'Guardando…' : 'Completar registro' }}
            </button>
          </form>
        </section>
      } @else {
        <section class="card empty-state">
          <div class="empty-state__icon" aria-hidden="true">🎄</div>
          <h2>No hay un evento abierto</h2>
          <p>Cuando el administrador abra el registro, podrás completar tu participación aquí.</p>
          <a routerLink="/participante" class="btn btn--ghost">Mi espacio</a>
        </section>
      }
    </main>
  `,
  styles: `
    .ornament { color: var(--gold); text-align: center; letter-spacing: 0.5em; margin: 0; }
    h1, .lead { text-align: center; }
  `,
})
export class CompleteRegistrationPage implements OnInit {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);

  readonly form = this.fb.nonNullable.group({
    firstName: ['', [Validators.required]],
    lastName: ['', [Validators.required]],
    branchId: ['', [Validators.required]],
    confirmed: [false, [Validators.requiredTrue]],
  });

  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly event = signal<PublicEvent | null>(null);
  readonly photo = signal<File | null>(null);

  async ngOnInit(): Promise<void> {
    await this.auth.initialized;
    try {
      const existing = await this.api.myParticipation();
      if (existing) {
        await this.router.navigateByUrl('/participante');
        return;
      }
      this.event.set(await this.api.publicOpenEvent());
      const profile = this.auth.profile();
      const saved = JSON.parse(localStorage.getItem(PENDING_REGISTRATION_KEY) ?? 'null') as
        | { branchId: string; firstName: string; lastName: string }
        | null;
      this.form.patchValue({
        firstName: saved?.firstName ?? profile?.first_name ?? '',
        lastName: saved?.lastName ?? profile?.last_name ?? '',
        branchId: saved?.branchId ?? '',
      });
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  async submit(): Promise<void> {
    this.submitted.set(true);
    const ev = this.event();
    if (!ev) return;
    const v = this.form.getRawValue();
    if (!v.branchId || !v.firstName || !v.lastName) {
      this.feedback.error('Completa tu nombre, apellido y rama familiar.');
      return;
    }
    if (!this.photo()) {
      this.feedback.error('Agrega tu fotografía para continuar.');
      return;
    }
    if (!v.confirmed) {
      this.feedback.error('Confirma tu participación para continuar.');
      return;
    }
    this.busy.set(true);
    try {
      const path = await this.api.uploadPhoto(this.photo()!);
      await this.api.registerParticipant({
        eventId: ev.id,
        branchId: v.branchId,
        firstName: cleanName(v.firstName),
        lastName: cleanName(v.lastName),
        photoPath: path,
      });
      localStorage.removeItem(PENDING_REGISTRATION_KEY);
      this.feedback.success('¡Registro completado! Quedará disponible cuando el administrador lo apruebe.');
      await this.router.navigateByUrl('/participante');
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
