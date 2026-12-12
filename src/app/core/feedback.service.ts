import { Injectable, signal } from '@angular/core';

export interface Toast {
  id: number;
  kind: 'success' | 'error' | 'info';
  message: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

interface ConfirmState extends ConfirmOptions {
  resolve: (value: boolean) => void;
}

/** Mensajes de éxito/error y diálogos de confirmación para acciones importantes. */
@Injectable({ providedIn: 'root' })
export class FeedbackService {
  readonly toasts = signal<Toast[]>([]);
  readonly confirmState = signal<ConfirmState | null>(null);
  private nextId = 1;

  success(message: string): void {
    this.push('success', message);
  }

  error(message: string): void {
    this.push('error', message);
  }

  info(message: string): void {
    this.push('info', message);
  }

  dismiss(id: number): void {
    this.toasts.update((list) => list.filter((t) => t.id !== id));
  }

  confirm(options: ConfirmOptions): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.confirmState.set({ ...options, resolve });
    });
  }

  answer(value: boolean): void {
    const state = this.confirmState();
    this.confirmState.set(null);
    state?.resolve(value);
  }

  private push(kind: Toast['kind'], message: string): void {
    const id = this.nextId++;
    this.toasts.update((list) => [...list, { id, kind, message }].slice(-4));
    setTimeout(() => this.dismiss(id), kind === 'error' ? 7000 : 4500);
  }
}

/** Convierte cualquier error en un mensaje comprensible en español. */
export function errorMessage(error: unknown, fallback = 'Ocurrió un problema. Inténtalo de nuevo.'): string {
  if (typeof error === 'string' && error.trim()) return error;
  if (error && typeof error === 'object' && 'message' in error) {
    const msg = String((error as { message: unknown }).message ?? '');
    return translateDbMessage(msg) || fallback;
  }
  return fallback;
}

function translateDbMessage(msg: string): string {
  const map: Array<[RegExp, string]> = [
    [/Invalid login credentials/i, 'Correo o contraseña incorrectos.'],
    [/Email not confirmed/i, 'Debes confirmar tu correo antes de entrar. Revisa tu bandeja de entrada.'],
    [/User already registered/i, 'Ya existe una cuenta con este correo. Inicia sesión.'],
    [/Password should be at least/i, 'La contraseña no cumple los requisitos mínimos.'],
    [/Failed to fetch|NetworkError|network/i, 'No hay conexión con el servidor. Revisa tu internet.'],
    [/Failed to send a request to the Edge Function/i, 'No se pudo contactar la función del servidor. Inténtalo de nuevo.'],
  ];
  for (const [pattern, text] of map) {
    if (pattern.test(msg)) return text;
  }
  return msg;
}
