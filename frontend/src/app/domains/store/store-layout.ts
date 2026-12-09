import { Component, inject, OnDestroy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { ShopService } from '../../core/shop.service';
import { ChatWidget } from './chat-widget';
import { StoreLinkPipe } from './store-link.pipe';

/** Marco de la tienda pública: cabecera, pie, chatbot y avisos. */
@Component({
  selector: 'app-store-layout',
  imports: [StoreLinkPipe, RouterOutlet, RouterLink, RouterLinkActive, FormsModule, ChatWidget],
  template: `
    @if (shop.notFound()) {
      <div class="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-white p-6 text-center">
        <div class="text-6xl">🏬</div>
        <h1 class="text-2xl font-bold">Esta tienda no está disponible</h1>
        <p class="max-w-md text-slate-500">Revisa la dirección o comunícate con la tienda por otro medio.</p>
      </div>
    }
    <div class="flex min-h-full flex-col">
      <!-- Barra de anuncios -->
      <div class="bg-slate-900 px-4 py-1.5 text-center text-xs text-slate-200">
        🚚 Envíos a todo el Perú · ⏳ Reserva tu fardo {{ shop.info()?.reservationHours ?? 48 }} h sin costo ·
        💳 Yape, Plin y transferencia
      </div>

      <!-- Cabecera -->
      <header class="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div class="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
          <a [routerLink]="'/' | store" class="shrink-0 text-xl font-extrabold tracking-tight">
            👟 {{ shop.info()?.name ?? '…' }}
          </a>

          <form class="hidden flex-1 md:block" (ngSubmit)="search()">
            <div class="relative mx-auto max-w-xl">
              <input class="input rounded-full pl-10" name="q" [(ngModel)]="q"
                     placeholder="Buscar fardos: deportivas, primera, Corea, FD-0001…" />
              <span class="pointer-events-none absolute left-3.5 top-2 text-slate-400">🔍</span>
            </div>
          </form>

          <nav class="ml-auto flex items-center gap-1 text-sm">
            <a [routerLink]="'/' | store" [queryParams]="{ fav: 1 }" class="btn-ghost relative" title="Favoritos">
              ❤️<span class="hidden lg:inline">Favoritos</span>
              @if (shop.favorites().length) {
                <span class="badge">{{ shop.favorites().length }}</span>
              }
            </a>
            <a [routerLink]="'/seguimiento' | store" routerLinkActive="text-brand-700" class="btn-ghost" title="Seguimiento">
              📦<span class="hidden lg:inline">Seguimiento</span>
            </a>
            <a [routerLink]="'/contacto' | store" routerLinkActive="text-brand-700" class="btn-ghost" title="Contacto">
              💬<span class="hidden lg:inline">Contacto</span>
            </a>
            <a [routerLink]="'/carrito' | store" routerLinkActive="text-brand-700" class="btn-ghost relative" title="Carrito">
              🛒<span class="hidden lg:inline">Carrito</span>
              @if (shop.cartCount()) {
                <span class="badge">{{ shop.cartCount() }}</span>
              }
            </a>
          </nav>
        </div>
        <form class="px-4 pb-3 md:hidden" (ngSubmit)="search()">
          <input class="input rounded-full" name="qm" [(ngModel)]="q" placeholder="🔍 Buscar fardos…" />
        </form>
      </header>

      <main class="flex-1">
        <router-outlet />
      </main>

      <!-- Pie -->
      <footer class="mt-12 bg-slate-900 text-sm text-slate-300">
        <div class="mx-auto grid max-w-7xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p class="text-lg font-extrabold text-white">👟 Shoes<span class="text-brand-500">Project</span></p>
            <p class="mt-2">{{ shop.info()?.slogan }}. Importación directa, precios de mayorista.</p>
          </div>
          <div>
            <p class="mb-2 font-semibold text-white">Tienda</p>
            <a [routerLink]="'/' | store" class="block py-0.5 hover:text-white">Catálogo</a>
            <a [routerLink]="'/carrito' | store" class="block py-0.5 hover:text-white">Carrito</a>
            <a [routerLink]="'/seguimiento' | store" class="block py-0.5 hover:text-white">Seguir mi pedido o reserva</a>
            <a [routerLink]="'/contacto' | store" class="block py-0.5 hover:text-white">Preguntas frecuentes</a>
          </div>
          <div>
            <p class="mb-2 font-semibold text-white">Contacto</p>
            <p>📍 {{ shop.info()?.address }}</p>
            <p>🕘 {{ shop.info()?.hours }}</p>
            <p>✉️ {{ shop.info()?.email }}</p>
            <a [href]="shop.whatsappLink('Hola, quiero información sobre sus fardos')" target="_blank" rel="noopener"
               class="mt-1 inline-block text-emerald-400 hover:text-emerald-300">💬 WhatsApp {{ shop.info()?.phone }}</a>
          </div>
          <div>
            <p class="mb-2 font-semibold text-white">Medios de pago</p>
            @for (p of shop.info()?.paymentMethods ?? []; track p) {
              <p>✔ {{ p }}</p>
            }
          </div>
        </div>
        <p class="border-t border-slate-800 py-4 text-center text-xs text-slate-500">
          © {{ year }} {{ shop.info()?.name ?? 'ShoesProject' }} · Venta de fardos al por mayor
        </p>
      </footer>
    </div>

    <!-- Aviso flotante (agregado al carrito, etc.) -->
    @if (shop.toast(); as t) {
      <div class="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">
        {{ t }} · <a [routerLink]="'/carrito' | store" class="font-semibold text-brand-500">Ver carrito</a>
      </div>
    }

    <app-chat-widget />
  `,
  styles: `
    .badge {
      position: absolute;
      top: -2px;
      right: -2px;
      min-width: 1.15rem;
      border-radius: 9999px;
      background: var(--color-brand-600);
      padding: 0 0.3rem;
      text-align: center;
      font-size: 0.7rem;
      font-weight: 700;
      line-height: 1.15rem;
      color: white;
    }
  `,
})
export class StoreLayout implements OnDestroy {
  protected shop = inject(ShopService);
  private readonly route = inject(ActivatedRoute);
  private router = inject(Router);
  protected readonly year = new Date().getFullYear();

  q = this.route.snapshot.queryParamMap.get('q') ?? '';

  constructor() {
    // La tienda es la de la empresa del slug: /t/{slug}
    this.route.paramMap.subscribe((p) => this.shop.enter(p.get('slug') ?? ''));
  }

  ngOnDestroy() {
    this.shop.leave();
  }

  search() {
    this.router.navigate([this.shop.url('/')], { queryParams: { q: this.q.trim() || null } });
  }
}
