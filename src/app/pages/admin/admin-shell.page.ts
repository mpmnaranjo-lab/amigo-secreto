import { Component, OnInit, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AdminContext, statusLabel } from '../../core/admin-context.service';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';

@Component({
  selector: 'app-admin-shell-page',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  template: `
    <div class="admin-shell">
      <aside class="admin-sidebar">
        <a routerLink="/admin" class="brand" aria-label="Panel de administración">
          <span class="brand__ornament" aria-hidden="true">✦</span>
          <span class="brand__name">Administración</span>
        </a>
        <nav class="admin-nav" aria-label="Secciones de administración">
          @for (item of items; track item.path) {
            <a [routerLink]="item.path" routerLinkActive="active"
               [routerLinkActiveOptions]="{ exact: item.path === '/admin' }">{{ item.label }}</a>
          }
        </nav>
        <div class="sidebar-foot">
          <a routerLink="/" class="side-link">Ver sitio público</a>
          <button type="button" class="side-link side-link--button" (click)="logout()">Cerrar sesión</button>
        </div>
      </aside>

      <main class="admin-main">
        <div class="event-bar card card--soft">
          <label class="field event-bar__select">
            <span class="field__label">Evento en gestión</span>
            <select class="select" [value]="ctx.eventId() ?? ''" (change)="onSelect($event)" [disabled]="ctx.events().length === 0">
              @for (e of ctx.events(); track e.id) {
                <option [value]="e.id">{{ e.name }} · {{ statusText(e.status) }}</option>
              } @empty {
                <option value="">Aún no hay eventos</option>
              }
            </select>
          </label>
          <a routerLink="/admin/eventos" class="btn btn--small btn--ghost">Gestionar eventos</a>
        </div>

        @if (ctx.loaded()) {
          <router-outlet />
        } @else {
          <div class="spinner" aria-label="Cargando panel"></div>
        }
      </main>
    </div>
  `,
  styles: `
    .side-link { display: block; color: #e9d6b0; text-decoration: none; font-size: 0.9rem; padding: 0.4rem 0.8rem; background: none; border: 0; font: inherit; cursor: pointer; text-align: left; width: 100%; }
    .side-link:hover { color: #fff; }
    .sidebar-foot { margin-top: 1.5rem; border-top: 1px solid rgba(255,255,255,0.1); padding-top: 0.8rem; }
    .event-bar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 0.8rem; margin-bottom: 1.2rem; padding: 0.9rem 1rem; }
    .event-bar__select { flex: 1 1 280px; }
    @media (max-width: 860px) { .sidebar-foot { display: none; } }
  `,
})
export class AdminShellPage implements OnInit {
  readonly ctx = inject(AdminContext);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly feedback = inject(FeedbackService);

  readonly items = [
    { path: '/admin', label: 'Panel' },
    { path: '/admin/eventos', label: 'Eventos' },
    { path: '/admin/familias', label: 'Familias' },
    { path: '/admin/participantes', label: 'Participantes' },
    { path: '/admin/relaciones', label: 'Relaciones' },
    { path: '/admin/restricciones', label: 'Restricciones' },
    { path: '/admin/sorteo', label: 'Sorteo' },
    { path: '/admin/resultados', label: 'Resultados' },
    { path: '/admin/revelaciones', label: 'Revelaciones' },
  ];


  async ngOnInit(): Promise<void> {
    await this.auth.initialized;
    await this.ctx.refresh();
  }

  statusText(status: Parameters<typeof statusLabel>[0]): string {
    return statusLabel(status);
  }

  onSelect(event: Event): void {
    this.ctx.select((event.target as HTMLSelectElement).value || null);
  }

  async logout(): Promise<void> {
    try {
      await this.auth.signOut();
      await this.router.navigateByUrl('/');
    } catch (e) {
      this.feedback.error(errorMessage(e));
    }
  }
}
