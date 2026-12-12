import { Component, OnInit, computed, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { PublicEvent } from '../../core/models';
import { cleanName, isValidEmail, isValidName, passwordIssues } from '../../core/validators';
import { PhotoInputComponent } from '../../shared/photo-input.component';
import { SiteHeaderComponent } from '../../shared/site-header.component';

export const PENDING_REGISTRATION_KEY = 'amigo.pendingRegistration';

@Component({
  selector: 'app-register-page',
  imports: [ReactiveFormsModule, RouterLink, PhotoInputComponent, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container container--narrow">
      @if (loading()) {
        <div class="spinner" aria-label="Cargando"></div>
      } @else if (event(); as ev) {
        @if (sentConfirmation()) {
          <section class="card center stack">
            <p class="ornament" aria-hidden="true">✉</p>
            <h2>Revisa tu correo</h2>
            <p class="muted">Te enviamos un enlace para confirmar tu cuenta. Cuando la confirmes, ingresa con tu correo para completar tu registro.</p>
            <a routerLink="/ingresar" class="btn">Ir a ingresar</a>
          </section>
        } @else {
          <section class="card">
            <p class="ornament" aria-hidden="true">✦ ✦ ✦</p>
            <h1>Crear mi registro</h1>
            <p class="lead">{{ ev.name }}</p>

            <form [formGroup]="form" (ngSubmit)="submit()" class="form" novalidate>
              <div class="form-row">
                <label class="field">
                  <span class="field__label">Nombres</span>
                  <input class="input" formControlName="firstName" autocomplete="given-name" maxlength="60"
                         [class.is-invalid]="submitted() && form.controls.firstName.invalid" />
                </label>
                <label class="field">
                  <span class="field__label">Apellidos</span>
                  <input class="input" formControlName="lastName" autocomplete="family-name" maxlength="60"
                         [class.is-invalid]="submitted() && form.controls.lastName.invalid" />
                </label>
              </div>

              <label class="field">
                <span class="field__label">Correo electrónico</span>
                <input class="input" type="email" formControlName="email" autocomplete="email" inputmode="email"
                       [class.is-invalid]="submitted() && form.controls.email.invalid" />
                <span class="field__hint">Te enviaremos un enlace para confirmarlo.</span>
              </label>

              <label class="field">
                <span class="field__label">Contraseña</span>
                <input class="input" type="password" formControlName="password" autocomplete="new-password"
                       [class.is-invalid]="submitted() && pwIssues().length > 0" />
                <ul class="pw-hints" aria-live="polite">
                  @for (issue of pwIssues(); track issue) { <li>{{ issue }}</li> }
                  @empty { <li class="ok">Contraseña segura ✓</li> }
                </ul>
              </label>

              <label class="field">
                <span class="field__label">Rama familiar</span>
                <select class="select" formControlName="branchId" [class.is-invalid]="submitted() && form.controls.branchId.invalid">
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
                {{ busy() ? 'Creando tu registro…' : 'Crear mi registro' }}
              </button>
              <p class="center small muted">¿Ya tienes cuenta? <a routerLink="/ingresar">Ingresa aquí</a></p>
            </form>
          </section>
        }
      } @else {
        <section class="card empty-state">
          <div class="empty-state__icon" aria-hidden="true">🎄</div>
          <h2>Registro cerrado</h2>
          <p>Por ahora no hay un evento abierto a nuevos registros.</p>
          <a routerLink="/" class="btn btn--ghost">Volver al inicio</a>
        </section>
      }
    </main>
  `,
  styles: `
    .ornament { color: var(--gold); text-align: center; letter-spacing: 0.5em; margin: 0; }
    h1 { text-align: center; }
    .lead { text-align: center; }
    .pw-hints { margin: 0.3rem 0 0; padding-left: 1.1rem; font-size: 0.85rem; color: var(--muted); }
    .pw-hints .ok { color: var(--success); list-style: none; margin-left: -1.1rem; }
  `,
})
export class RegisterPage implements OnInit {
  /** Destino después del registro (por ejemplo, una invitación personal). */
  readonly returnUrl = input<string>();

  private readonly fb = inject(FormBuilder);
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);

  readonly form = this.fb.nonNullable.group({
    firstName: ['', [Validators.required, Validators.maxLength(60)]],
    lastName: ['', [Validators.required, Validators.maxLength(60)]],
    email: ['', [Validators.required, Validators.maxLength(254)]],
    password: ['', [Validators.required]],
    branchId: ['', [Validators.required]],
    confirmed: [false, [Validators.requiredTrue]],
  });

  private readonly passwordValue = toSignal(this.form.controls.password.valueChanges, { initialValue: '' });
  readonly pwIssues = computed(() => (this.passwordValue() ? passwordIssues(this.passwordValue()) : []));

  readonly event = signal<PublicEvent | null>(null);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly submitted = signal(false);
  readonly sentConfirmation = signal(false);
  readonly photo = signal<File | null>(null);

  async ngOnInit(): Promise<void> {
    try {
      this.event.set(await this.api.publicOpenEvent());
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

    if (!isValidName(v.firstName) || !isValidName(v.lastName)) {
      this.feedback.error('Revisa tus nombres y apellidos: solo letras, máximo 60 caracteres.');
      return;
    }
    if (!isValidEmail(v.email)) {
      this.feedback.error('Escribe un correo electrónico válido.');
      return;
    }
    if (passwordIssues(v.password).length > 0) {
      this.feedback.error(passwordIssues(v.password)[0]);
      return;
    }
    if (!v.branchId) {
      this.feedback.error('Elige tu rama familiar.');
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
      const firstName = cleanName(v.firstName);
      const lastName = cleanName(v.lastName);
      const hasSession = await this.auth.signUp(v.email, v.password, firstName, lastName);

      if (!hasSession) {
        // Sin sesión: el correo debe confirmarse. Guardamos la rama para completar el registro después.
        localStorage.setItem(PENDING_REGISTRATION_KEY, JSON.stringify({ branchId: v.branchId, firstName, lastName }));
        this.sentConfirmation.set(true);
        return;
      }

      const path = await this.api.uploadPhoto(this.photo()!);
      await this.api.registerParticipant({
        eventId: ev.id,
        branchId: v.branchId,
        firstName,
        lastName,
        photoPath: path,
      });
      this.feedback.success('¡Registro creado! Quedará disponible cuando el administrador lo apruebe.');
      await this.router.navigateByUrl(this.returnUrl() ?? '/participante');
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
