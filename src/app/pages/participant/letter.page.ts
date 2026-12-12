import { Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { FeedbackService, errorMessage } from '../../core/feedback.service';
import type { LetterResult } from '../../core/models';
import { formatDate, formatMoney, fullName } from '../../core/validators';
import { SiteHeaderComponent } from '../../shared/site-header.component';

type Phase = 'loading' | 'closed' | 'opening' | 'revealed' | 'unavailable';

/** Carta secreta: sobre cerrado, apertura animada y revelación del destinatario asignado por el servidor. */
@Component({
  selector: 'app-letter-page',
  imports: [RouterLink, SiteHeaderComponent],
  template: `
    <app-site-header />
    <main class="container letter-page">
      @switch (phase()) {
        @case ('loading') { <div class="spinner" aria-label="Preparando tu carta"></div> }

        @case ('unavailable') {
          <section class="card empty-state">
            <div class="empty-state__icon" aria-hidden="true">⏳</div>
            <h2>Tu carta aún no está disponible</h2>
            <p>{{ message() }}</p>
            <a routerLink="/participante" class="btn btn--ghost">Volver a mi espacio</a>
          </section>
        }

        @case ('closed') {
          <section class="stage center">
            <p class="ornament" aria-hidden="true">✦ ✦ ✦</p>
            <h1>Tu carta secreta</h1>
            <p class="lead">Ábrela cuando estés listo. Nadie más puede verla.</p>
            <button type="button" class="envelope" (click)="open()" aria-label="Abrir la carta secreta">
              <span class="envelope__flap" aria-hidden="true"></span>
              <span class="envelope__seal" aria-hidden="true">✦</span>
              <span class="envelope__body" aria-hidden="true"></span>
              <span class="envelope__label">Toca para abrir</span>
            </button>
          </section>
        }

        @case ('opening') {
          <section class="stage center">
            <div class="envelope envelope--opening" aria-hidden="true">
              <span class="envelope__flap"></span>
              <span class="envelope__seal">✦</span>
              <span class="envelope__body"></span>
            </div>
            <p class="lead shimmer">Abriendo tu carta…</p>
          </section>
        }

        @case ('revealed') {
          @if (result(); as r) {
            <section class="stage center reveal">
              <p class="ornament" aria-hidden="true">✦ ✦ ✦</p>
              <h2 class="headline">¡Tu amigo secreto es!</h2>

              <div class="photo-frame">
                @if (r.receiver.photo_url) {
                  <img [src]="r.receiver.photo_url" [alt]="'Fotografía de ' + fullNameText()" class="photo-frame__img" />
                } @else {
                  <span class="photo-frame__initials" aria-hidden="true">{{ initials() }}</span>
                }
              </div>

              <p class="receiver-name">{{ fullNameText() }}</p>
              <p class="lead">Prepara tu regalo y guarda el secreto.</p>

              <ul class="details">
                <li><span>Presupuesto</span><strong>{{ money(r.gift_budget) }}</strong></li>
                <li><span>Fecha de entrega</span><strong>{{ date(r.delivery_date) }}</strong></li>
              </ul>

              <p class="small muted">Puedes volver a consultar tu carta cuando quieras.</p>
              <a routerLink="/participante" class="btn btn--ghost">Volver a mi espacio</a>
            </section>
          }
        }
      }
    </main>
  `,
  styles: `
    .letter-page { padding-top: 1rem; }
    .stage { min-height: 70vh; display: grid; place-content: center; gap: 0.6rem; padding: 1rem; }
    .ornament { color: var(--gold); letter-spacing: 0.6em; margin: 0; }
    .headline { font-size: clamp(1.8rem, 5vw, 2.6rem); color: var(--wine); }
    .lead { color: var(--muted); }

    /* Sobre */
    .envelope {
      position: relative; width: min(340px, 84vw); aspect-ratio: 1.45; margin: 1.5rem auto;
      border: 0; background: none; cursor: pointer; padding: 0; perspective: 900px;
      transition: transform 0.25s ease;
    }
    .envelope:hover { transform: translateY(-4px) scale(1.01); }
    .envelope__body {
      position: absolute; inset: 0; border-radius: 14px;
      background: linear-gradient(160deg, #fffdf6, #f3e4c3);
      box-shadow: var(--shadow); border: 1px solid #e3cf9c;
    }
    .envelope__flap {
      position: absolute; top: 0; left: 0; right: 0; height: 52%;
      background: linear-gradient(180deg, var(--wine-600), var(--wine));
      clip-path: polygon(0 0, 100% 0, 50% 100%);
      border-radius: 14px 14px 0 0;
      transform-origin: top center;
      transition: transform 1.1s cubic-bezier(.6,.05,.2,1);
    }
    .envelope__seal {
      position: absolute; top: 40%; left: 50%; transform: translate(-50%, -50%);
      width: 58px; height: 58px; border-radius: 50%; display: grid; place-items: center;
      background: radial-gradient(circle at 30% 30%, #e9cd7b, var(--gold)); color: var(--wine-dark);
      font-size: 1.3rem; box-shadow: 0 6px 16px -4px rgba(0,0,0,.35); z-index: 2;
      animation: pulse 2.4s ease-in-out infinite;
    }
    .envelope__label {
      position: absolute; bottom: 14%; left: 0; right: 0; text-align: center;
      font-family: var(--font-title); font-size: 1.25rem; color: var(--wine-dark); font-weight: 600;
    }
    .envelope--opening .envelope__flap { transform: rotateX(180deg); }
    .envelope--opening { animation: lift 1.2s ease forwards; }
    @keyframes pulse { 0%,100% { transform: translate(-50%,-50%) scale(1); } 50% { transform: translate(-50%,-50%) scale(1.07); } }
    @keyframes lift { to { transform: translateY(-12px) scale(1.03); } }
    .shimmer { animation: shimmer 1.4s ease-in-out infinite; }
    @keyframes shimmer { 50% { opacity: .45; } }
    .envelope--opening .envelope__seal { animation: none; opacity: 0; transition: opacity .3s; }

    /* Revelación */
    .reveal { animation: reveal 0.9s cubic-bezier(.2,.8,.2,1) both; }
    @keyframes reveal { from { opacity: 0; transform: translateY(18px) scale(.98); } to { opacity: 1; transform: none; } }
    .photo-frame {
      width: 200px; height: 200px; border-radius: 50%; padding: 6px;
      background: conic-gradient(from 180deg, var(--gold), #f7e7b4, var(--gold), var(--wine), var(--gold));
      box-shadow: var(--shadow); margin: 0.6rem auto 0.2rem;
      animation: glow 2.8s ease-in-out infinite;
    }
    .photo-frame__img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; background: #fff; }
    .photo-frame__initials {
      width: 100%; height: 100%; border-radius: 50%; background: var(--cream);
      display: grid; place-items: center; font-family: var(--font-title); font-size: 3rem; color: var(--wine);
    }
    @keyframes glow { 50% { filter: drop-shadow(0 0 14px rgba(201,162,74,.55)); } }
    .receiver-name { font-family: var(--font-title); font-size: clamp(1.7rem, 5vw, 2.4rem); color: var(--wine-dark); font-weight: 700; margin: 0.4rem 0 0; }
    .details { list-style: none; padding: 0; margin: 1rem auto; display: grid; gap: 0.5rem; width: min(420px, 100%); }
    .details li { display: flex; justify-content: space-between; gap: 1rem; background: #fff; border: 1px solid var(--line); border-radius: 12px; padding: 0.7rem 1rem; }
    .details span { color: var(--muted); }

    @media (prefers-reduced-motion: reduce) {
      .envelope__seal, .photo-frame, .shimmer, .reveal, .envelope--opening { animation: none !important; }
      .envelope__flap { transition: none; }
    }
  `,
})
export class LetterPage implements OnInit {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly feedback = inject(FeedbackService);

  readonly phase = signal<Phase>('loading');
  readonly message = signal('');
  readonly result = signal<LetterResult | null>(null);
  readonly money = formatMoney;
  readonly date = formatDate;
  private eventId: string | null = null;

  async ngOnInit(): Promise<void> {
    await this.auth.initialized;
    try {
      const p = await this.api.myParticipation();
      if (!p) {
        this.unavailable('Todavía no estás registrado en un evento.');
        return;
      }
      const event = await this.api.myEvent(p.event_id);
      this.eventId = p.event_id;
      if (!event || event.status !== 'sorteado') {
        this.unavailable('El sorteo todavía no se ha realizado. Te avisaremos cuando esté listo.');
        return;
      }
      if (p.approval !== 'aprobado') {
        this.unavailable('Tu registro debe estar aprobado para abrir la carta.');
        return;
      }
      this.phase.set('closed');
    } catch (e) {
      this.unavailable(errorMessage(e));
    }
  }

  async open(): Promise<void> {
    if (!this.eventId) return;
    this.phase.set('opening');
    try {
      const [data] = await Promise.all([
        this.api.revealLetter(this.eventId),
        new Promise((resolve) => setTimeout(resolve, 1300)),
      ]);
      this.result.set(data);
      this.phase.set('revealed');
    } catch (e) {
      this.phase.set('closed');
      this.feedback.error(errorMessage(e, 'No se pudo abrir la carta. Inténtalo de nuevo.'));
    }
  }

  fullNameText(): string {
    const r = this.result()?.receiver;
    return r ? fullName(r.first_name, r.last_name) : '';
  }

  initials(): string {
    const r = this.result()?.receiver;
    return r ? `${r.first_name[0] ?? ''}${r.last_name[0] ?? ''}`.toUpperCase() : '';
  }

  private unavailable(text: string): void {
    this.message.set(text);
    this.phase.set('unavailable');
  }
}
