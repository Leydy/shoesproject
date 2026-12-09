import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, Router } from '@angular/router';
import { catchError, map, of } from 'rxjs';
import { AuthService } from './auth.service';

/** Requiere sesión iniciada. */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  return auth.isLoggedIn() || inject(Router).createUrlTree(['/login']);
};

/**
 * Accesos por rol: solo deja entrar a las rutas que están en el menú del usuario
 * (opciones asignadas a sus roles en "Roles y accesos"). Si no tiene acceso, lo
 * manda a su primera opción del menú.
 */
export const accessGuard: CanActivateChildFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return auth.loadMenu().pipe(
    map(() => {
      if (auth.canAccess(state.url)) return true;
      const home = auth.homeLink();
      return home && home !== state.url ? router.parseUrl(home) : router.createUrlTree(['/admin/account']);
    }),
    catchError(() => of(router.createUrlTree(['/login']))),
  );
};
