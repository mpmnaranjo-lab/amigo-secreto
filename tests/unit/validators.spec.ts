// Pruebas de validadores y utilidades del frontend (funciones puras).
import { describe, it, expect } from 'vitest';
import {
  isValidEmail,
  passwordIssues,
  isValidName,
  photoIssue,
  fullName,
  formatDate,
  inviteUrl,
  whatsappShareUrl,
  normalizeEmail,
  isDemoPhoto,
  cleanName,
} from '../../src/app/core/validators.ts';

describe('Correo electrónico', () => {
  it('acepta correos válidos y rechaza los incompletos', () => {
    expect(isValidEmail('familia@correo.com')).toBe(true);
    expect(isValidEmail('  Maria.Lopez@Dominio.ec ')).toBe(true);
    expect(isValidEmail('sin-arroba.com')).toBe(false);
    expect(isValidEmail('a@b')).toBe(false);
    expect(isValidEmail('con espacio@correo.com')).toBe(false);
    expect(normalizeEmail(' ABC@X.COM ')).toBe('abc@x.com');
  });
});

describe('Contraseña segura', () => {
  it('exige 10 caracteres, mayúscula, minúscula y número', () => {
    expect(passwordIssues('Navidad2026Segura')).toEqual([]);
    expect(passwordIssues('corta1A')).toContain('Usa al menos 10 caracteres.');
    expect(passwordIssues('todo-minuscula-1')).toContain('Incluye al menos una letra mayúscula.');
    expect(passwordIssues('CLAVE-MAYUSCULA-1')).toContain('Incluye al menos una letra minúscula.');
    expect(passwordIssues('SinNumeroAqui')).toContain('Incluye al menos un número.');
  });
});

describe('Nombres', () => {
  it('limpia espacios y acepta letras con tilde y ñ', () => {
    expect(cleanName('  Juan   Carlos ')).toBe('Juan Carlos');
    expect(isValidName('Sofía Peñaranda')).toBe(true);
    expect(isValidName('')).toBe(false);
    expect(isValidName('Dato123')).toBe(false);
    expect(isValidName('x'.repeat(61))).toBe(false);
    expect(fullName('Juan Carlos', 'Andrade')).toBe('Juan Carlos Andrade');
  });
});

describe('Fotografía', () => {
  it('acepta JPG, PNG y WEBP dentro del límite configurado', () => {
    expect(photoIssue({ type: 'image/jpeg', size: 1024 * 1024 }, 5)).toBeNull();
    expect(photoIssue({ type: 'image/png', size: 2 * 1024 * 1024 }, 5)).toBeNull();
    expect(photoIssue({ type: 'image/webp', size: 1000 }, 5)).toBeNull();
  });

  it('rechaza tipos no permitidos, archivos vacíos y archivos demasiado grandes', () => {
    expect(photoIssue({ type: 'application/pdf', size: 1000 }, 5)).toMatch(/JPG, PNG o WEBP/);
    expect(photoIssue({ type: 'image/jpeg', size: 0 }, 5)).toMatch(/vacío/);
    expect(photoIssue({ type: 'image/jpeg', size: 6 * 1024 * 1024 }, 5)).toMatch(/5 MB/);
    // El límite es configurable por evento.
    expect(photoIssue({ type: 'image/jpeg', size: 3 * 1024 * 1024 }, 2)).toMatch(/2 MB/);
  });
});

describe('Enlaces y utilidades', () => {
  it('construye el enlace de invitación sin barra final duplicada', () => {
    expect(inviteUrl('https://amigo.example.com/', 'abc123')).toBe('https://amigo.example.com/invitacion/abc123');
  });

  it('genera el enlace para compartir por WhatsApp con el texto codificado', () => {
    expect(whatsappShareUrl('Hola & bienvenido')).toBe('https://wa.me/?text=Hola%20%26%20bienvenido');
  });

  it('identifica las fotos de demostración y formatea fechas', () => {
    expect(isDemoPhoto('demo/avatars/avatar-01.svg')).toBe(true);
    expect(isDemoPhoto('uid/foto.jpg')).toBe(false);
    expect(formatDate(null)).toBe('Por definir');
    expect(formatDate('2026-12-24')).toMatch(/2026/);
  });
});
