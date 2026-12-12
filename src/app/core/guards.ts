import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';
import { AuthService } from './auth.service';

/** Exige sesión. Si no la hay, envía a ingresar y recuerda a dónde iba la persona. */
export const authGuard: CanActivateFn = async (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialized;
  if (auth.isLoggedIn()) return true;
  return router.createUrlTree(['/ingresar'], { queryParams: { returnUrl: state.url } });
};

/** Solo administradores. La protección real está en PostgreSQL; esta guarda solo mejora la experiencia. */
export const adminGuard: CanActivateFn = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  await auth.initialized;
  return auth.isAdmin() ? true : router.createUrlTree(['/participante']);
};
