import { computed, signal, Signal } from '@angular/core';

export type SortDir = 'asc' | 'desc';

/** Páginas a mostrar con -1 como «…» (1 … 4 5 6 … 20). */
export function pageWindow(totalPages: number, current: number): number[] {
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, i) => i);
  const set = new Set([0, totalPages - 1, current - 1, current, current + 1].filter((p) => p >= 0 && p < totalPages));
  const sorted = [...set].sort((a, b) => a - b);
  const out: number[] = [];
  sorted.forEach((p, i) => {
    if (i && p - sorted[i - 1] > 1) out.push(-1);
    out.push(p);
  });
  return out;
}

/** Quita tildes y pasa a minúsculas para buscar «José» con «jose». */
export function norm(v: unknown): string {
  return String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

export interface ClientListOptions<T, S extends string> {
  /** Filas completas (sin filtrar). */
  items: Signal<T[]>;
  /** Texto en el que se busca, por fila. */
  text?: (row: T) => (string | number | null | undefined)[];
  /** Filtro adicional (filtros de la pantalla); se recalcula cuando cambian sus señales. */
  filter?: (row: T) => boolean;
  /** Valor por el que se ordena cada columna. */
  sorters?: Record<S, (row: T) => string | number | null | undefined>;
  sort?: S;
  dir?: SortDir;
  size?: number;
}

/**
 * Lista en memoria con búsqueda, filtros, orden por columna y paginación (para pantallas cuya API devuelve todo).
 * Mismo comportamiento que la lista de Proveedores, que pagina en el servidor.
 */
export class ClientList<T, S extends string = string> {
  readonly search = signal('');
  readonly page = signal(0);
  readonly size: ReturnType<typeof signal<number>>;
  readonly sort: ReturnType<typeof signal<S | null>>;
  readonly dir: ReturnType<typeof signal<SortDir>>;

  readonly filtered: Signal<T[]>;
  readonly total: Signal<number>;
  readonly totalPages: Signal<number>;
  readonly rows: Signal<T[]>;
  readonly from: Signal<number>;
  readonly to: Signal<number>;
  readonly pages: Signal<number[]>;

  constructor(private readonly o: ClientListOptions<T, S>) {
    this.size = signal(o.size ?? 10);
    this.sort = signal<S | null>(o.sort ?? null);
    this.dir = signal<SortDir>(o.dir ?? 'asc');
    this.filtered = computed(() => {
      const q = norm(this.search().trim());
      const words = q ? q.split(/\s+/) : [];
      let list = o.items().filter((r) => (!o.filter || o.filter(r))
        && (!words.length || !o.text || ((t) => words.every((w) => t.includes(w)))(norm(o.text(r).join(' ')))));
      const key = this.sort();
      const get = key && o.sorters?.[key];
      if (get) {
        const mul = this.dir() === 'asc' ? 1 : -1;
        list = [...list].sort((a, b) => {
          const x = get(a), y = get(b);
          if (x == null && y == null) return 0;
          if (x == null) return 1;
          if (y == null) return -1;
          return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'es', { numeric: true })) * mul;
        });
      }
      return list;
    });
    this.total = computed(() => this.filtered().length);
    this.totalPages = computed(() => Math.max(1, Math.ceil(this.total() / this.size())));
    const cur = computed(() => Math.min(this.page(), this.totalPages() - 1));
    this.rows = computed(() => this.filtered().slice(cur() * this.size(), (cur() + 1) * this.size()));
    this.from = computed(() => (this.total() ? cur() * this.size() + 1 : 0));
    this.to = computed(() => Math.min((cur() + 1) * this.size(), this.total()));
    this.pages = computed(() => pageWindow(this.totalPages(), cur()));
  }

  setSearch(q: string) {
    this.search.set(q);
    this.page.set(0);
  }

  /** Llamar cuando cambia un filtro de la pantalla: vuelve a la primera página. */
  reset() {
    this.page.set(0);
  }

  go(p: number) {
    this.page.set(Math.max(0, Math.min(p, this.totalPages() - 1)));
  }

  setSize(n: number) {
    this.size.set(Number(n));
    this.page.set(0);
  }

  toggleSort(col: S, firstDir: SortDir = 'asc') {
    if (this.sort() === col) this.dir.set(this.dir() === 'asc' ? 'desc' : 'asc');
    else {
      this.sort.set(col);
      this.dir.set(firstDir);
    }
    this.page.set(0);
  }

  /** «col:dir» para un <select> de orden. */
  sortKey() {
    return `${this.sort() ?? ''}:${this.dir()}`;
  }

  setSortKey(key: string) {
    const [col, dir] = key.split(':') as [S, SortDir];
    this.sort.set(col);
    this.dir.set(dir);
    this.page.set(0);
  }

  sortIcon(col: S) {
    return this.sort() !== col ? 'sort' : this.dir() === 'asc' ? 'sort-asc' : 'sort-desc';
  }
}
