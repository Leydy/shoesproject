import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Bale, BALE_GRADES, BaleGrade, Category } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { BaleCard } from './bale-card';
import { categoryVisual, GRADE_INFO, GRADE_STYLE } from './ui';
import { StoreLinkPipe } from './store-link.pipe';

type Sort = 'relevance' | 'price-asc' | 'price-desc' | 'pair-asc' | 'stock';

const PRICE_RANGES = [
  { label: 'Hasta S/ 1,000', min: 0, max: 1000 },
  { label: 'S/ 1,000 – 1,500', min: 1000, max: 1500 },
  { label: 'S/ 1,500 – 2,500', min: 1500, max: 2500 },
  { label: 'Más de S/ 2,500', min: 2500, max: Infinity },
];

/** Vitrina: catálogo con categorías y filtros a un lado. */
@Component({
  selector: 'app-catalog-page',
  imports: [StoreLinkPipe, FormsModule, RouterLink, BaleCard],
  template: `
    @if (!hasFilters()) {
      <!-- Portada -->
      <section class="relative overflow-hidden bg-gradient-to-br from-brand-600 via-brand-500 to-amber-400 text-white">
        <div class="mx-auto grid max-w-7xl items-center gap-6 px-4 py-12 md:grid-cols-[3fr_2fr]">
          <div>
            <p class="mb-2 inline-block rounded-full bg-white/20 px-3 py-1 text-xs font-semibold">Importación directa · Precio mayorista</p>
            <h1 class="text-3xl font-extrabold leading-tight md:text-5xl">Fardos de zapatillas para tu negocio</h1>
            <p class="mt-3 max-w-lg text-brand-50">Primera, segunda y mixto de USA, Corea y más. Compra en línea,
              reserva sin costo o pregúntanos lo que necesites.</p>
            <div class="mt-6 flex flex-wrap gap-3">
              <a href="#catalogo" class="btn bg-white text-brand-700 hover:bg-brand-50">Ver catálogo</a>
              <a [href]="shop.whatsappLink('Hola, quiero asesoría para comprar fardos')" target="_blank" rel="noopener"
                 class="btn border border-white/60 text-white hover:bg-white/10">💬 Asesoría por WhatsApp</a>
            </div>
          </div>
          <div class="hidden text-center text-[9rem] leading-none drop-shadow-xl md:block">👟</div>
        </div>
      </section>

      <!-- Beneficios -->
      <section class="border-b border-slate-200 bg-white">
        <div class="mx-auto grid max-w-7xl grid-cols-2 gap-4 px-4 py-5 text-sm md:grid-cols-4">
          @for (b of benefits; track b.title) {
            <div class="flex items-center gap-3">
              <span class="text-2xl">{{ b.icon }}</span>
              <div><p class="font-semibold">{{ b.title }}</p><p class="text-xs text-slate-500">{{ b.text }}</p></div>
            </div>
          }
        </div>
      </section>

      <!-- Categorías destacadas -->
      <section class="mx-auto max-w-7xl px-4 pt-8">
        <div class="grid grid-cols-2 gap-3 md:grid-cols-4">
          @for (c of categories(); track c.id) {
            <button (click)="setCategory(c.id)"
                    class="card flex items-center gap-3 bg-gradient-to-br p-4 text-left transition hover:shadow-md {{ visual(c.name).bg }}">
              <span class="text-3xl">{{ visual(c.name).emoji }}</span>
              <span><span class="block font-bold">{{ c.name }}</span>
                <span class="text-xs text-slate-600">{{ countByCategory()[c.id] ?? 0 }} fardos</span></span>
            </button>
          }
        </div>
      </section>
    }

    <div id="catalogo" class="mx-auto grid max-w-7xl gap-6 px-4 py-8 lg:grid-cols-[16rem_1fr]">
      <!-- Filtros laterales -->
      <aside [class.hidden]="!showFilters()" class="lg:block">
        <div class="card sticky top-24 space-y-6 p-4 text-sm">
          <div class="flex items-center justify-between">
            <p class="font-bold">Filtros</p>
            @if (hasFilters()) {
              <button class="text-xs font-semibold text-brand-700 hover:underline" (click)="clear()">Limpiar</button>
            }
          </div>

          <div>
            <p class="label">Categorías</p>
            <button class="side-item" [class.active]="categoryId() === null" (click)="setCategory(null)">
              <span>🗂️ Todas</span><span class="count">{{ activeBales().length }}</span>
            </button>
            @for (c of categories(); track c.id) {
              <button class="side-item" [class.active]="categoryId() === c.id" (click)="setCategory(c.id)">
                <span>{{ visual(c.name).emoji }} {{ c.name }}</span><span class="count">{{ countByCategory()[c.id] ?? 0 }}</span>
              </button>
            }
          </div>

          <div>
            <p class="label">Calidad</p>
            @for (g of grades; track g) {
              <label class="flex cursor-pointer items-center gap-2 py-1" [title]="gradeInfo[g]">
                <input type="checkbox" [checked]="selectedGrades().includes(g)" (change)="toggleGrade(g)" />
                <span class="rounded-full px-2 py-0.5 text-xs font-semibold {{ gradeStyle[g] }}">{{ g }}</span>
                <span class="count ml-auto">{{ countByGrade()[g] ?? 0 }}</span>
              </label>
            }
          </div>

          <div>
            <p class="label">Precio</p>
            @for (r of priceRanges; track r.label; let i = $index) {
              <label class="flex cursor-pointer items-center gap-2 py-1">
                <input type="radio" name="price" [checked]="priceRange() === i" (change)="priceRange.set(i)" />
                {{ r.label }}
              </label>
            }
            @if (priceRange() !== null) {
              <button class="mt-1 text-xs text-slate-500 hover:underline" (click)="priceRange.set(null)">Cualquier precio</button>
            }
          </div>

          @if (origins().length > 1) {
            <div>
              <p class="label">Origen</p>
              @for (o of origins(); track o) {
                <label class="flex cursor-pointer items-center gap-2 py-1">
                  <input type="checkbox" [checked]="selectedOrigins().includes(o)" (change)="toggleOrigin(o)" />
                  {{ o }}
                </label>
              }
            </div>
          }

          <div class="space-y-2 border-t border-slate-100 pt-4">
            <label class="flex cursor-pointer items-center gap-2">
              <input type="checkbox" [checked]="inStock()" (change)="inStock.set(!inStock())" /> Solo con stock
            </label>
            <label class="flex cursor-pointer items-center gap-2">
              <input type="checkbox" [checked]="onlyFavorites()" (change)="setFavorites(!onlyFavorites())" /> ❤️ Mis favoritos
            </label>
          </div>
        </div>
      </aside>

      <!-- Resultados -->
      <section>
        <div class="mb-4 flex flex-wrap items-center gap-3">
          <div class="flex-1">
            <h2 class="text-xl font-bold">{{ title() }}</h2>
            <p class="text-sm text-slate-500">
              {{ results().length }} {{ results().length === 1 ? 'fardo' : 'fardos' }}
              @if (q()) { para «{{ q() }}» <button class="text-brand-700 hover:underline" (click)="setQuery(null)">✕</button> }
            </p>
          </div>
          <button class="btn-ghost border border-slate-300 lg:hidden" (click)="showFilters.set(!showFilters())">⚙️ Filtros</button>
          <select class="input w-auto" [ngModel]="sort()" (ngModelChange)="sort.set($event)" aria-label="Ordenar">
            <option value="relevance">Destacados</option>
            <option value="price-asc">Precio: menor a mayor</option>
            <option value="price-desc">Precio: mayor a menor</option>
            <option value="pair-asc">Menor precio por par</option>
            <option value="stock">Más stock</option>
          </select>
        </div>

        @if (loading()) {
          <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            @for (i of [1, 2, 3, 4, 5, 6]; track i) {
              <div class="card h-80 animate-pulse bg-slate-100"></div>
            }
          </div>
        } @else {
          <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            @for (b of results(); track b.id) {
              <app-bale-card [bale]="b" />
            } @empty {
              <div class="card col-span-full p-10 text-center">
                <p class="text-4xl">🔎</p>
                <p class="mt-2 font-semibold">No encontramos fardos con esos filtros</p>
                <p class="text-sm text-slate-500">Prueba otra búsqueda o pregúntanos: te avisamos cuando llegue.</p>
                <div class="mt-4 flex justify-center gap-2">
                  <button class="btn-ghost border border-slate-300" (click)="clear()">Limpiar filtros</button>
                  <a [routerLink]="'/contacto' | store" class="btn-primary">Hacer una consulta</a>
                </div>
              </div>
            }
          </div>
        }
      </section>
    </div>
  `,
  styles: `
    .side-item {
      display: flex;
      width: 100%;
      align-items: center;
      justify-content: space-between;
      border-radius: 0.5rem;
      padding: 0.35rem 0.5rem;
      text-align: left;
    }
    .side-item:hover { background: var(--color-slate-100); }
    .side-item.active { background: var(--color-brand-50); color: var(--color-brand-700); font-weight: 600; }
    .count { font-size: 0.7rem; color: var(--color-slate-400); }
  `,
})
export class CatalogPage implements OnInit {
  private api = inject(ApiService);
  private router = inject(Router);
  protected shop = inject(ShopService);
  private params = toSignal(inject(ActivatedRoute).queryParamMap);

  readonly grades = BALE_GRADES;
  readonly gradeStyle = GRADE_STYLE;
  readonly gradeInfo = GRADE_INFO;
  readonly priceRanges = PRICE_RANGES;
  readonly visual = categoryVisual;
  readonly benefits = [
    { icon: '🚚', title: 'Envíos a todo el Perú', text: 'Por agencia o delivery en Lima' },
    { icon: '⏳', title: 'Reserva sin costo', text: 'Te lo apartamos 48 horas' },
    { icon: '✅', title: 'Calidad verificada', text: 'Primera, segunda y mixto' },
    { icon: '💬', title: 'Atención personalizada', text: 'Chat, WhatsApp y consultas' },
  ];

  readonly categories = signal<Category[]>([]);
  readonly bales = signal<Bale[]>([]);
  readonly loading = signal(true);
  readonly showFilters = signal(false);

  // Filtros en la URL (se pueden compartir): q, cat, fav
  readonly q = computed(() => this.params()?.get('q') ?? '');
  readonly categoryId = computed(() => {
    const c = this.params()?.get('cat');
    return c ? Number(c) : null;
  });
  readonly onlyFavorites = computed(() => this.params()?.get('fav') === '1');

  // Filtros locales
  readonly selectedGrades = signal<BaleGrade[]>([]);
  readonly selectedOrigins = signal<string[]>([]);
  readonly priceRange = signal<number | null>(null);
  readonly inStock = signal(true);
  readonly sort = signal<Sort>('relevance');

  readonly activeBales = computed(() => this.bales().filter((b) => b.active));
  readonly origins = computed(() =>
    [...new Set(this.activeBales().map((b) => b.origin).filter((o): o is string => !!o))].sort(),
  );
  readonly countByCategory = computed(() => countBy(this.activeBales(), (b) => b.categoryId));
  readonly countByGrade = computed(() => countBy(this.activeBales(), (b) => b.grade));

  readonly hasFilters = computed(
    () =>
      !!this.q() ||
      this.categoryId() !== null ||
      this.onlyFavorites() ||
      this.selectedGrades().length > 0 ||
      this.selectedOrigins().length > 0 ||
      this.priceRange() !== null,
  );

  readonly title = computed(() => {
    if (this.onlyFavorites()) return '❤️ Mis favoritos';
    const cat = this.categories().find((c) => c.id === this.categoryId());
    return cat ? `Fardos ${cat.name.toLowerCase()}` : 'Todos los fardos';
  });

  readonly results = computed(() => {
    const q = normalize(this.q());
    const grades = this.selectedGrades();
    const origins = this.selectedOrigins();
    const range = this.priceRange() !== null ? PRICE_RANGES[this.priceRange()!] : null;
    const favs = this.shop.favorites();
    const list = this.activeBales().filter(
      (b) =>
        (!q || normalize(`${b.name} ${b.code} ${b.description ?? ''} ${b.origin ?? ''} ${b.categoryName} ${b.grade}`).includes(q)) &&
        (this.categoryId() === null || b.categoryId === this.categoryId()) &&
        (grades.length === 0 || grades.includes(b.grade)) &&
        (origins.length === 0 || (b.origin && origins.includes(b.origin))) &&
        (!range || (b.price >= range.min && b.price < range.max)) &&
        (!this.inStock() || b.stock > 0) &&
        (!this.onlyFavorites() || favs.includes(b.id)),
    );
    const perPair = (b: Bale) => (b.pairsApprox ? b.price / b.pairsApprox : Infinity);
    const sorters: Record<Sort, (a: Bale, b: Bale) => number> = {
      relevance: (a, b) => Number(b.stock > 0) - Number(a.stock > 0) || a.name.localeCompare(b.name),
      'price-asc': (a, b) => a.price - b.price,
      'price-desc': (a, b) => b.price - a.price,
      'pair-asc': (a, b) => perPair(a) - perPair(b),
      stock: (a, b) => b.stock - a.stock,
    };
    return [...list].sort(sorters[this.sort()]);
  });

  ngOnInit() {
    this.api.categories(true).subscribe((c) => this.categories.set(c));
    this.api.bales({ active: true, size: 100 }).subscribe({
      next: (p) => {
        this.bales.set(p.content);
        this.loading.set(false);
      },
      error: () => this.loading.set(false),
    });
  }

  setCategory(id: number | null) {
    this.navigate({ cat: id });
    document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
  }

  setQuery(q: string | null) {
    this.navigate({ q });
  }

  setFavorites(on: boolean) {
    this.navigate({ fav: on ? 1 : null });
  }

  toggleGrade(g: BaleGrade) {
    this.selectedGrades.update((list) => (list.includes(g) ? list.filter((x) => x !== g) : [...list, g]));
  }

  toggleOrigin(o: string) {
    this.selectedOrigins.update((list) => (list.includes(o) ? list.filter((x) => x !== o) : [...list, o]));
  }

  clear() {
    this.selectedGrades.set([]);
    this.selectedOrigins.set([]);
    this.priceRange.set(null);
    this.router.navigate([this.shop.url('/')]);
  }

  private navigate(params: Record<string, string | number | null>) {
    this.router.navigate([this.shop.url('/')], { queryParams: params, queryParamsHandling: 'merge' });
  }
}

function countBy<T, K extends string | number>(list: T[], key: (t: T) => K): Partial<Record<K, number>> {
  return list.reduce(
    (acc, item) => {
      const k = key(item);
      acc[k] = (acc[k] ?? 0) + 1;
      return acc;
    },
    {} as Partial<Record<K, number>>,
  );
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}
