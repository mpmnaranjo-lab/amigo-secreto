import { Component, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import { SiteHeaderComponent } from '../../shared/site-header.component';

@Component({
  selector: 'app-login-page',
  imports: [ReactiveFormsModule, RouterLink, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container container--narrow">
      <section class="card">
        <p class="ornament" aria-hidden="true">✦</p>
        <h1>Ingresar</h1>
        <p class="lead">Entra con tu correo y tu contraseña.</p>

        <form [formGroup]="form" (ngSubmit)="submit()" class="form" novalidate>
          <label class="field">
            <span class="field__label">Correo electrónico</span>
            <input class="input" type="email" formControlName="email" autocomplete="email" inputmode="email" />
          </label>
          <label class="field">
            <span class="field__label">Contraseña</span>
            <input class="input" type="password" formControlName="password" autocomplete="current-password" />
          </label>
          <button class="btn btn--block" type="submit" [disabled]="busy()">
            {{ busy() ? 'Ingresando…' : 'Ingresar' }}
          </button>
        </form>

        <p class="center small muted">
          ¿Aún no participas? <a routerLink="/registro">Crea tu registro</a>
        </p>
      </section>
    </main>
  `,
  styles: `
    .ornament { color: var(--gold); text-align: center; margin: 0; }
    h1, .lead { text-align: center; }
  `,
})
export class LoginPage {
  /** Destino tras iniciar sesión (solo rutas internas que empiezan con /). */
  readonly returnUrl = input<string>();

  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);

  readonly busy = signal(false);
  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required]],
    password: ['', [Validators.required]],
  });

  async submit(): Promise<void> {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.feedback.error('Escribe tu correo y tu contraseña.');
      return;
    }
    this.busy.set(true);
    try {
      const { email, password } = this.form.getRawValue();
      await this.auth.signIn(email, password);
      const target = this.returnUrl();
      const safe = target && target.startsWith('/') && !target.startsWith('//') ? target : null;
      await this.router.navigateByUrl(safe ?? (this.auth.isAdmin() ? '/admin' : '/participante'));
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.busy.set(false);
    }
  }
}
