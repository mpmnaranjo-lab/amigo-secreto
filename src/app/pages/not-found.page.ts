import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink],
  template: `
    <main class="container center-page">
      <section class="card empty-state">
        <div class="empty-state__icon" aria-hidden="true">🎁</div>
        <h1>Esta página no existe</h1>
        <p>Quizá el enlace cambió o se escribió mal.</p>
        <a class="btn" routerLink="/">Volver al inicio</a>
      </section>
    </main>
  `,
})
export class NotFoundPage {}
