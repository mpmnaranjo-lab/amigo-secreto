import { Component, effect, inject, input, signal } from '@angular/core';
import { ApiService } from '../core/api.service';

/** Muestra la fotografía de un participante (URL firmada de corta duración) o sus iniciales. */
@Component({
  selector: 'app-avatar',
  template: `
    @if (url(); as src) {
      <img [src]="src" [alt]="'Fotografía de ' + label()" class="avatar__img" loading="lazy" />
    } @else {
      <span class="avatar__initials" aria-hidden="true">{{ initials() }}</span>
    }
  `,
  host: { class: 'avatar', '[style.width.px]': 'size()', '[style.height.px]': 'size()' },
})
export class AvatarComponent {
  private readonly api = inject(ApiService);
  readonly path = input<string | null>(null);
  readonly label = input('participante');
  readonly initialsText = input('');
  readonly size = input(44);
  readonly url = signal<string | null>(null);

  constructor() {
    effect((onCleanup) => {
      const p = this.path();
      let active = true;
      onCleanup(() => (active = false));
      this.url.set(null);
      if (!p) return;
      void this.api.photoUrl(p).then((u) => {
        if (active) this.url.set(u);
      });
    });
  }

  initials(): string {
    return (this.initialsText() || this.label()).split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  }
}
