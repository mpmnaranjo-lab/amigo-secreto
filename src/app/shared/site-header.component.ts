import { Component, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthService } from '../core/auth.service';
import { FeedbackService, errorMessage } from '../core/feedback.service';
import { environment } from '../../environments/environment';

@Component({
  selector: 'app-site-header',
  imports: [RouterLink],
  template: `
    <header class="site-header">
      <a routerLink="/" class="brand" aria-label="Ir al inicio">
        <span class="brand__ornament" aria-hidden="true">✦</span>
        <span class="brand__name">{{ appName }}</span>
      </a>
      <nav class="site-header__nav" aria-label="Navegación principal">
        @if (auth.isLoggedIn()) {
          @if (auth.isAdmin()) {
            <a routerLink="/admin" class="nav-link">Panel</a>
          } @else {
            <a routerLink="/participante" class="nav-link">Mi espacio</a>
          }
          <button type="button" class="nav-link nav-link--button" (click)="logout()">Salir</button>
        } @else {
          <a routerLink="/ingresar" class="nav-link">Ingresar</a>
          <a routerLink="/registro" class="btn btn--small">Registrarme</a>
        }
      </nav>
    </header>
  `,
})
export class SiteHeaderComponent {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);
  readonly appName = environment.appName;

  async logout(): Promise<void> {
    try {
      await this.auth.signOut();
      this.feedback.info('Has cerrado sesión.');
      await this.router.navigateByUrl('/');
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }
}
