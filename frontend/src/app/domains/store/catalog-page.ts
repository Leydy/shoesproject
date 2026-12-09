import { CurrencyPipe } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, OnInit, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { ApiService } from '../../core/api.service';
import { Bale, BALE_GENDERS, BALE_GRADES, BaleGender, BaleGrade, Category } from '../../core/models';
import { ShopService } from '../../core/shop.service';
import { BaleCard } from './bale-card';
import { categoryVisual, GRADE_INFO, GRADE_STYLE } from './ui';

const PAGE_SIZE = 24;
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
  imports: [StoreLinkPipe, FormsModule, RouterLink, BaleCard, CurrencyPipe],
  template: `
    @if (!hasFilters()) {
      <!-- Portada: carrusel de banners -->
      <section class="relative mx-auto max-w-[1500px]">
        <div class="hero relative h-[280px] overflow-hidden md:h-[380px]">
          @for (s of slides(); track $index; let i = $index) {
            @if (i === slide()) {
              <div class="absolute inset-0 bg-gradient-to-br {{ s.bg }}" animate.enter="anim-fade-in">
                <span class="mk-blob left-[8%] top-[-20%] h-72 w-72 bg-white/40"></span>
                <span class="mk-blob right-[12%] top-[10%] h-64 w-64 bg-amber-300/50 [animation-delay:-4s]"></span>
                <div class="relative mx-auto flex h-full max-w-6xl items-start justify-between gap-6 px-16 pt-7 md:pt-9">
                  <div class="max-w-2xl text-white">
                    <span class="mk-glass inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-semibold">✨ {{ s.kicker }}</span>
                    <h1 class="mt-3 text-[1.7rem] font-black leading-[1.08] tracking-tight drop-shadow md:text-[2.6rem]">{{ s.title }}</h1>
                    <p class="mt-2 max-w-md text-[15px] text-white/90">{{ s.text }}</p>
                  </div>
                  <span class="mk-float hidden text-[7rem] leading-none drop-shadow-[0_25px_25px_rgba(0,0,0,0.35)] md:block">{{ s.emoji }}</span>
                </div>
              </div>
            }
          }
          <button type="button" class="hero-nav left-3" (click)="go(-1)" aria-label="Banner anterior">‹</button>
          <button type="button" class="hero-nav right-3" (click)="go(1)" aria-label="Banner siguiente">›</button>
          <div class="pointer-events-none absolute inset-x-0 bottom-0 h-40 bg-gradient-to-t from-[var(--mk-bg)] to-transparent"></div>
        </div>

        <!-- Tarjetas de categoría con 4 fotos (sobre el banner) -->
        <div class="relative z-10 -mt-28 grid gap-5 px-4 sm:grid-cols-2 md:-mt-[9.5rem] lg:grid-cols-4">
          @for (c of categoryCards(); track c.id) {
            <div class="mk-box mk-lift flex flex-col p-5">
              <h2 class="mk-h2 mb-3">{{ c.name }}</h2>
              <div class="grid flex-1 grid-cols-2 gap-x-3 gap-y-2">
                @for (b of c.items; track b.id) {
                  <a [routerLink]="['/fardo', b.id] | store" class="group block">
                    <span class="block aspect-square overflow-hidden rounded-xl bg-[#f4f5f7]">
                      @if (shop.photos(b)[0]; as src) {
                        <img [src]="src" [alt]="b.name" loading="lazy" class="h-full w-full object-cover transition group-hover:scale-105" />
                      } @else {
                        <span class="flex h-full items-center justify-center text-4xl">{{ visual(c.name).emoji }}</span>
                      }
                    </span>
                    <span class="mt-1 block truncate text-[12px] text-slate-700">{{ b.code }} · {{ b.grade.toLowerCase() }}</span>
                  </a>
                }
              </div>
              <button class="mk-link mt-3 self-start text-[13px]" (click)="setCategory(c.id)">Ver los {{ countByCategory()[c.id] ?? 0 }} fardos</button>
            </div>
          }
        </div>
      </section>

      <!-- Compra por género y garantías -->
      <div class="mx-auto max-w-[1500px] px-4 pt-6">
        <div class="mk-box flex flex-wrap items-center gap-3 p-4">
          <span class="mr-1 text-[15px] font-bold">Compra por:</span>
          @for (g of genders(); track g.value) {
            <button class="mk-pill" (click)="toggleGender(g.value); scrollToCatalog()">
              <span>{{ genderIcon[g.value] }}</span> {{ g.label }} <span class="text-[12px] font-medium text-slate-400">{{ g.count }}</span>
            </button>
          }
          <div class="ml-auto hidden flex-wrap gap-5 text-[12.5px] text-slate-600 xl:flex">
            @for (t of benefits(); track t.title) {
              <span class="flex items-center gap-2"><span class="flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-base">{{ t.icon }}</span>
                <span><b class="block text-slate-900">{{ t.title }}</b>{{ t.text }}</span></span>
            }
          </div>
        </div>
      </div>

      <!-- Carruseles -->
      <div class="mx-auto max-w-[1500px] space-y-5 px-4 pt-5">
        @if (newest().length) {
          <section class="mk-box p-5">
            <div class="mb-3 flex items-baseline gap-4">
              <h2 class="mk-title">Recién llegados</h2>
              <button class="mk-link text-[13px]" (click)="sort.set('relevance'); scrollToCatalog()">Ver todos</button>
            </div>
            <div class="mk-scroll">
              @for (b of newest(); track b.id) { <div class="w-[13.5rem]"><app-bale-card [bale]="b" [compact]="true" /></div> }
            </div>
          </section>
        }
        @if (cheapest().length) {
          <section class="mk-box p-5">
            <div class="mb-3 flex items-baseline gap-4">
              <h2 class="mk-title">Menor precio por par</h2>
              <button class="mk-link text-[13px]" (click)="sort.set('pair-asc'); scrollToCatalog()">Ver más</button>
            </div>
            <div class="mk-scroll">
              @for (b of cheapest(); track b.id) {
                <a [routerLink]="['/fardo', b.id] | store" class="group w-[11rem]">
                  <span class="block aspect-square overflow-hidden rounded bg-[#f7f7f7]">
                    @if (shop.photos(b)[0]; as src) { <img [src]="src" [alt]="b.name" loading="lazy" class="h-full w-full object-cover transition group-hover:scale-105" /> }
                    @else { <span class="flex h-full items-center justify-center text-5xl">{{ visual(b.categoryName).emoji }}</span> }
                  </span>
                  <span class="mt-1.5 inline-flex items-center gap-1.5">
                    <span class="mk-badge-deal">{{ b.price / b.pairsApprox! | currency: 'PEN' : 'S/ ' : '1.2-2' }}/par</span>
                  </span>
                  <span class="mt-1 line-clamp-2 block text-[13px] text-slate-700 group-hover:text-[var(--mk-link-hover)]">{{ b.name }}</span>
                </a>
              }
            </div>
          </section>
        }
      </div>
    }

    <div id="catalogo" class="mx-auto max-w-[1500px] px-4 pt-5">
      <!-- Barra de resultados -->
      <div class="mk-box mb-4 flex flex-wrap items-center gap-3 px-4 py-2.5 shadow-sm">
        <p class="flex-1 text-[14px]">
          @if (results().length) { {{ pageStart() + 1 }}-{{ pageEnd() }} de {{ results().length }} resultados }
          @else { 0 resultados }
          @if (q()) { para <b class="text-[#c45500]">«{{ q() }}»</b> <button class="mk-link ml-1" (click)="setQuery(null)">quitar</button> }
          @else { en <b class="text-[#c45500]">{{ title() }}</b> }
        </p>
        <button class="mk-btn mk-btn-plain lg:hidden" (click)="showFilters.set(!showFilters())">Filtros</button>
        <label class="flex items-center gap-2 text-[13px]">
          <span class="text-slate-600">Ordenar por:</span>
          <select class="sort-sel" [ngModel]="sort()" (ngModelChange)="sort.set($event); page.set(0)" aria-label="Ordenar">
            <option value="relevance">Destacados</option>
            <option value="price-asc">Precio: menor a mayor</option>
            <option value="price-desc">Precio: mayor a menor</option>
            <option value="pair-asc">Menor precio por par</option>
            <option value="stock">Más stock</option>
          </select>
        </label>
      </div>

      <div class="grid gap-5 lg:grid-cols-[15rem_1fr]">
        <!-- Filtros laterales -->
        <aside [class.hidden]="!showFilters()" class="lg:block">
          <div class="side sticky top-32 space-y-5 text-[14px]">
            @if (hasFilters()) {
              <button class="mk-link text-[13px]" (click)="clear()">‹ Quitar todos los filtros</button>
            }
            <div>
              <p class="side-title">Categoría</p>
              <button class="side-link" [class.on]="categoryId() === null" (click)="setCategory(null)">Todas <span class="count">({{ activeBales().length }})</span></button>
              @for (c of categories(); track c.id) {
                <button class="side-link" [class.on]="categoryId() === c.id" (click)="setCategory(c.id)">{{ c.name }} <span class="count">({{ countByCategory()[c.id] ?? 0 }})</span></button>
              }
            </div>
            <div>
              <p class="side-title">Calidad</p>
              @for (g of grades; track g) {
                <label class="side-check" [title]="gradeInfo[g]">
                  <input type="checkbox" [checked]="selectedGrades().includes(g)" (change)="toggleGrade(g); page.set(0)" />
                  {{ g.charAt(0) + g.slice(1).toLowerCase() }} <span class="count">({{ countByGrade()[g] ?? 0 }})</span>
                </label>
              }
            </div>
            @if (genders().length) {
              <div>
                <p class="side-title">Para</p>
                @for (g of genders(); track g.value) {
                  <label class="side-check">
                    <input type="checkbox" [checked]="selectedGenders().includes(g.value)" (change)="toggleGender(g.value)" />
                    {{ g.label }} <span class="count">({{ g.count }})</span>
                  </label>
                }
              </div>
            }
            @if (brands().length) {
              <div>
                <p class="side-title">Marca</p>
                @for (br of (showAllBrands() ? brands() : brands().slice(0, 8)); track br.name) {
                  <label class="side-check">
                    <input type="checkbox" [checked]="selectedBrands().includes(br.name)" (change)="toggleBrand(br.name)" />
                    {{ br.name }} <span class="count">({{ br.count }})</span>
                  </label>
                }
                @if (brands().length > 8) {
                  <button class="mk-link text-[13px]" (click)="showAllBrands.set(!showAllBrands())">{{ showAllBrands() ? '‹ Ver menos' : 'Ver las ' + brands().length + ' marcas' }}</button>
                }
              </div>
            }
            <div>
              <p class="side-title">Precio</p>
              @for (r of priceRanges; track r.label; let i = $index) {
                <button class="side-link" [class.on]="priceRange() === i" (click)="priceRange.set(priceRange() === i ? null : i); page.set(0)">{{ r.label }}</button>
              }
              @if (priceRange() !== null) { <button class="mk-link text-[13px]" (click)="priceRange.set(null)">‹ Cualquier precio</button> }
            </div>
            @if (origins().length > 1) {
              <div>
                <p class="side-title">Origen</p>
                @for (o of origins(); track o) {
                  <label class="side-check"><input type="checkbox" [checked]="selectedOrigins().includes(o)" (change)="toggleOrigin(o); page.set(0)" /> {{ o }}</label>
                }
              </div>
            }
            <div>
              <p class="side-title">Disponibilidad</p>
              <label class="side-check"><input type="checkbox" [checked]="inStock()" (change)="inStock.set(!inStock()); page.set(0)" /> Solo con stock</label>
              <label class="side-check"><input type="checkbox" [checked]="onlyFavorites()" (change)="setFavorites(!onlyFavorites())" /> Mis favoritos</label>
            </div>
          </div>
        </aside>

        <!-- Resultados -->
        <section>
          @if (loading()) {
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              @for (i of [1, 2, 3, 4, 5, 6, 7, 8]; track i) { <div class="mk-box h-[26rem] animate-pulse"></div> }
            </div>
          } @else {
            <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              @for (b of pageItems(); track b.id) {
                <app-bale-card [bale]="b" />
              } @empty {
                <div class="mk-box col-span-full p-10 text-center">
                  <p class="text-lg font-bold">No hay resultados para tu búsqueda</p>
                  <p class="mt-1 text-slate-600">Prueba otra palabra o quita filtros. También puedes preguntarnos: te avisamos cuando llegue.</p>
                  <div class="mt-4 flex justify-center gap-2">
                    <button class="mk-btn mk-btn-plain" (click)="clear()">Quitar filtros</button>
                    <a [routerLink]="'/contacto' | store" class="mk-btn mk-btn-cart">Hacer una consulta</a>
                  </div>
                </div>
              }
            </div>
            @if (pages() > 1) {
              <nav class="mt-6 flex justify-center" aria-label="Páginas">
                <div class="pager">
                  <button [disabled]="page() === 0" (click)="goPage(page() - 1)">‹ Anterior</button>
                  @for (p of pageList(); track $index) {
                    @if (p === -1) { <span class="gap">…</span> }
                    @else { <button [class.on]="p === page()" (click)="goPage(p)">{{ p + 1 }}</button> }
                  }
                  <button [disabled]="page() >= pages() - 1" (click)="goPage(page() + 1)">Siguiente ›</button>
                </div>
              </nav>
            }
          }
        </section>
      </div>
    </div>
  `,
  styles: `
    .hero-nav { position: absolute; top: 16%; z-index: 6; display: flex; height: 2.75rem; width: 2.75rem; align-items: center; justify-content: center; border-radius: 999px; background: rgba(255,255,255,0.18); backdrop-filter: blur(8px); font-size: 1.8rem; color: #fff; transition: background 0.2s; }
    .hero-nav:hover { background: rgba(255,255,255,0.32); }
    .side-title { margin-bottom: 0.3rem; font-weight: 700; }
    .side-link { display: block; width: 100%; padding: 0.12rem 0; text-align: left; color: #0f1111; }
    .side-link:hover { color: var(--mk-link-hover); }
    .side-link.on { font-weight: 700; }
    .side-check { display: flex; cursor: pointer; align-items: center; gap: 0.5rem; padding: 0.12rem 0; }
    .side-check input { height: 1rem; width: 1rem; accent-color: #007185; }
    .count { font-size: 12px; color: #565959; font-weight: 400; }
    .sort-sel { border-radius: 8px; border: 1px solid #d5d9d9; background: #f0f2f2; padding: 0.3rem 0.5rem; font-size: 13px; box-shadow: 0 2px 5px rgba(15, 17, 17, 0.15); }
    .pager { display: flex; overflow: hidden; border-radius: 8px; border: 1px solid #d5d9d9; background: #fff; }
    .pager button, .pager .gap { min-width: 2.6rem; padding: 0.55rem 0.9rem; font-size: 14px; }
    .pager button + button, .pager .gap { border-left: 1px solid #d5d9d9; }
    .pager button:hover:not(:disabled):not(.on) { background: #f7fafa; }
    .pager button:disabled { color: #a2a6a6; }
    .pager .on { border: 1px solid #0f1111; font-weight: 700; }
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
  /** Garantías y banners con los datos de la tienda (horas de reserva, envíos, medios de pago, orígenes). */
  readonly benefits = computed(() => {
    const i = this.shop.info();
    const h = i?.reservationHours ?? 48;
    return [
      { icon: '🚚', title: 'Envíos', text: i?.shipping ? i.shipping.split(/[.;]/)[0] : 'A todo el Perú' },
      { icon: '⏳', title: 'Reserva sin costo', text: `Te lo apartamos ${h} horas` },
      { icon: '💳', title: 'Pagos', text: (i?.paymentMethods ?? []).slice(0, 3).join(', ') || 'Varios medios' },
    ];
  });

  readonly slides = computed(() => {
    const i = this.shop.info();
    const h = i?.reservationHours ?? 48;
    const origins = this.origins().slice(0, 3).join(', ');
    const grades = this.grades.filter((g) => this.countByGrade()[g]).map((g) => g.toLowerCase()).join(', ');
    return [
      { kicker: i?.slogan || 'Importación directa · Precio mayorista', title: i?.name ? `${i.name}: fardos para tu negocio` : 'Fardos para tu negocio', emoji: '👟',
        text: `${this.activeBales().length} fardos${grades ? ' de calidad ' + grades : ''}${origins ? ' importados de ' + origins : ''}.`,
        bg: 'from-[#0f172a] via-[#1e3a8a] to-[#0ea5e9]' },
      { kicker: 'Reserva sin costo', title: `Te lo apartamos ${h} horas`, emoji: '⏳',
        text: `Elige tu fardo, resérvalo gratis y concrétalo en ${i?.address ? 'tienda (' + i.address + ')' : 'tienda'} o por WhatsApp.`,
        bg: 'from-[#4c1d95] via-[#7c3aed] to-[#ec4899]' },
      { kicker: 'Envíos y pagos', title: i?.shipping ? i.shipping.split(/[.;]/)[0] : 'Envíos a todo el Perú', emoji: '🚚',
        text: `Paga con ${(i?.paymentMethods ?? ['Yape', 'Plin', 'transferencia']).join(', ')}.`,
        bg: 'from-[#7c2d12] via-[#ea580c] to-[#fbbf24]' },
    ];
  });
  readonly slide = signal(0);
  readonly genderIcon: Record<string, string> = { HOMBRE: '👞', MUJER: '👠', NINOS: '🧒', UNISEX: '👟', MIXTO: '🎁' };
  readonly page = signal(0);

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
  readonly selectedGenders = signal<BaleGender[]>([]);
  readonly selectedBrands = signal<string[]>([]);
  readonly showAllBrands = signal(false);
  readonly inStock = signal(true);
  readonly sort = signal<Sort>('relevance');

  readonly activeBales = computed(() => this.bales().filter((b) => b.active));
  readonly origins = computed(() =>
    [...new Set(this.activeBales().map((b) => b.origin).filter((o): o is string => !!o))].sort(),
  );
  readonly genders = computed(() => {
    const c = countBy(this.activeBales().filter((b) => b.gender), (b) => b.gender as BaleGender);
    return BALE_GENDERS.filter((g) => c[g.value]).map((g) => ({ ...g, count: c[g.value] ?? 0 }));
  });
  readonly brands = computed(() => {
    const c: Record<string, number> = {};
    this.activeBales().forEach((b) => brandList(b).forEach((x) => (c[x] = (c[x] ?? 0) + 1)));
    return Object.entries(c).map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  });
  readonly countByCategory = computed(() => countBy(this.activeBales(), (b) => b.categoryId));
  readonly countByGrade = computed(() => countBy(this.activeBales(), (b) => b.grade));

  readonly hasFilters = computed(
    () =>
      !!this.q() ||
      this.categoryId() !== null ||
      this.onlyFavorites() ||
      this.selectedGrades().length > 0 ||
      this.selectedOrigins().length > 0 ||
      this.selectedGenders().length > 0 ||
      this.selectedBrands().length > 0 ||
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
        (!q || normalize(`${b.name} ${b.code} ${b.description ?? ''} ${b.origin ?? ''} ${b.categoryName} ${b.grade} ${b.brands ?? ''} ${b.colors ?? ''} ${b.sizeRange ?? ''}`).includes(q)) &&
        (this.categoryId() === null || b.categoryId === this.categoryId()) &&
        (grades.length === 0 || grades.includes(b.grade)) &&
        (origins.length === 0 || (b.origin && origins.includes(b.origin))) &&
        (this.selectedGenders().length === 0 || (!!b.gender && this.selectedGenders().includes(b.gender))) &&
        (this.selectedBrands().length === 0 || brandList(b).some((x) => this.selectedBrands().includes(x))) &&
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

  /** Cuatro categorías con más fardos, cada una con cuatro fotos. */
  readonly categoryCards = computed(() => {
    const withStock = this.activeBales().filter((b) => b.stock > 0);
    return this.categories()
      .map((c) => ({ ...c, items: withStock.filter((b) => b.categoryId === c.id)
        .sort((a, b) => Number(this.shop.photos(b).length > 0) - Number(this.shop.photos(a).length > 0)).slice(0, 4) }))
      .filter((c) => c.items.length >= 2)
      .sort((a, b) => (this.countByCategory()[b.id] ?? 0) - (this.countByCategory()[a.id] ?? 0))
      .slice(0, 4);
  });
  readonly newest = computed(() => this.activeBales().filter((b) => b.stock > 0).sort((a, b) => b.id - a.id).slice(0, 14));
  readonly cheapest = computed(() => this.activeBales().filter((b) => b.stock > 0 && b.pairsApprox)
    .sort((a, b) => a.price / a.pairsApprox! - b.price / b.pairsApprox!).slice(0, 14));

  // ---- páginas de resultados
  readonly pages = computed(() => Math.ceil(this.results().length / PAGE_SIZE));
  readonly pageStart = computed(() => Math.min(this.page(), Math.max(0, this.pages() - 1)) * PAGE_SIZE);
  readonly pageEnd = computed(() => Math.min(this.results().length, this.pageStart() + PAGE_SIZE));
  readonly pageItems = computed(() => this.results().slice(this.pageStart(), this.pageEnd()));
  readonly pageList = computed(() => {
    const n = this.pages(), cur = this.page();
    const out: number[] = [];
    for (let p = 0; p < n; p++) {
      if (p === 0 || p === n - 1 || Math.abs(p - cur) <= 1) out.push(p);
      else if (out[out.length - 1] !== -1) out.push(-1);
    }
    return out;
  });

  constructor() {
    const timer = setInterval(() => this.slide.set((this.slide() + 1) % this.slides().length), 7000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    // Una búsqueda o categoría nueva vuelve a la primera página
    effect(() => {
      this.params();
      this.page.set(0);
    });
  }

  go(d: number) {
    this.slide.set((this.slide() + d + this.slides().length) % this.slides().length);
  }

  goPage(p: number) {
    this.page.set(p);
    this.scrollToCatalog();
  }

  scrollToCatalog() {
    document.getElementById('catalogo')?.scrollIntoView({ behavior: 'smooth' });
  }

  ngOnInit() {
    this.api.categories(true).subscribe((c) => this.categories.set(c));
    this.api.bales({ active: true, size: 500 }).subscribe({
      next: (p) => {
        this.bales.set(this.shop.forStore(p.content));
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

  toggleGender(g: BaleGender) {
    this.selectedGenders.update((l) => (l.includes(g) ? l.filter((x) => x !== g) : [...l, g]));
    this.page.set(0);
  }

  toggleBrand(b: string) {
    this.selectedBrands.update((l) => (l.includes(b) ? l.filter((x) => x !== b) : [...l, b]));
    this.page.set(0);
  }

  toggleOrigin(o: string) {
    this.selectedOrigins.update((list) => (list.includes(o) ? list.filter((x) => x !== o) : [...list, o]));
  }

  clear() {
    this.selectedGrades.set([]);
    this.selectedOrigins.set([]);
    this.selectedGenders.set([]);
    this.selectedBrands.set([]);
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

function brandList(b: Bale): string[] {
  return (b.brands ?? '').split(',').map((x) => x.trim()).filter((x) => x && !/surtido/i.test(x));
}

function normalize(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}
