import { Component, inject, OnDestroy, signal } from '@angular/core';
import { ApiService } from '../../core/api.service';
import { Category } from '../../core/models';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterOutlet } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { ShopService } from '../../core/shop.service';
import { ChatWidget } from './chat-widget';
import { StoreLinkPipe } from './store-link.pipe';

/** Marco de la tienda pública: cabecera, pie, chatbot y avisos. */
@Component({
  selector: 'app-store-layout',
  imports: [StoreLinkPipe, RouterOutlet, RouterLink, FormsModule, ChatWidget],
  template: `
    @if (shop.notFound()) {
      <div class="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-white p-6 text-center">
        <div class="text-6xl">🏬</div>
        <h1 class="text-2xl font-bold">Esta tienda no está disponible</h1>
        <p class="max-w-md text-slate-500">Revisa la dirección o comunícate con la tienda por otro medio.</p>
      </div>
    }
    <div class="mk flex min-h-full flex-col">
      <!-- Cabecera -->
      <header class="sticky top-0 z-30">
        <div class="bg-[#0f172a]/95 text-white backdrop-blur-xl">
          <div class="mx-auto flex max-w-[1500px] items-center gap-2 px-3 py-2">
            <a [routerLink]="'/' | store" class="nav-hit flex shrink-0 items-center gap-2 text-lg font-extrabold tracking-tight">
              <span class="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-rose-500 text-base shadow-lg shadow-rose-500/30">👟</span>
              {{ shop.info()?.name ?? '…' }}
            </a>
            <div class="nav-hit hidden shrink-0 leading-tight xl:block">
              <span class="block text-[11px] text-slate-300">Enviamos a</span>
              <span class="text-sm font-bold">📍 Todo el Perú</span>
            </div>

            <form class="hidden min-w-0 flex-1 md:flex" (ngSubmit)="search()" role="search">
              <div class="search">
                <select class="search-cat" name="cat" [(ngModel)]="cat" aria-label="Categoría">
                  <option [ngValue]="null">Todas</option>
                  @for (c of categories(); track c.id) { <option [ngValue]="c.id">{{ c.name }}</option> }
                </select>
                <input class="min-w-0 flex-1 px-3 text-[15px] text-slate-900 outline-none" name="q" [(ngModel)]="q"
                       placeholder="Buscar fardos: deportivas, primera, Corea, FD-0001…" aria-label="Buscar" />
                <button class="search-go" aria-label="Buscar">
                  <svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2.4"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
                </button>
              </div>
            </form>

            <nav class="ml-auto flex items-center gap-1">
              @if (auth.isLoggedIn()) {
                <a routerLink="/admin" class="nav-hit hidden leading-tight sm:block">
                  <span class="block text-[11px] text-slate-300">Hola, administrador</span><span class="text-sm font-bold">Mi panel</span>
                </a>
              } @else {
                <a routerLink="/login" class="nav-hit hidden leading-tight sm:block">
                  <span class="block text-[11px] text-slate-300">Hola, identifícate</span><span class="text-sm font-bold">Ingresar</span>
                </a>
              }
              <a [routerLink]="'/seguimiento' | store" class="nav-hit hidden leading-tight sm:block">
                <span class="block text-[11px] text-slate-300">Reservas</span><span class="text-sm font-bold">y pedidos</span>
              </a>
              <a [routerLink]="'/' | store" [queryParams]="{ fav: 1 }" class="nav-hit relative hidden leading-tight lg:block">
                <span class="block text-[11px] text-slate-300">Tu lista</span><span class="text-sm font-bold">Favoritos ({{ shop.favorites().length }})</span>
              </a>
              <a [routerLink]="'/carrito' | store" class="nav-hit flex items-end gap-1" aria-label="Carrito">
                <span class="relative">
                  <svg viewBox="0 0 32 28" class="h-8 w-9" fill="none" stroke="currentColor" stroke-width="2"><path d="M1 2h5l4 17h16l4-12H8" /><circle cx="12" cy="24" r="2" /><circle cx="24" cy="24" r="2" /></svg>
                  <span class="absolute -top-1.5 left-1/2 -translate-x-[30%] text-base font-bold text-[var(--mk-orange)]">{{ shop.cartCount() }}</span>
                </span>
                <span class="hidden text-sm font-bold sm:inline">Carrito</span>
              </a>
            </nav>
          </div>
          <form class="px-3 pb-2 md:hidden" (ngSubmit)="search()" role="search">
            <div class="search">
              <input class="min-w-0 flex-1 px-3 text-[15px] text-slate-900 outline-none" name="qm" [(ngModel)]="q" placeholder="Buscar fardos…" aria-label="Buscar" />
              <button class="search-go" aria-label="Buscar">🔍</button>
            </div>
          </form>
        </div>
        <!-- Barra de categorías -->
        <div class="border-b border-white/5 bg-[#1e293b]/95 text-white backdrop-blur-xl">
          <div class="mx-auto flex max-w-[1500px] items-center gap-1.5 overflow-x-auto px-3 py-1.5 text-[13px] [scrollbar-width:none]">
            <a [routerLink]="'/' | store" class="cat-pill shrink-0 font-bold">☰ Todo</a>
            @for (c of categories(); track c.id) {
              <a [routerLink]="'/' | store" [queryParams]="{ cat: c.id }" class="cat-pill shrink-0 whitespace-nowrap">{{ c.name }}</a>
            }
            <a [routerLink]="'/contacto' | store" class="cat-pill shrink-0 whitespace-nowrap">Atención al cliente</a>
            <span class="ml-auto hidden shrink-0 whitespace-nowrap pr-2 font-bold lg:inline">⏳ Reserva {{ shop.info()?.reservationHours ?? 48 }} h sin costo</span>
          </div>
        </div>
      </header>

      <main class="flex-1">
        <router-outlet />
      </main>

      <!-- Pie -->
      <footer class="mt-10 text-sm">
        <button type="button" class="block w-full bg-[#37475a] py-3.5 text-center text-[13px] text-white hover:bg-[#485769]" (click)="top()">Volver arriba</button>
        <div class="bg-[var(--mk-nav-2)] text-slate-200">
          <div class="mx-auto grid max-w-5xl gap-8 px-6 py-10 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <p class="mb-2 font-bold text-white">Conócenos</p>
              <p class="text-[13px] text-slate-300">{{ shop.info()?.slogan }}. Importación directa, precios de mayorista.</p>
            </div>
            <div>
              <p class="mb-2 font-bold text-white">Tienda</p>
              <a [routerLink]="'/' | store" class="foot-link">Catálogo</a>
              <a [routerLink]="'/carrito' | store" class="foot-link">Carrito</a>
              <a [routerLink]="'/seguimiento' | store" class="foot-link">Seguir mi pedido o reserva</a>
              <a [routerLink]="'/contacto' | store" class="foot-link">Preguntas frecuentes</a>
            </div>
            <div>
              <p class="mb-2 font-bold text-white">Contacto</p>
              <p class="text-[13px] text-slate-300">📍 {{ shop.info()?.address }}</p>
              <p class="text-[13px] text-slate-300">🕘 {{ shop.info()?.hours }}</p>
              <p class="text-[13px] text-slate-300">✉️ {{ shop.info()?.email }}</p>
              <a [href]="shop.whatsappLink('Hola, quiero información sobre sus fardos')" target="_blank" rel="noopener"
                 class="foot-link">💬 WhatsApp {{ shop.info()?.phone }}</a>
            </div>
            <div>
              <p class="mb-2 font-bold text-white">Medios de pago</p>
              @for (p of shop.info()?.paymentMethods ?? []; track p) { <p class="text-[13px] text-slate-300">✔ {{ p }}</p> }
            </div>
          </div>
        </div>
        <p class="bg-[var(--mk-nav)] py-5 text-center text-xs text-slate-400">
          © {{ year }} {{ shop.info()?.name ?? 'ShoesProject' }} · Venta de fardos al por mayor
        </p>
      </footer>
    </div>

    <!-- Aviso flotante (agregado al carrito, etc.) -->
    @if (shop.toast(); as t) {
      <div class="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm shadow-xl">
        <span class="text-lg text-[#007600]">✔</span> <b>{{ t }}</b>
        <a [routerLink]="'/carrito' | store" class="rounded-full border border-[#d5d9d9] px-3 py-1 text-[13px] hover:bg-slate-50">Ver carrito</a>
      </div>
    }

    <app-chat-widget />
  `,
  styles: `
    .nav-hit { border-radius: 10px; padding: 0.35rem 0.6rem; transition: background 0.15s; }
    .nav-hit:hover { background: rgba(255, 255, 255, 0.08); }
    .cat-pill { border-radius: 999px; padding: 0.3rem 0.8rem; color: #e2e8f0; transition: all 0.15s; }
    .cat-pill:hover { background: rgba(255, 255, 255, 0.1); color: #fff; }
    .search { display: flex; height: 2.6rem; width: 100%; overflow: hidden; border-radius: 999px; background: #fff; box-shadow: 0 4px 18px -6px rgba(0, 0, 0, 0.5); }
    .search:focus-within { box-shadow: 0 0 0 3px rgba(251, 191, 36, 0.7); }
    .search-cat { max-width: 9rem; border-right: 1px solid #e2e8f0; background: #f1f5f9; padding: 0 0.5rem 0 0.9rem; font-size: 12px; color: #555; outline: none; }
    .search-cat:hover { background: #d4d4d4; color: #0f1111; }
    .search-go { display: flex; width: 3.2rem; align-items: center; justify-content: center; background: linear-gradient(135deg, #fbbf24, #f97316); color: #1f2937; }
    .search-go:hover { filter: brightness(1.05); }
    .foot-link { display: block; padding: 0.15rem 0; font-size: 13px; color: #dddddd; }
    .foot-link:hover { text-decoration: underline; }
`,
})
export class StoreLayout implements OnDestroy {
  protected shop = inject(ShopService);
  protected auth = inject(AuthService);
  private api = inject(ApiService);
  private readonly route = inject(ActivatedRoute);
  private router = inject(Router);
  protected readonly year = new Date().getFullYear();

  q = this.route.snapshot.queryParamMap.get('q') ?? '';
  cat: number | null = null;
  protected readonly categories = signal<Category[]>([]);

  constructor() {
    // La tienda es la de la empresa del slug: /t/{slug}
    this.route.paramMap.subscribe((p) => {
      this.shop.enter(p.get('slug') ?? '');
      this.api.categories(true).subscribe({ next: (c) => this.categories.set(c), error: () => undefined });
    });
  }

  ngOnDestroy() {
    this.shop.leave();
  }

  search() {
    this.router.navigate([this.shop.url('/')], { queryParams: { q: this.q.trim() || null, cat: this.cat } });
  }

  top() {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
}
