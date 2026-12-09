import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, throwError } from 'rxjs';
import { AuthService } from './auth.service';
import { ShopService } from '../shop.service';
import { BRANCH_KEY } from '../branch.service';

/**
 * En la tienda pública (/t/{slug}) manda la cabecera X-Store para que el backend sepa de qué empresa es; en el panel
 * agrega el JWT y la sucursal elegida (X-Branch). Cierra sesión si el backend responde 401.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const store = inject(ShopService).slug();
  // Al iniciar sesión no se manda el token guardado: si es viejo o vencido, el backend respondería 401
  // antes de revisar la contraseña y no se podría volver a entrar.
  const isLogin = req.url.endsWith('/auth/login');
  const token = store || isLogin ? null : auth.token;
  const request = store
    ? req.clone({ setHeaders: { 'X-Store': store } })
    : token
      ? req.clone({ setHeaders: { Authorization: `Bearer ${token}`, ...branchHeader() } })
      : req;

  return next(request).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && token) {
        auth.logout();
      }
      return throwError(() => err);
    }),
  );
};

function branchHeader(): Record<string, string> {
  const id = localStorage.getItem(BRANCH_KEY);
  return id ? { 'X-Branch': id } : {};
}
