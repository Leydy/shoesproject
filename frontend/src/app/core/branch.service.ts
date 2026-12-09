import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { ApiService } from './api.service';
import { AuthService } from './auth/auth.service';
import { Branch } from './models';

export const BRANCH_KEY = 'shoes.branch';

/**
 * Sucursal en la que se trabaja en el panel. El ADMIN puede cambiarla; el vendedor queda en la suya.
 * El interceptor la manda en la cabecera X-Branch (el backend vuelve a validarla).
 */
@Injectable({ providedIn: 'root' })
export class BranchService {
  private api = inject(ApiService);
  private auth = inject(AuthService);

  readonly branches = signal<Branch[]>([]);
  private readonly selected = signal<number | null>(readSelected());

  readonly active = computed(() => this.branches().filter((b) => b.active));
  /** Solo tiene sentido mostrar sucursales si hay más de una. */
  readonly multi = computed(() => this.active().length > 1);
  readonly canChoose = computed(() => this.auth.isAdmin());

  readonly currentId = computed<number | null>(() => {
    const list = this.active();
    const own = this.auth.user()?.branchId ?? null;
    const main = list.find((b) => b.isMain)?.id ?? list[0]?.id ?? null;
    const has = (id: number | null) => id !== null && list.some((b) => b.id === id);
    if (!list.length) return this.selected() ?? own;
    if (this.canChoose() && has(this.selected())) return this.selected();
    return has(own) ? own : main;
  });

  readonly current = computed(() => this.branches().find((b) => b.id === this.currentId()) ?? null);

  constructor() {
    // Lo elegido queda guardado para la próxima vez (y para la cabecera X-Branch)
    effect(() => {
      const id = this.currentId();
      if (id !== null) localStorage.setItem(BRANCH_KEY, String(id));
    });
  }

  load() {
    this.api.branches().subscribe({ next: (b) => this.branches.set(b), error: () => this.branches.set([]) });
  }

  name(id: number | null | undefined): string {
    return this.branches().find((b) => b.id === id)?.name ?? '';
  }

  /** Cambia de sucursal y recarga la página para que todo se vea de esa sucursal. */
  choose(id: number) {
    if (id === this.currentId()) return;
    localStorage.setItem(BRANCH_KEY, String(id));
    this.selected.set(id);
    location.reload();
  }
}

function readSelected(): number | null {
  const v = Number(localStorage.getItem(BRANCH_KEY));
  return Number.isFinite(v) && v > 0 ? v : null;
}
