// Validaciones y utilidades puras (sin Angular). Probadas en tests/unit/validators.spec.ts.

export const ALLOWED_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const NAME_RE = /^[\p{L}][\p{L}\p{M}' .-]*$/u;

export function normalizeEmail(value: string): string {
  return (value ?? '').trim().toLowerCase();
}

export function isValidEmail(value: string): boolean {
  const v = normalizeEmail(value);
  return v.length <= 254 && EMAIL_RE.test(v);
}

/** Reglas de contrasena para uso familiar: minimo 6 caracteres. */
export function passwordIssues(password: string): string[] {
  return (password ?? '').length < 6 ? ['Usa al menos 6 caracteres.'] : [];
}
export function cleanName(value: string): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

export function isValidName(value: string): boolean {
  const v = cleanName(value);
  return v.length >= 1 && v.length <= 60 && NAME_RE.test(v);
}

/** Valida una fotografía antes de subirla. Devuelve null si es válida. */
export function photoIssue(file: { type: string; size: number }, maxMb: number): string | null {
  if (!(ALLOWED_PHOTO_TYPES as readonly string[]).includes(file.type)) {
    return 'La fotografía debe ser JPG, PNG o WEBP.';
  }
  if (file.size > maxMb * 1024 * 1024) {
    return `La fotografía no puede superar ${maxMb} MB. Elige una imagen más pequeña.`;
  }
  if (file.size === 0) return 'El archivo seleccionado está vacío.';
  return null;
}

export function fullName(first: string, last: string): string {
  return cleanName(`${first ?? ''} ${last ?? ''}`);
}

export function formatMoney(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  return new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' }).format(Number.isFinite(n) ? n : 0);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return 'Por definir';
  const d = new Date(`${iso}T12:00:00`);
  if (Number.isNaN(d.getTime())) return 'Por definir';
  return new Intl.DateTimeFormat('es-EC', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

export function inviteUrl(origin: string, token: string): string {
  return `${origin.replace(/\/$/, '')}/invitacion/${encodeURIComponent(token)}`;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/** Ruta de la foto: las de demostración son archivos públicos; el resto están en el bucket privado. */
export function isDemoPhoto(path: string | null | undefined): boolean {
  return !!path && path.startsWith('demo/');
}

export function demoPhotoUrl(path: string): string {
  return `/${path}`;
}
