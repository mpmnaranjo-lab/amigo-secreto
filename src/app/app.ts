import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { FeedbackService } from './core/feedback.service';
import { isConfigured } from './core/supabase';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: `
    @if (!configured) {
      <div class="setup-banner" role="alert">
        Falta configurar Supabase. Copia <code>.env.example</code> a <code>.env</code>, completa las variables y ejecuta <code>npm run env</code>.
      </div>
    }

    <router-outlet />

    <div class="toast-stack" aria-live="polite">
      @for (t of feedback.toasts(); track t.id) {
        <div class="toast" role="status"
             [class.toast--error]="t.kind === 'error'"
             [class.toast--success]="t.kind === 'success'">
          <span>{{ t.message }}</span>
          <button type="button" class="toast__close" (click)="feedback.dismiss(t.id)" aria-label="Cerrar aviso">×</button>
        </div>
      }
    </div>

    @if (feedback.confirmState(); as c) {
      <div class="modal-backdrop" (click)="feedback.answer(false)">
        <div class="modal card" role="dialog" aria-modal="true" [attr.aria-label]="c.title" (click)="$event.stopPropagation()">
          <h2 class="modal__title">{{ c.title }}</h2>
          <p class="modal__text">{{ c.message }}</p>
          <div class="modal__actions">
            <button type="button" class="btn btn--ghost" (click)="feedback.answer(false)">{{ c.cancelLabel ?? 'Cancelar' }}</button>
            <button type="button" class="btn" [class.btn--danger]="c.danger" (click)="feedback.answer(true)">
              {{ c.confirmLabel ?? 'Confirmar' }}
            </button>
          </div>
        </div>
      </div>
    }
  `,
})
export class App {
  readonly feedback = inject(FeedbackService);
  readonly configured = isConfigured;
}
