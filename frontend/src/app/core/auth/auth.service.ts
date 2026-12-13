import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { map, Observable, of, shareReplay, switchMap, tap } from 'rxjs';
import { API } from '../api.service';
import { ApiResponse, AuthResponse, MenuSection, User } from '../models';

const TOKEN_KEY = 'shoes.token';
const USER_KEY = 'shoes.user';

/** Rutas del panel que cualquier usuario autenticado puede abrir (no dependen del menú). */
const ALWAYS_ALLOWED = ['/admin/account'];

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private router = inject(Router);

  private readonly _user = signal<User | null>(readUser());
  private readonly _menu = signal<MenuSection[] | null>(null);
  private menuRequest: Observable<MenuSection[]> | null = null;

  readonly user = this._user.asReadonly();
  /** Menú lateral según los roles del usuario (null = aún no cargado). */
  readonly menu = this._menu.asReadonly();
  readonly isLoggedIn = computed(() => this._user() !== null && !!this.token);
  readonly isAdmin = computed(() => this.hasRole('ADMIN'));
  /** Dueño de la plataforma: no pertenece a ninguna empresa. */
  readonly isSuperAdmin = computed(() => this.hasRole('SUPERADMIN'));
  /** Rutas permitidas, sacadas del menú. */
  readonly allowedLinks = computed(() =>
    (this._menu() ?? []).flatMap((g) => g.children.map((c) => c.link)),
  );

  get token(): string | null {
    return localStorage.getItem(TOKEN_KEY);
  }

  hasRole(role: string): boolean {
    return this._user()?.roles.includes(role) ?? false;
  }

  login(email: string, password: string) {
    return this.http
      .post<ApiResponse<AuthResponse>>(`${API}/auth/login`, { email, password })
      .pipe(
        map((r) => r.data),
        tap((auth) => {
          localStorage.setItem(TOKEN_KEY, auth.token);
          localStorage.setItem(USER_KEY, JSON.stringify(auth.user));
          this._user.set(auth.user);
          this.resetMenu();
        }),
        switchMap((auth) => this.loadMenu().pipe(map(() => auth))),
      );
  }

  /** Carga el menú una sola vez por sesión (o lo recarga con force). */
  loadMenu(force = false): Observable<MenuSection[]> {
    const cached = this._menu();
    if (cached && !force) return of(cached);
    if (!this.menuRequest || force) {
      this.menuRequest = this.http.get<ApiResponse<MenuSection[]>>(`${API}/auth/menu`).pipe(
        map((r) => r.data),
        tap((m) => this._menu.set(m)),
        shareReplay(1),
      );
    }
    return this.menuRequest;
  }

  /** ¿El usuario tiene acceso a esta URL del panel? (coincidencia por prefijo de ruta). */
  canAccess(url: string): boolean {
    const path = url.split(/[?#]/)[0];
    return [...ALWAYS_ALLOWED, ...this.allowedLinks()].some(
      (link) => path === link || path.startsWith(link + '/'),
    );
  }

  /** Primera opción del menú (a donde se entra al abrir el panel). */
  homeLink(): string | null {
    return this.allowedLinks()[0] ?? null;
  }

  logout() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(USER_KEY);
    this._user.set(null);
    this.resetMenu();
    this.router.navigate(['/login']);
  }

  private resetMenu() {
    this._menu.set(null);
    this.menuRequest = null;
  }
}

function readUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_KEY);
    const user = raw ? (JSON.parse(raw) as User) : null;
    // Sesiones guardadas con el formato anterior (un solo "role") se descartan
    return user && Array.isArray(user.roles) ? user : null;
  } catch {
    return null;
  }
}
