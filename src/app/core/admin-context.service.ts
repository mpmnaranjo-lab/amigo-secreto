import { Injectable, computed, inject, signal } from '@angular/core';
import { ApiService } from './api.service';
import { FeedbackService, errorMessage } from './feedback.service';
import type { EventRow, EventStatus } from './models';

const STORAGE_KEY = 'amigo.adminEventId';

/** Evento que el administrador está gestionando. Lo comparten todas las pantallas del panel. */
@Injectable({ providedIn: 'root' })
export class AdminContext {
  private readonly api = inject(ApiService);
  private readonly feedback = inject(FeedbackService);

  readonly events = signal<EventRow[]>([]);
  readonly loaded = signal(false);
  readonly eventId = signal<string | null>(localStorage.getItem(STORAGE_KEY));
  readonly current = computed(() => this.events().find((e) => e.id === this.eventId()) ?? null);

  async refresh(): Promise<void> {
    try {
      const list = await this.api.listEvents();
      this.events.set(list);
      const currentId = this.eventId();
      if (!currentId || !list.some((e) => e.id === currentId)) {
        const preferred = list.find((e) => !e.is_demo) ?? list[0] ?? null;
        this.select(preferred?.id ?? null);
      }
    } catch (e) {
      this.feedback.error(errorMessage(e));
    } finally {
      this.loaded.set(true);
    }
  }

  select(id: string | null): void {
    this.eventId.set(id);
    if (id) localStorage.setItem(STORAGE_KEY, id);
    else localStorage.removeItem(STORAGE_KEY);
  }
}

export function statusLabel(status: EventStatus | undefined): string {
  switch (status) {
    case 'abierto': return 'Registro abierto';
    case 'sorteado': return 'Sorteado · bloqueado';
    case 'borrador': return 'En preparación';
    default: return '';
  }
}
