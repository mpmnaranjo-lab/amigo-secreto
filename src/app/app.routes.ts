import { Routes } from '@angular/router';
import { adminGuard, authGuard } from './core/guards';

export const routes: Routes = [
  { path: '', loadComponent: () => import('./pages/public/welcome.page').then((m) => m.WelcomePage), title: 'Amigo Secreto Familiar' },
  { path: 'registro', loadComponent: () => import('./pages/public/register.page').then((m) => m.RegisterPage), title: 'Registro · Amigo Secreto' },
  { path: 'ingresar', loadComponent: () => import('./pages/public/login.page').then((m) => m.LoginPage), title: 'Ingresar · Amigo Secreto' },
  { path: 'invitacion/:token', loadComponent: () => import('./pages/public/invitation.page').then((m) => m.InvitationPage), title: 'Invitación · Amigo Secreto' },
  { path: 'completar-registro', canActivate: [authGuard], loadComponent: () => import('./pages/public/complete-registration.page').then((m) => m.CompleteRegistrationPage), title: 'Completar registro · Amigo Secreto' },

  {
    path: 'participante',
    canActivate: [authGuard],
    children: [
      { path: '', loadComponent: () => import('./pages/participant/participant-home.page').then((m) => m.ParticipantHomePage), title: 'Mi espacio · Amigo Secreto' },
      { path: 'carta', loadComponent: () => import('./pages/participant/letter.page').then((m) => m.LetterPage), title: 'Mi carta secreta · Amigo Secreto' },
      { path: 'perfil', loadComponent: () => import('./pages/participant/profile.page').then((m) => m.ProfilePage), title: 'Mi perfil · Amigo Secreto' },
    ],
  },

  {
    path: 'admin',
    canActivate: [authGuard, adminGuard],
    loadComponent: () => import('./pages/admin/admin-shell.page').then((m) => m.AdminShellPage),
    children: [
      { path: '', loadComponent: () => import('./pages/admin/dashboard.page').then((m) => m.DashboardPage), title: 'Panel · Administración' },
      { path: 'eventos', loadComponent: () => import('./pages/admin/events.page').then((m) => m.EventsPage), title: 'Eventos · Administración' },
      { path: 'familias', loadComponent: () => import('./pages/admin/families.page').then((m) => m.FamiliesPage), title: 'Familias · Administración' },
      { path: 'participantes', loadComponent: () => import('./pages/admin/participants.page').then((m) => m.ParticipantsPage), title: 'Participantes · Administración' },
      { path: 'relaciones', loadComponent: () => import('./pages/admin/relationships.page').then((m) => m.RelationshipsPage), title: 'Relaciones · Administración' },
      { path: 'restricciones', loadComponent: () => import('./pages/admin/restrictions.page').then((m) => m.RestrictionsPage), title: 'Restricciones · Administración' },
      { path: 'sorteo', loadComponent: () => import('./pages/admin/draw.page').then((m) => m.DrawPage), title: 'Sorteo · Administración' },
      { path: 'resultados', loadComponent: () => import('./pages/admin/results.page').then((m) => m.ResultsPage), title: 'Resultados · Administración' },
      { path: 'revelaciones', loadComponent: () => import('./pages/admin/reveals.page').then((m) => m.RevealsPage), title: 'Revelaciones · Administración' },
    ],
  },

  { path: '**', loadComponent: () => import('./pages/not-found.page').then((m) => m.NotFoundPage), title: 'Página no encontrada' },
];
